"""Minimal zero-dependency PDF 1.4 generator for agency policy & facility reports."""
import textwrap

_UNICODE_REPLACEMENTS = {
    "₹": "Rs. ",
    "×": "x",
    "–": "-",
    "—": "-",
    "’": "'",
    "‘": "'",
    "“": '"',
    "”": '"',
    "•": "-",
}


def _pdf_escape(text: str) -> str:
    for src, dst in _UNICODE_REPLACEMENTS.items():
        text = text.replace(src, dst)
    ascii_text = text.encode("latin-1", "replace").decode("latin-1")
    return ascii_text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _is_heading(line: str, prev_blank: bool, next_blank: bool) -> bool:
    s = line.strip()
    if not s or len(s) > 64:
        return False
    if s.endswith((".", ",")) or ":" in s or s[0].isdigit():
        return False
    return prev_blank or not next_blank


def render_text_pdf(title: str, content: str) -> bytes:
    """Renders plain text into a clean multi-page Helvetica PDF with bold title and section headings."""
    entries: list[tuple[str, bool, int]] = [(title, True, 14), ("", False, 11)]
    raw_lines = content.splitlines()
    for idx, raw in enumerate(raw_lines):
        stripped = raw.strip()
        if not stripped:
            entries.append(("", False, 11))
            continue
        prev_blank = idx == 0 or not raw_lines[idx - 1].strip()
        next_blank = idx + 1 >= len(raw_lines) or not raw_lines[idx + 1].strip()
        bold = _is_heading(stripped, prev_blank, next_blank)
        for chunk in textwrap.wrap(stripped, width=84):
            entries.append((chunk, bold, 11 if bold else 10))

    lines_per_page = 46
    pages = [entries[i:i + lines_per_page] for i in range(0, max(1, len(entries)), lines_per_page)]

    objects: list[bytes] = []
    # 1: Catalog, 2: Pages, 3: Regular Font, 4: Bold Font
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    page_ids = [5 + i * 2 for i in range(len(pages))]
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>\nendobj\n".encode("ascii"))
    objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    objects.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")

    for page_lines in pages:
        pid = 5 + pages.index(page_lines) * 2
        cid = pid + 1
        stream_cmds = ["BT", "50 760 Td", "15 TL"]
        for idx, (line, bold, size) in enumerate(page_lines):
            font = "/F2" if bold else "/F1"
            escaped = _pdf_escape(line)
            if idx == 0:
                stream_cmds.append(f"{font} {size} Tf ({escaped}) Tj")
            else:
                stream_cmds.append(f"T* {font} {size} Tf ({escaped}) Tj")
        stream_cmds.append("ET")
        stream_bytes = "\n".join(stream_cmds).encode("latin-1")

        objects.append(
            f"{pid} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {cid} 0 R >>\nendobj\n".encode("ascii")
        )
        objects.append(
            f"{cid} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = []
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)
