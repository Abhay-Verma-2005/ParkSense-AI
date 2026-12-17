import json

import asyncpg


async def write(conn: asyncpg.Connection | asyncpg.Pool, agency_id: str, actor_id: str, action: str, detail: dict) -> None:
    await conn.execute(
        "INSERT INTO rag_audit_logs(agency_id, actor_id, action, detail) VALUES ($1, $2, $3, $4::jsonb)",
        agency_id, actor_id, action, json.dumps(detail, default=str),
    )
