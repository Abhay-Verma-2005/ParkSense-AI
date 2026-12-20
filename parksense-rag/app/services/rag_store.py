import hashlib
import io
import re
import zipfile
from dataclasses import dataclass

import asyncpg
from fastapi import HTTPException

from app.config import get_settings
from app.security import looks_like_injection
from app.services.gemini import embed_texts

ALLOWED_EXTENSIONS = {".txt", ".md", ".pdf", ".docx"}
DOC_TYPES = {"pricing", "vehicle_rules", "billing", "operations", "other"}
MAX_PDF_PAGES = 300
RRF_K = 60

_MD = re.compile(r"^(#{1,6})\s+(.+?)\s*#*$")
_NUM = re.compile(r"^(\d+(?:\.\d+)*)[.)]?\s+([A-Z].{1,70})$")
_SENT = re.compile(r"(?<=[.!?])\s+")
_WORD = re.compile(r"[A-Za-z0-9]{2,}")

_VECTOR_SQL = """
SELECT c.id, c.document_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id
WHERE c.agency_id = $1 AND NOT c.flagged
ORDER BY c.embedding <=> $2
LIMIT $3
"""

_FTS_SQL = """
SELECT c.id, c.document_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id,
     to_tsquery('english', $2) q
WHERE c.agency_id = $1 AND NOT c.flagged AND c.tsv @@ q
ORDER BY ts_rank_cd(c.tsv, q) DESC
LIMIT $3
"""

_PUBLIC_VECTOR_SQL = """
SELECT c.id, c.document_id, c.agency_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id
WHERE NOT c.flagged AND d.doc_type IN ('pricing', 'vehicle_rules', 'operations')
ORDER BY c.embedding <=> $1
LIMIT $2
"""

_PUBLIC_FTS_SQL = """
SELECT c.id, c.document_id, c.agency_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id,
     to_tsquery('english', $1) q
WHERE NOT c.flagged AND d.doc_type IN ('pricing', 'vehicle_rules', 'operations') AND c.tsv @@ q
ORDER BY ts_rank_cd(c.tsv, q) DESC
LIMIT $2
"""


@dataclass
class Chunk:
    index: int
    heading: str
    content: str


@dataclass
class IngestResult:
    document_id: str
    title: str
    version: int
    chunks: int
    flagged_chunks: int
    unchanged: bool


@dataclass
class Hit:
    chunk_id: str
    document_id: str
    title: str
    heading: str
    content: str
    score: float = 0.0
    agency_id: str = ""


def extract_text(filename: str, data: bytes) -> str:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(415, "Unsupported file type. Upload .txt, .md, .pdf or .docx.")
    try:
        if ext in (".txt", ".md"):
            return data.decode("utf-8-sig", errors="replace")
        if ext == ".pdf":
            if not data.startswith(b"%PDF"):
                raise HTTPException(422, "File content is not a valid PDF.")
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise HTTPException(422, "Encrypted PDFs are not supported.")
            return "\n\n".join((p.extract_text() or "") for p in reader.pages[:MAX_PDF_PAGES])
        if not zipfile.is_zipfile(io.BytesIO(data)):
            raise HTTPException(422, "File content is not a valid DOCX.")
        from docx import Document
        doc = Document(io.BytesIO(data))
        lines = [p.text for p in doc.paragraphs]
        for t in doc.tables:
            lines.append("")
            lines.extend("| " + " | ".join(c.text.strip() for c in row.cells) + " |" for row in t.rows)
        return "\n".join(lines)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "Could not read this file. It may be corrupted.")


def _heading(line: str) -> tuple[int, str] | None:
    s = line.strip()
    if m := _MD.match(s):
        return len(m.group(1)), m.group(2)
    if not s or len(s) > 80 or s.endswith((".", ",", ";", ":")):
        return None
    if (m := _NUM.match(s)) and ":" not in m.group(2) and len(m.group(2).split()) <= 8:
        return m.group(1).count(".") + 1, s
    if s.isupper() and len(s) >= 4 and any(c.isalpha() for c in s):
        return 1, s.title()
    return None


def chunk_document(text: str, target: int = 1100, max_chars: int = 1500) -> list[Chunk]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    stack: list[tuple[int, str]] = []
    sections: list[tuple[str, list[str]]] = [("", [])]
    for line in text.split("\n"):
        if h := _heading(line):
            level, name = h
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, name))
            sections.append((" > ".join(n for _, n in stack), []))
        else:
            sections[-1][1].append(line)

    chunks: list[Chunk] = []
    for head, lines in sections:
        blocks: list[str] = []
        cur_lines: list[str] = []
        for ln in [*lines, ""]:
            if ln.strip():
                cur_lines.append(ln.rstrip())
            elif cur_lines:
                blocks.append("\n".join(cur_lines))
                cur_lines = []

        parts: list[str] = []
        for b in blocks:
            if len(b) <= max_chars:
                parts.append(b)
                continue
            sep = "\n" if "\n" in b else " "
            units = b.split("\n") if sep == "\n" else _SENT.split(b)
            cur = ""
            for u in units:
                while len(u) > max_chars:
                    if cur:
                        parts.append(cur)
                        cur = ""
                    parts.append(u[:max_chars])
                    u = u[max_chars:]
                if cur and len(cur) + len(sep) + len(u) > max_chars:
                    parts.append(cur)
                    cur = u
                else:
                    cur = f"{cur}{sep}{u}" if cur else u
            if cur:
                parts.append(cur)

        prefix = f"{head}\n" if head else ""
        buf: list[str] = []
        size = fresh = 0
        for p in parts:
            if fresh and size + len(p) > target:
                chunks.append(Chunk(len(chunks), head, prefix + "\n\n".join(buf)))
                last = buf[-1]
                buf, size, fresh = ([last], len(last), 0) if len(last) < 300 else ([], 0, 0)
            buf.append(p)
            size += len(p) + 2
            fresh += 1
        if fresh:
            chunks.append(Chunk(len(chunks), head, prefix + "\n\n".join(buf)))
    return chunks


async def ingest_text(pool: asyncpg.Pool, agency_id: str, actor_id: str, title: str, doc_type: str, text: str,
                      source: str = "upload", filename: str | None = None) -> IngestResult:
    s = get_settings()
    title = title.strip()
    if not title or len(title) > 200:
        raise HTTPException(422, "Title is required (max 200 characters).")
    if doc_type not in DOC_TYPES:
        raise HTTPException(422, f"doc_type must be one of: {', '.join(sorted(DOC_TYPES))}.")
    text = text.strip()
    if len(text) < 20:
        raise HTTPException(422, "The document has no readable text.")

    content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    async with pool.acquire() as conn:
        same = await conn.fetchrow(
            "SELECT id, version, chunk_count, flagged_chunks FROM rag_documents "
            "WHERE agency_id=$1 AND title=$2 AND content_hash=$3", agency_id, title, content_hash)
    if same:
        return IngestResult(str(same["id"]), title, same["version"], same["chunk_count"], same["flagged_chunks"], True)

    chunks = chunk_document(text, s.chunk_target_chars, s.chunk_max_chars)
    if not chunks:
        raise HTTPException(422, "The document has no readable text.")
    flags = [looks_like_injection(c.content) for c in chunks]
    vectors = await embed_texts([c.content for c in chunks])

    async with pool.acquire() as conn, conn.transaction():
        row = await conn.fetchrow(
            """
            INSERT INTO rag_documents(agency_id, title, doc_type, source, filename, content_hash, chunk_count, flagged_chunks, created_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            ON CONFLICT (agency_id, title) DO UPDATE SET
                doc_type=EXCLUDED.doc_type, source=EXCLUDED.source, filename=EXCLUDED.filename,
                content_hash=EXCLUDED.content_hash, chunk_count=EXCLUDED.chunk_count, flagged_chunks=EXCLUDED.flagged_chunks,
                version=rag_documents.version + 1, updated_at=now()
            RETURNING id, version
            """,
            agency_id, title, doc_type, source, filename, content_hash, len(chunks), sum(flags), actor_id)
        await conn.execute("DELETE FROM rag_chunks WHERE document_id=$1 AND agency_id=$2", row["id"], agency_id)
        await conn.executemany(
            "INSERT INTO rag_chunks(document_id, agency_id, chunk_index, heading, content, flagged, embedding) "
            "VALUES ($1,$2,$3,$4,$5,$6,$7)",
            [(row["id"], agency_id, c.index, c.heading, c.content, f, v) for c, f, v in zip(chunks, flags, vectors)])
    return IngestResult(str(row["id"]), title, row["version"], len(chunks), sum(flags), False)


def _rrf(rankings: list[list[asyncpg.Record]], k: int) -> list[Hit]:
    scores: dict[str, float] = {}
    rows: dict[str, asyncpg.Record] = {}
    for ranking in rankings:
        for rank, r in enumerate(ranking, 1):
            cid = str(r["id"])
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (RRF_K + rank)
            rows[cid] = r
    best = sorted(scores, key=scores.__getitem__, reverse=True)[:k]
    return [
        Hit(cid, str(rows[cid]["document_id"]), rows[cid]["title"], rows[cid]["heading"], rows[cid]["content"],
            scores[cid], str(rows[cid]["agency_id"]) if "agency_id" in rows[cid] else "")
        for cid in best
    ]


async def hybrid_search(pool: asyncpg.Pool, agency_id: str, query: str, k: int, candidate_k: int) -> list[Hit]:
    emb = (await embed_texts([query]))[0]
    tsq = " | ".join(list(dict.fromkeys(w.lower() for w in _WORD.findall(query)))[:12])
    async with pool.acquire() as conn:
        vec_rows = await conn.fetch(_VECTOR_SQL, agency_id, emb, candidate_k)
        fts_rows = await conn.fetch(_FTS_SQL, agency_id, tsq, candidate_k) if tsq else []
    return _rrf([vec_rows, fts_rows], k)


async def public_hybrid_search(pool: asyncpg.Pool, query: str, k: int, candidate_k: int) -> list[Hit]:
    emb = (await embed_texts([query]))[0]
    tsq = " | ".join(list(dict.fromkeys(w.lower() for w in _WORD.findall(query)))[:12])
    async with pool.acquire() as conn:
        vec_rows = await conn.fetch(_PUBLIC_VECTOR_SQL, emb, candidate_k)
        fts_rows = await conn.fetch(_PUBLIC_FTS_SQL, tsq, candidate_k) if tsq else []
    return _rrf([vec_rows, fts_rows], k)
