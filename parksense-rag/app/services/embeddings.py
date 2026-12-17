import asyncio
from functools import lru_cache

import httpx

from app.config import get_settings
from app.errors import ServiceError

_EMBED_CLIENT: httpx.AsyncClient | None = None


def _embed_http() -> httpx.AsyncClient:
    global _EMBED_CLIENT
    if _EMBED_CLIENT is None or _EMBED_CLIENT.is_closed:
        _EMBED_CLIENT = httpx.AsyncClient(timeout=30)
    return _EMBED_CLIENT


class Embedder:
    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover - interface
        raise NotImplementedError


class OpenAICompatibleEmbedder(Embedder):
    BATCH = 64

    async def embed(self, texts: list[str]) -> list[list[float]]:
        s = get_settings()
        key = s.embedding_api_key or (s.llm_api_key if s.llm_provider == "openai" else "")
        if not key:
            raise ServiceError(503, "Embedding API key is not configured (EMBEDDING_API_KEY).")
        out: list[list[float]] = []
        async with httpx.AsyncClient(timeout=60) as client:
            for i in range(0, len(texts), self.BATCH):
                batch = texts[i:i + self.BATCH]
                try:
                    r = await client.post(
                        s.embedding_base_url.rstrip("/") + "/embeddings",
                        headers={"Authorization": f"Bearer {key}"},
                        json={"model": s.embedding_model, "input": batch},
                    )
                    r.raise_for_status()
                    data = sorted(r.json()["data"], key=lambda d: d["index"])
                except (httpx.HTTPError, KeyError, ValueError):
                    raise ServiceError(502, "Embedding service request failed.")
                vecs = [d["embedding"] for d in data]
                if len(vecs) != len(batch) or any(len(v) != s.embedding_dim for v in vecs):
                    raise ServiceError(502, f"Embedding size mismatch: expected {s.embedding_dim} dimensions (EMBEDDING_DIM).")
                out.extend(vecs)
        return out


class LocalEmbedder(Embedder):
    def __init__(self) -> None:
        try:
            from fastembed import TextEmbedding
        except ImportError as e:
            raise ServiceError(503, "EMBEDDING_PROVIDER=local needs `pip install fastembed`.") from e
        self._model = TextEmbedding(get_settings().embedding_model)

    async def embed(self, texts: list[str]) -> list[list[float]]:
        vecs = await asyncio.to_thread(lambda: [v.tolist() for v in self._model.embed(texts)])
        if any(len(v) != get_settings().embedding_dim for v in vecs):
            raise ServiceError(502, "Embedding size mismatch: check EMBEDDING_DIM.")
        return vecs


class GeminiEmbedder(Embedder):
    BATCH = 100

    async def embed(self, texts: list[str]) -> list[list[float]]:
        s = get_settings()
        key = s.gemini_api_key or s.embedding_api_key
        if not key:
            raise ServiceError(503, "Gemini API key is not configured (GEMINI_API_KEY).")
        model = s.embedding_model if s.embedding_model.startswith("models/") else f"models/{s.embedding_model}"
        url = f"https://generativelanguage.googleapis.com/v1beta/{model}:batchEmbedContents"
        out: list[list[float]] = []
        client = _embed_http()
        for i in range(0, len(texts), self.BATCH):
            batch = texts[i:i + self.BATCH]
            requests = [
                {
                    "model": model,
                    "content": {"parts": [{"text": text}]},
                    "outputDimensionality": s.embedding_dim,
                }
                for text in batch
            ]
            try:
                r = await client.post(
                    url,
                    headers={"x-goog-api-key": key},
                    json={"requests": requests},
                )
                r.raise_for_status()
                data = r.json()["embeddings"]
            except (httpx.HTTPError, KeyError, ValueError):
                raise ServiceError(502, "Gemini embedding request failed.")
            vecs = [d["values"] for d in data]
            if len(vecs) != len(batch) or any(len(v) != s.embedding_dim for v in vecs):
                raise ServiceError(502, f"Embedding size mismatch: expected {s.embedding_dim} dimensions (EMBEDDING_DIM).")
            out.extend(vecs)
        return out


@lru_cache
def get_embedder() -> Embedder:
    provider = get_settings().embedding_provider
    if provider == "gemini":
        return GeminiEmbedder()
    if provider == "local":
        return LocalEmbedder()
    return OpenAICompatibleEmbedder()
