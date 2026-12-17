# ParkSense – RAG Knowledge Service (Python / FastAPI)

Agency-scoped **knowledge assistant** (not a chatbot): one question in → one grounded, cited answer out. No chat history.
FastAPI · PostgreSQL + pgvector · hybrid search (keyword + semantic, RRF) · JWT shared with the .NET service.

```
app/            FastAPI app (routers, services, security)
migrations/     SEPARATE module: SQL migrations + runner (rag_* tables, pgvector)
tests/          unit tests, mock servers, end-to-end test
```

## Config → `.env`
| Key | Notes |
|---|---|
| `DATABASE_URL` | postgres URL (`postgresql://user:pass@host:5432/db?sslmode=require`) |
| `JWT_KEY / JWT_ISSUER / JWT_AUDIENCE` | **identical** to `Jwt:*` in the .NET `appsettings.json` |
| `DOTNET_BASE_URL` | core API, default `http://localhost:5080` |
| `LLM_PROVIDER` `LLM_API_KEY` `LLM_MODEL` `LLM_BASE_URL` | `anthropic` (default) or `openai` (any OpenAI-compatible). **Put your key in `LLM_API_KEY`.** |
| `EMBEDDING_PROVIDER` `EMBEDDING_API_KEY` `EMBEDDING_BASE_URL` `EMBEDDING_MODEL` `EMBEDDING_DIM` | `openai` (OpenAI-compatible `/embeddings`) or `local` (fastembed, no key; `pip install fastembed`, model e.g. `BAAI/bge-small-en-v1.5`, dim 384) |

⚠ Anthropic has no embeddings API, so embeddings need their own provider/key (or `local`).
⚠ `EMBEDDING_DIM` is baked into the table at migration time (`vector(N)`). Set it **before** `migrate`; changing model/dim later = new migration + re-index.

## Run
```bash
python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
./scripts/migrate.sh          # creates pgvector extension + rag_* tables (idempotent, checksummed)
./scripts/migrate.sh status
./scripts/run.sh              # http://localhost:8000  (Swagger: /docs)
```
`CREATE EXTENSION vector` needs a privileged DB user and pgvector installed on the server.
Windows: `scripts\migrate.ps1`, `scripts\run.ps1`.

## API (agency JWT required: `Authorization: Bearer <token from .NET login>`)
| | |
|---|---|
| `POST /v1/documents` | multipart upload `.txt .md .pdf .docx` (+ `title`, `doc_type`) |
| `POST /v1/documents/text` | `{title, doc_type, content}` |
| `POST /v1/documents/sync-pricing` | re-index CURRENT rates/overtime/billing rules pulled from the .NET API (call after a pricing update) |
| `GET /v1/documents` · `DELETE /v1/documents/{id}` | list · delete doc + chunks + embeddings |
| `POST /v1/search` | raw hybrid retrieval (no LLM) |
| `POST /v1/ask` | `{question, bill_id?}` → `{answer, grounded, citations[], verified_facts?}` |

Same title = same document: re-uploading replaces it atomically (version +1). Identical content is a no-op.

## How the 5 situations map
1. **Agency knowledge** – retrieval filtered to the caller's agency, answer cites its own policy.
2. **Dynamic pricing** – `sync-pricing` / re-upload re-indexes; readers see the old version until the new one commits.
3. **Vehicle rules** – answered from uploaded vehicle-rule documents.
4. **Billing confusion** – send `bill_id`: the .NET billing system supplies verified timestamps/hours/amounts (fetched with the caller's own token); RAG supplies the rules; the LLM only explains. Owner name and txn id are never sent to the LLM.
5. **Cross-agency access** – tenant id comes only from the JWT; every SQL query filters `agency_id`; chunks carry `agency_id` with a composite FK to their document.

## Security
Per-chunk tenant metadata · retrieval-time filter · documents treated as untrusted data (escaped, fenced, system rule) ·
injection-looking chunks flagged at ingest and never retrieved · no secrets/passwords/payment data in context ·
keys only in `.env` · audit log (`rag_audit_logs`: index, delete, ask) · delete cascades embeddings ·
rate limits (per agency, in-memory/per process) · upload size/type/magic-byte checks.

## Tests
```bash
pip install -r requirements-dev.txt && pytest tests/test_core.py      # unit
./tests/run_e2e.sh      # needs Postgres+pgvector migrated with EMBEDDING_DIM=64; uses mock LLM/embedding/.NET servers
```
