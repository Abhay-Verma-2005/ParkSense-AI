import asyncpg
from pgvector.asyncpg import register_vector

from app.config import get_settings

_pool: asyncpg.Pool | None = None


async def init_pool() -> None:
    global _pool

    async def _init(conn: asyncpg.Connection) -> None:
        await register_vector(conn)

    try:
        _pool = await asyncpg.create_pool(get_settings().dsn, min_size=1, max_size=10, init=_init)
    except ValueError as e:  # pgvector type missing
        raise RuntimeError("pgvector is not installed in this database. Run the migrations first: ./scripts/migrate.sh") from e


async def close_pool() -> None:
    global _pool
    if _pool:
        await _pool.close()
        _pool = None


def pool() -> asyncpg.Pool:
    assert _pool is not None, "DB pool not initialised"
    return _pool
