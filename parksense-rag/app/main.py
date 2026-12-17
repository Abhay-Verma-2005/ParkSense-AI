import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import db
from app.config import get_settings
from app.errors import ServiceError
from app.routers import documents

log = logging.getLogger("parksense.rag")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await db.init_pool()
    yield
    await db.close_pool()


app = FastAPI(title="ParkSense RAG Service", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=get_settings().origins, allow_methods=["GET", "POST", "DELETE"],
                   allow_headers=["Authorization", "Content-Type"])
app.include_router(documents.router)


def _problem(status: int, title: str) -> JSONResponse:
    return JSONResponse({"status": status, "title": title}, status_code=status, media_type="application/problem+json")


@app.exception_handler(ServiceError)
async def _service_error(_: Request, e: ServiceError) -> JSONResponse:
    return _problem(e.status, e.message)


@app.exception_handler(RequestValidationError)
async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
    first = e.errors()[0] if e.errors() else {}
    loc = ".".join(str(x) for x in first.get("loc", []) if x != "body")
    return _problem(422, f"Invalid request: {loc} {first.get('msg', '')}".strip())


@app.exception_handler(Exception)
async def _unhandled(request: Request, e: Exception) -> JSONResponse:
    log.exception("Unhandled error on %s", request.url.path)
    return _problem(500, f"{type(e).__name__}: {e}")


@app.get("/health", tags=["health"])
async def health() -> dict:
    await db.pool().fetchval("SELECT 1")
    return {"status": "ok"}
