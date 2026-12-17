import io
import zipfile

from app.errors import ServiceError

ALLOWED = {".txt", ".md", ".pdf", ".docx"}
MAX_PDF_PAGES = 300


def extract_text(filename: str, data: bytes) -> str:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED:
        raise ServiceError(415, "Unsupported file type. Upload .txt, .md, .pdf or .docx.")
    try:
        if ext in (".txt", ".md"):
            return data.decode("utf-8-sig", errors="replace")
        if ext == ".pdf":
            if not data.startswith(b"%PDF"):
                raise ServiceError(422, "File content is not a valid PDF.")
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise ServiceError(422, "Encrypted PDFs are not supported.")
            return "\n\n".join((p.extract_text() or "") for p in reader.pages[:MAX_PDF_PAGES])
        if not zipfile.is_zipfile(io.BytesIO(data)):
            raise ServiceError(422, "File content is not a valid DOCX.")
        from docx import Document
        doc = Document(io.BytesIO(data))
        lines: list[str] = []
        for p in doc.paragraphs:
            style = (p.style.name or "") if p.style is not None else ""
            if style.startswith("Heading") and p.text.strip():
                level = "".join(c for c in style if c.isdigit()) or "1"
                lines.append(f"{'#' * min(int(level), 6)} {p.text.strip()}")
            else:
                lines.append(p.text)
        for t in doc.tables:
            lines.append("")
            for row in t.rows:
                lines.append("| " + " | ".join(c.text.strip() for c in row.cells) + " |")
        return "\n".join(lines)
    except ServiceError:
        raise
    except Exception:
        raise ServiceError(422, "Could not read this file. It may be corrupted.")
