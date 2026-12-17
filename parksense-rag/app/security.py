import re
import time
from collections import defaultdict, deque
from dataclasses import dataclass

import jwt
from fastapi import Depends, Header

from app.config import get_settings
from app.errors import ServiceError

_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.I),
    re.compile(r"system\s+prompt", re.I),
    re.compile(r"reveal\s+(your\s+)?(instructions|secrets|api\s*key)", re.I),
)


@dataclass(frozen=True)
class Principal:
    agency_id: str
    role: str
    token: str


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def check(self, key: str, bucket: str, limit: int) -> None:
        now = time.monotonic()
        q = self._hits[(key, bucket)]
        while q and now - q[0] > 60.0:
            q.popleft()
        if len(q) >= limit:
            raise ServiceError(429, "Rate limit exceeded. Please try again in a minute.")
        q.append(now)


limiter = RateLimiter()


def looks_like_injection(text: str) -> bool:
    return any(p.search(text) for p in _INJECTION_PATTERNS)


def current_caller(authorization: str | None = Header(default=None)) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ServiceError(401, "Missing bearer token.")
    token = authorization.split(" ", 1)[1].strip()
    s = get_settings()
    try:
        payload = jwt.decode(
            token,
            s.jwt_key,
            algorithms=["HS256"],
            issuer=s.jwt_issuer,
            audience=s.jwt_audience,
        )
    except jwt.PyJWTError:
        raise ServiceError(401, "Invalid or expired token.")
    sub = str(payload.get("sub") or "").strip()
    role = str(payload.get("role") or "").strip()
    if not sub or not role:
        raise ServiceError(401, "Token is missing required claims.")
    return Principal(agency_id=sub, role=role, token=token)


def current_agency(p: Principal = Depends(current_caller)) -> Principal:
    if p.role.lower() != "agency":
        raise ServiceError(403, "Agency access required.")
    return p
