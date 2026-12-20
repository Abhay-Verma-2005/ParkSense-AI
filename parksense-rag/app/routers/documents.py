import asyncio
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile

from app import db
from app.config import get_settings
from app.schemas import AskResponse, DocumentDetailOut, DocumentOut, DocType, HitOut, IngestResponse, PublicHitOut, SearchRequest, TextDocumentRequest, UserAskRequest, UserAskResponse
from app.security import Principal, current_agency, current_caller, limiter
from app.services import assistant, rag_store
from app.services.pdf_gen import render_text_pdf

router = APIRouter(prefix="/v1", tags=["documents"])


def _out(r: rag_store.IngestResult) -> IngestResponse:
    return IngestResponse(document_id=r.document_id, title=r.title, version=r.version, chunks=r.chunks,
                          flagged_chunks=r.flagged_chunks, unchanged=r.unchanged)


@router.post("/documents", response_model=IngestResponse, status_code=201)
async def upload_document(file: UploadFile = File(...), title: str | None = Form(None), doc_type: DocType = Form("other"),
                          p: Principal = Depends(current_agency)) -> IngestResponse:
    s = get_settings()
    limiter.check(p.agency_id, "ingest", s.ingest_rate_per_min)
    data = await file.read(s.max_upload_mb * 1024 * 1024 + 1)
    if len(data) > s.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"File is larger than {s.max_upload_mb} MB.")
    filename = file.filename or "document.txt"
    text = await asyncio.to_thread(rag_store.extract_text, filename, data)
    t = (title or filename.rsplit(".", 1)[0]).strip()
    return _out(await rag_store.ingest_text(db.pool(), p.agency_id, p.agency_id, t, doc_type, text, "upload", filename))


@router.post("/documents/text", response_model=IngestResponse, status_code=201)
async def add_text_document(body: TextDocumentRequest, p: Principal = Depends(current_agency)) -> IngestResponse:
    limiter.check(p.agency_id, "ingest", get_settings().ingest_rate_per_min)
    return _out(await rag_store.ingest_text(db.pool(), p.agency_id, p.agency_id, body.title, body.doc_type, body.content, "text"))


@router.post("/documents/generate-pdf", response_model=IngestResponse, status_code=201)
async def generate_pdf_report(p: Principal = Depends(current_agency)) -> IngestResponse:
    limiter.check(p.agency_id, "ingest", get_settings().ingest_rate_per_min)
    agency = await assistant.get_agency(p.token)
    text = await assistant.generate_ai_policy_document(agency)
    title = f"{agency.get('name', p.agency_id)} - Facility & Policy Report"
    return _out(await rag_store.ingest_text(db.pool(), p.agency_id, p.agency_id, title,
                                            "pricing", text, "ai_pdf", f"{p.agency_id}-policy-report.pdf"))


@router.get("/documents", response_model=list[DocumentOut])
async def list_documents(p: Principal = Depends(current_agency)) -> list[DocumentOut]:
    rows = await db.pool().fetch(
        "SELECT id, title, doc_type, source, filename, version, chunk_count, flagged_chunks, updated_at "
        "FROM rag_documents WHERE agency_id=$1 ORDER BY updated_at DESC", p.agency_id)
    return [DocumentOut(id=str(r["id"]), **{k: r[k] for k in r.keys() if k != "id"}) for r in rows]


@router.get("/documents/{document_id}", response_model=DocumentDetailOut)
async def get_document(document_id: uuid.UUID, p: Principal = Depends(current_agency)) -> DocumentDetailOut:
    doc = await db.pool().fetchrow(
        "SELECT id, title, doc_type, source, filename, version, chunk_count, flagged_chunks, updated_at "
        "FROM rag_documents WHERE id=$1 AND agency_id=$2", document_id, p.agency_id)
    if doc is None:
        raise HTTPException(404, "Document not found.")
    chunks = await db.pool().fetch(
        "SELECT content FROM rag_chunks WHERE document_id=$1 AND agency_id=$2 ORDER BY chunk_index",
        document_id, p.agency_id)
    content = "\n\n".join(c["content"] for c in chunks)
    return DocumentDetailOut(id=str(doc["id"]), content=content, **{k: doc[k] for k in doc.keys() if k != "id"})


@router.get("/documents/{document_id}/pdf")
async def download_document_pdf(document_id: uuid.UUID, p: Principal = Depends(current_agency)) -> Response:
    doc = await db.pool().fetchrow(
        "SELECT title, filename FROM rag_documents WHERE id=$1 AND agency_id=$2", document_id, p.agency_id)
    if doc is None:
        raise HTTPException(404, "Document not found.")
    chunks = await db.pool().fetch(
        "SELECT content FROM rag_chunks WHERE document_id=$1 AND agency_id=$2 ORDER BY chunk_index",
        document_id, p.agency_id)
    content = "\n\n".join(c["content"] for c in chunks)
    pdf_bytes = render_text_pdf(doc["title"], content)
    filename = doc["filename"] or f"{doc['title']}.pdf"
    if not filename.lower().endswith(".pdf"):
        filename += ".pdf"
    return Response(content=pdf_bytes, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{filename}"'})


@router.delete("/documents/{document_id}", status_code=204)
async def delete_document(document_id: uuid.UUID, p: Principal = Depends(current_agency)) -> None:
    row = await db.pool().fetchrow(
        "DELETE FROM rag_documents WHERE id=$1 AND agency_id=$2 RETURNING id", document_id, p.agency_id)
    if row is None:
        raise HTTPException(404, "Document not found.")


@router.post("/ask", response_model=AskResponse)
async def ask_agency(body: SearchRequest, p: Principal = Depends(current_agency)) -> AskResponse:
    s = get_settings()
    limiter.check(p.agency_id, "ask", s.ask_rate_per_min)
    live, hits = await asyncio.gather(
        assistant.get_live_agency_context(p.token),
        rag_store.hybrid_search(db.pool(), p.agency_id, body.query, body.k, s.candidate_k),
    )
    answer = await assistant.answer_agency_query(body.query, live, hits)
    return AskResponse(
        answer=answer,
        hits=[HitOut(document_id=h.document_id, title=h.title, heading=h.heading, snippet=h.content[:240], score=round(h.score, 5))
              for h in hits],
    )


@router.post("/user/ask", response_model=UserAskResponse)
async def ask_user(body: UserAskRequest, p: Principal = Depends(current_caller)) -> UserAskResponse:
    s = get_settings()
    limiter.check(p.agency_id, "ask", s.ask_rate_per_min)
    live, hits = await asyncio.gather(
        assistant.get_live_user_context(p.token, body.city, body.latitude, body.longitude),
        rag_store.public_hybrid_search(db.pool(), body.query, body.k, s.candidate_k),
    )
    answer, action, action_label = await assistant.answer_user_query(body.query, live, hits)
    return UserAskResponse(
        answer=answer,
        action=action,  # type: ignore[arg-type]
        action_label=action_label,
        hits=[PublicHitOut(agency_id=h.agency_id, document_id=h.document_id, title=h.title, heading=h.heading,
                           snippet=h.content[:240], score=round(h.score, 5))
              for h in hits],
    )
