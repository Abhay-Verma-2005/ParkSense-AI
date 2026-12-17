import hashlib
from dataclasses import dataclass

import asyncpg

from app.config import get_settings
from app.errors import ServiceError
from app.security import looks_like_injection
from app.services import audit
from app.services.chunking import chunk_document
from app.services.embeddings import get_embedder

DOC_TYPES = {"pricing", "vehicle_rules", "billing", "operations", "other"}


@dataclass
class IngestResult:
    document_id: str
    title: str
    version: int
    chunks: int
    flagged_chunks: int
    unchanged: bool


async def ingest_text(pool: asyncpg.Pool, agency_id: str, actor_id: str, title: str, doc_type: str, text: str,
                      source: str = "upload", filename: str | None = None) -> IngestResult:
    s = get_settings()
    title = title.strip()
    if not title or len(title) > 200:
        raise ServiceError(422, "Title is required (max 200 characters).")
    if doc_type not in DOC_TYPES:
        raise ServiceError(422, f"doc_type must be one of: {', '.join(sorted(DOC_TYPES))}.")
    text = text.strip()
    if len(text) < 20:
        raise ServiceError(422, "The document has no readable text.")

    content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    async with pool.acquire() as conn:
        same = await conn.fetchrow(
            "SELECT id, version, chunk_count, flagged_chunks FROM rag_documents "
            "WHERE agency_id=$1 AND title=$2 AND content_hash=$3", agency_id, title, content_hash)
    if same:
        return IngestResult(str(same["id"]), title, same["version"], same["chunk_count"], same["flagged_chunks"], True)

    chunks = chunk_document(text, title, s.chunk_target_chars, s.chunk_max_chars)
    if not chunks:
        raise ServiceError(422, "The document has no readable text.")
    flags = [looks_like_injection(c.content) for c in chunks]
    vectors = await get_embedder().embed([c.content for c in chunks])   # network call outside the DB transaction

    async with pool.acquire() as conn, conn.transaction():
        # Re-indexing is atomic: readers see the old version until this commit (Situation 2: updated policy).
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
        await audit.write(conn, agency_id, actor_id, "document.indexed",
                          {"document_id": str(row["id"]), "title": title, "version": row["version"],
                           "chunks": len(chunks), "flagged": sum(flags), "source": source})
    return IngestResult(str(row["id"]), title, row["version"], len(chunks), sum(flags), False)
