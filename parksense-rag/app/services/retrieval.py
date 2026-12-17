import re
from dataclasses import dataclass

import asyncpg

from app.services.embeddings import get_embedder

# Every query is scoped by agency_id (tenant) from the JWT. Both the chunk and its document must belong to it,
# and chunks flagged as possible prompt-injection are never retrieved.
VECTOR_SQL = """
SELECT c.id, c.document_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id
WHERE c.agency_id = $1 AND NOT c.flagged
ORDER BY c.embedding <=> $2
LIMIT $3
"""

FTS_SQL = """
SELECT c.id, c.document_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id,
     to_tsquery('english', $2) q
WHERE c.agency_id = $1 AND NOT c.flagged AND c.tsv @@ q
ORDER BY ts_rank_cd(c.tsv, q) DESC
LIMIT $3
"""

PUBLIC_VECTOR_SQL = """
SELECT c.id, c.document_id, c.agency_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id
WHERE NOT c.flagged AND d.doc_type IN ('pricing', 'vehicle_rules', 'operations')
ORDER BY c.embedding <=> $1
LIMIT $2
"""

PUBLIC_FTS_SQL = """
SELECT c.id, c.document_id, c.agency_id, d.title, c.heading, c.content
FROM rag_chunks c JOIN rag_documents d ON d.id = c.document_id AND d.agency_id = c.agency_id,
     to_tsquery('english', $1) q
WHERE NOT c.flagged AND d.doc_type IN ('pricing', 'vehicle_rules', 'operations') AND c.tsv @@ q
ORDER BY ts_rank_cd(c.tsv, q) DESC
LIMIT $2
"""

_WORD = re.compile(r"[A-Za-z0-9]{2,}")
RRF_K = 60


@dataclass
class Hit:
    chunk_id: str
    document_id: str
    title: str
    heading: str
    content: str
    score: float = 0.0
    agency_id: str = ""


def build_tsquery(question: str) -> str:
    """OR-query of sanitised words (letters/digits only → safe for to_tsquery)."""
    words = list(dict.fromkeys(w.lower() for w in _WORD.findall(question)))[:12]
    return " | ".join(words)


def rrf(rankings: list[list[asyncpg.Record]], k: int) -> list[Hit]:
    """Reciprocal Rank Fusion of keyword + semantic rankings."""
    scores: dict[str, float] = {}
    rows: dict[str, asyncpg.Record] = {}
    for ranking in rankings:
        for rank, r in enumerate(ranking, 1):
            cid = str(r["id"])
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (RRF_K + rank)
            rows[cid] = r
    best = sorted(scores, key=scores.__getitem__, reverse=True)[:k]
    return [Hit(cid, str(rows[cid]["document_id"]), rows[cid]["title"], rows[cid]["heading"], rows[cid]["content"],
                scores[cid], str(rows[cid]["agency_id"]) if "agency_id" in rows[cid] else "")
            for cid in best]


async def hybrid_search(pool: asyncpg.Pool, agency_id: str, query: str, k: int, candidate_k: int) -> list[Hit]:
    emb = (await get_embedder().embed([query]))[0]
    tsq = build_tsquery(query)
    async with pool.acquire() as conn:
        vec_rows = await conn.fetch(VECTOR_SQL, agency_id, emb, candidate_k)
        fts_rows = await conn.fetch(FTS_SQL, agency_id, tsq, candidate_k) if tsq else []
    return rrf([vec_rows, fts_rows], k)


async def public_hybrid_search(pool: asyncpg.Pool, query: str, k: int, candidate_k: int) -> list[Hit]:
    emb = (await get_embedder().embed([query]))[0]
    tsq = build_tsquery(query)
    async with pool.acquire() as conn:
        vec_rows = await conn.fetch(PUBLIC_VECTOR_SQL, emb, candidate_k)
        fts_rows = await conn.fetch(PUBLIC_FTS_SQL, tsq, candidate_k) if tsq else []
    return rrf([vec_rows, fts_rows], k)
