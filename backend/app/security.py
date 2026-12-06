"""Optional additive API abuse controls for privileged mutations."""

from __future__ import annotations

import hashlib
import threading
import time
from collections import OrderedDict, deque
from typing import Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.feature_flags import feature_enabled


class PerUserMutationLimiter:
    def __init__(
        self,
        *,
        limit: int = 60,
        window_seconds: float = 60,
        max_subjects: int = 20_000,
    ) -> None:
        if limit < 1 or window_seconds <= 0 or max_subjects < 1:
            raise ValueError("Mutation limiter settings must be positive.")
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_subjects = max_subjects
        self._requests: OrderedDict[str, deque[float]] = OrderedDict()
        self._lock = threading.Lock()

    def consume(self, subject: str, now: float | None = None) -> bool:
        timestamp = time.monotonic() if now is None else now
        cutoff = timestamp - self.window_seconds
        with self._lock:
            while self._requests:
                oldest_key = next(iter(self._requests))
                window = self._requests[oldest_key]
                while window and window[0] <= cutoff:
                    window.popleft()
                if window:
                    break
                self._requests.popitem(last=False)

            window = self._requests.get(subject)
            if window is None:
                if len(self._requests) >= self.max_subjects:
                    return False
                window = deque()
                self._requests[subject] = window
            else:
                self._requests.move_to_end(subject)
            while window and window[0] <= cutoff:
                window.popleft()
            if len(window) >= self.limit:
                return False
            window.append(timestamp)
            return True


def _subject_key(request: Request) -> str:
    authorization = request.headers.get("authorization", "")
    if authorization.lower().startswith("bearer ") and len(authorization) > 7:
        token = authorization[7:].strip()
        return "bearer:" + hashlib.sha256(token.encode("utf-8")).hexdigest()[:24]
    client = request.client.host if request.client else "unknown"
    return "ip:" + client


class MutationRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: Callable, *, limiter: PerUserMutationLimiter | None = None) -> None:
        super().__init__(app)
        self.limiter = limiter or PerUserMutationLimiter()

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        try:
            advanced_security = feature_enabled("advanced_security")
        except KeyError:
            advanced_security = False
        if not advanced_security or request.method not in {"POST", "PUT", "PATCH", "DELETE"}:
            return await call_next(request)
        if not request.url.path.startswith("/api/") and not request.url.path.startswith("/mcp/"):
            return await call_next(request)
        subject = _subject_key(request)
        if not self.limiter.consume(subject):
            return Response(
                content='{"detail":"Too many mutations. Please wait before trying again."}',
                status_code=429,
                media_type="application/json",
                headers={"Retry-After": "60"},
            )
        return await call_next(request)
