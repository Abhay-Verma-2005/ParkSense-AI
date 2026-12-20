import httpx
from fastapi import HTTPException

from app.config import get_settings

_CLIENT: httpx.AsyncClient | None = None
_EMBED_BATCH = 100


def http_client() -> httpx.AsyncClient:
    global _CLIENT
    if _CLIENT is None or _CLIENT.is_closed:
        _CLIENT = httpx.AsyncClient(timeout=30)
    return _CLIENT


async def embed_texts(texts: list[str]) -> list[list[float]]:
    s = get_settings()
    if not s.gemini_api_key:
        raise HTTPException(503, "Gemini API key is not configured (GEMINI_API_KEY).")
    model = s.embedding_model if s.embedding_model.startswith("models/") else f"models/{s.embedding_model}"
    url = f"https://generativelanguage.googleapis.com/v1beta/{model}:batchEmbedContents"
    out: list[list[float]] = []
    client = http_client()
    for i in range(0, len(texts), _EMBED_BATCH):
        batch = texts[i:i + _EMBED_BATCH]
        requests = [
            {"model": model, "content": {"parts": [{"text": t}]}, "outputDimensionality": s.embedding_dim}
            for t in batch
        ]
        try:
            r = await client.post(url, headers={"x-goog-api-key": s.gemini_api_key}, json={"requests": requests})
            r.raise_for_status()
            vecs = [d["values"] for d in r.json()["embeddings"]]
        except (httpx.HTTPError, KeyError, ValueError):
            raise HTTPException(502, "Gemini embedding request failed.")
        if len(vecs) != len(batch) or any(len(v) != s.embedding_dim for v in vecs):
            raise HTTPException(502, f"Embedding size mismatch: expected {s.embedding_dim} dimensions.")
        out.extend(vecs)
    return out


async def generate_text(prompt: str, max_tokens: int = 300, json_mode: bool = False) -> str | None:
    s = get_settings()
    if not s.gemini_api_key:
        return None
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s.llm_model}:generateContent"
    cfg: dict = {"maxOutputTokens": max_tokens}
    if json_mode:
        cfg["responseMimeType"] = "application/json"
    try:
        r = await http_client().post(
            url,
            headers={"x-goog-api-key": s.gemini_api_key},
            json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": cfg},
        )
        r.raise_for_status()
        return r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
    except Exception:
        return None
