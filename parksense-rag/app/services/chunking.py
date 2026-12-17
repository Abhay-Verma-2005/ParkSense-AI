"""Structure-aware ("semantic") chunking: split on headings, keep lists/tables intact, pack paragraphs up to a
size budget, and prefix each chunk with its heading path so a chunk still makes sense on its own."""
import re
from dataclasses import dataclass

_MD = re.compile(r"^(#{1,6})\s+(.+?)\s*#*$")
_NUM = re.compile(r"^(\d+(?:\.\d+)*)[.)]?\s+([A-Z].{1,70})$")
_SENT = re.compile(r"(?<=[.!?])\s+")


@dataclass
class Chunk:
    index: int
    heading: str
    content: str


def _heading(line: str) -> tuple[int, str] | None:
    s = line.strip()
    if m := _MD.match(s):
        return len(m.group(1)), m.group(2)
    if not s or len(s) > 80 or s.endswith((".", ",", ";", ":")):
        return None
    # "2. Vehicle rules" / "2.1 Buses" – but not list items like "1. Car: Rs 30" (colon / long sentences).
    if (m := _NUM.match(s)) and ":" not in m.group(2) and len(m.group(2).split()) <= 8:
        return m.group(1).count(".") + 1, s
    if s.isupper() and len(s) >= 4 and any(c.isalpha() for c in s):
        return 1, s.title()
    return None


def _blocks(lines: list[str]) -> list[str]:
    """Paragraph blocks (blank-line separated). List/table lines stay together in one block."""
    out: list[str] = []
    cur: list[str] = []
    for ln in [*lines, ""]:
        if ln.strip():
            cur.append(ln.rstrip())
        elif cur:
            out.append("\n".join(cur))
            cur = []
    return out


def _split_big(block: str, max_chars: int) -> list[str]:
    if len(block) <= max_chars:
        return [block]
    sep = "\n" if "\n" in block else " "
    units = block.split("\n") if sep == "\n" else _SENT.split(block)
    parts: list[str] = []
    cur = ""
    for u in units:
        while len(u) > max_chars:  # no natural boundary: hard split
            if cur:
                parts.append(cur)
                cur = ""
            parts.append(u[:max_chars])
            u = u[max_chars:]
        if cur and len(cur) + len(sep) + len(u) > max_chars:
            parts.append(cur)
            cur = u
        else:
            cur = f"{cur}{sep}{u}" if cur else u
    if cur:
        parts.append(cur)
    return parts


def chunk_document(text: str, title: str = "", target: int = 1100, max_chars: int = 1500) -> list[Chunk]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    stack: list[tuple[int, str]] = []
    sections: list[tuple[str, list[str]]] = [("", [])]
    for line in text.split("\n"):
        h = _heading(line)
        if h:
            level, name = h
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, name))
            sections.append((" > ".join(n for _, n in stack), []))
        else:
            sections[-1][1].append(line)

    chunks: list[Chunk] = []
    for head, lines in sections:
        blocks = [p for b in _blocks(lines) for p in _split_big(b, max_chars)]
        prefix = f"{head}\n" if head else ""
        cur: list[str] = []
        size = fresh = 0   # fresh = blocks in `cur` not already emitted (overlap blocks don't count)

        def emit() -> None:
            chunks.append(Chunk(len(chunks), head, prefix + "\n\n".join(cur)))

        for b in blocks:
            if fresh and size + len(b) > target:
                emit()
                last = cur[-1]
                cur, size, fresh = ([last], len(last), 0) if len(last) < 300 else ([], 0, 0)  # 1-block overlap
            cur.append(b)
            size += len(b) + 2
            fresh += 1
        if fresh:
            emit()
    return chunks
