from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

DocType = Literal["pricing", "vehicle_rules", "billing", "operations", "other"]


class TextDocumentRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    doc_type: DocType = "other"
    content: str = Field(min_length=20, max_length=500_000)


class IngestResponse(BaseModel):
    document_id: str
    title: str
    version: int
    chunks: int
    flagged_chunks: int = Field(description="Chunks excluded from answers because they look like prompt-injection.")
    unchanged: bool


class DocumentOut(BaseModel):
    id: str
    title: str
    doc_type: str
    source: str
    filename: str | None
    version: int
    chunk_count: int
    flagged_chunks: int
    updated_at: datetime


class SearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    k: int = Field(default=5, ge=1, le=20)


class HitOut(BaseModel):
    document_id: str
    title: str
    heading: str
    snippet: str
    score: float


class PublicHitOut(HitOut):
    agency_id: str


class AskResponse(BaseModel):
    answer: str
    hits: list[HitOut]


class UserAskRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    vehicle_kind: str | None = None
    k: int = Field(default=5, ge=1, le=20)


class UserAskResponse(BaseModel):
    answer: str
    action: Literal["agencies", "bookings", "info"] | None = None
    action_label: str | None = None
    hits: list[PublicHitOut]


class DocumentDetailOut(DocumentOut):
    content: str
