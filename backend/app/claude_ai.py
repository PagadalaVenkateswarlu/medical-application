"""Opt-in Claude gateway for strictly allowlisted public catalog matching."""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from collections import OrderedDict, deque
from pathlib import Path
from typing import Any

import requests
from pydantic import BaseModel, ConfigDict, StrictInt, ValidationError
from sqlalchemy.orm import Session

from app.models import CustomerConsent
from app.feature_flags import feature_enabled
from app.vertex_ai import retrieve_catalog_candidates

MAX_INPUT_CANDIDATES = 250

logger = logging.getLogger(__name__)

_EMERGENCY_PATTERN = re.compile(
    r"\b(chest pain|trouble breathing|sudden weakness|severe bleeding)\b",
    re.IGNORECASE,
)
_PROMPT_PATH = Path(__file__).resolve().parents[1] / "prompts" / "catalog-match.txt"
_CLAUDE_ENDPOINT = "https://api.anthropic.com/v1/messages"
_CLAUDE_VERSION = "2023-06-01"
_REQUEST_TIMEOUT = (3, 8)


class ClaudeGatewayError(RuntimeError):
    """Raised when a Claude response cannot be safely used."""


class ClaudeFeatureDisabled(ClaudeGatewayError):
    """Raised when Claude catalog matching is disabled."""


class ClaudeRateLimitExceeded(ClaudeGatewayError):
    """Raised when a subject exceeds the per-process request limit."""


class EmergencySafetyStop(ClaudeGatewayError):
    """Raised when emergency wording must bypass the AI flow."""


class MatchedCatalogIDs(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    matched_ids: list[StrictInt]


class SlidingWindowRateLimiter:
    """Bounded per-process request limiter; edge controls remain required."""

    def __init__(
        self,
        *,
        limit: int = 10,
        window_seconds: float = 60,
        max_subjects: int = 10_000,
    ) -> None:
        if limit < 1 or window_seconds <= 0 or max_subjects < 1:
            raise ValueError("Rate-limit settings must be positive.")
        self._limit = limit
        self._window_seconds = window_seconds
        self._max_subjects = max_subjects
        self._requests: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()
        self._lock = threading.Lock()

    def consume(self, subject: str, feature: str, now: float | None = None) -> None:
        if not subject:
            raise ValueError("A verified subject is required for AI rate limiting.")
        timestamp = time.monotonic() if now is None else now
        key = (subject, feature)
        with self._lock:
            cutoff = timestamp - self._window_seconds
            while self._requests:
                oldest_key = next(iter(self._requests))
                oldest_requests = self._requests[oldest_key]
                while oldest_requests and oldest_requests[0] <= cutoff:
                    oldest_requests.popleft()
                if oldest_requests:
                    break
                self._requests.popitem(last=False)

            requests = self._requests.get(key)
            if requests is None:
                if len(self._requests) >= self._max_subjects:
                    raise ClaudeRateLimitExceeded(
                        "AI service is busy. Try again shortly."
                    )
                requests = deque()
                self._requests[key] = requests
            else:
                self._requests.move_to_end(key)

            while requests and requests[0] <= cutoff:
                requests.popleft()
            if len(requests) >= self._limit:
                raise ClaudeRateLimitExceeded(
                    "Too many AI requests. Please wait a moment and try again."
                )
            requests.append(timestamp)


_rate_limiter = SlidingWindowRateLimiter()


def _read_model_response(response: requests.Response) -> MatchedCatalogIDs:
    try:
        response_data = response.json()
        content = response_data["content"]
        text = next(
            item["text"]
            for item in content
            if item.get("type") == "text" and isinstance(item.get("text"), str)
        )
        return MatchedCatalogIDs.model_validate_json(text)
    except (
        AttributeError,
        KeyError,
        StopIteration,
        TypeError,
        ValueError,
        ValidationError,
    ) as error:
        raise ClaudeGatewayError(
            "AI returned an invalid catalog match. Search without AI or ask the pharmacy."
        ) from error


def is_emergency_query(query: str) -> bool:
    return bool(_EMERGENCY_PATTERN.search(query))


def match_catalog_ids_with_claude(
    query: str,
    candidates: list[dict[str, Any]],
    *,
    db: Session,
    subject_id: str,
    consent_purpose: str = "claude_catalog_match",
    feature_name: str = "claude_catalog_match",
) -> set[int]:
    """Match only retrieved catalog listings; never transmit unmatched query text."""
    if not isinstance(query, str) or not query.strip() or len(query) > 500:
        raise ClaudeGatewayError("Enter a medicine name to search.")
    if not isinstance(candidates, list) or len(candidates) > MAX_INPUT_CANDIDATES:
        raise ClaudeGatewayError(
            f"AI matching is limited to {MAX_INPUT_CANDIDATES} catalog listings."
        )
    if is_emergency_query(query):
        raise EmergencySafetyStop("Call emergency services now")
    if not subject_id:
        raise ClaudeGatewayError("A verified customer account is required for AI matching.")
    consent = db.get(CustomerConsent, (subject_id, consent_purpose))
    if consent is None or not consent.consented:
        raise ClaudeGatewayError("Explicit consent is required before AI matching.")
    if not feature_enabled(feature_name):
        raise ClaudeFeatureDisabled("Claude catalog matching is not enabled.")

    safe_query, retrieved = retrieve_catalog_candidates(query, candidates)
    if not retrieved:
        return set()
    _rate_limiter.consume(subject_id, feature_name)

    api_key_file = os.environ.get("ANTHROPIC_API_KEY_FILE", "").strip()
    if api_key_file:
        try:
            api_key = Path(api_key_file).read_text(encoding="utf-8").strip()
        except OSError as error:
            raise ClaudeGatewayError(
                "AI matching is not configured. Search without AI."
            ) from error
    else:
        api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        raise ClaudeGatewayError("AI matching is not configured. Search without AI.")
    model = os.environ.get("ANTHROPIC_CATALOG_MODEL", "claude-haiku-5-5").strip()
    try:
        prompt = _PROMPT_PATH.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ClaudeGatewayError("AI matching is unavailable. Search without AI.") from error

    candidate_ids = {item["id"] for item in retrieved}
    request_body = {
        "model": model,
        "max_tokens": 128,
        "system": prompt,
        "messages": [
            {
                "role": "user",
                "content": json.dumps(
                    {"query": safe_query, "candidates": retrieved},
                    ensure_ascii=True,
                    separators=(",", ":"),
                ),
            }
        ],
        "output_config": {
            "format": {
                "type": "json_schema",
                "schema": MatchedCatalogIDs.model_json_schema(),
            }
        },
    }
    logger.info(
        "Claude catalog matching started",
        extra={"feature": feature_name, "candidate_count": len(retrieved)},
    )

    for attempt in range(2):
        if attempt:
            request_body["messages"].append(
                {
                    "role": "user",
                    "content": "The previous response was invalid. Return valid JSON only.",
                }
            )
        try:
            response = requests.post(
                _CLAUDE_ENDPOINT,
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": _CLAUDE_VERSION,
                    "content-type": "application/json",
                },
                json=request_body,
                timeout=_REQUEST_TIMEOUT,
            )
        except requests.RequestException as error:
            raise ClaudeGatewayError(
                "AI matching is temporarily unavailable. Search without AI."
            ) from error
        if not response.ok:
            logger.warning(
                "Claude catalog matching failed",
                extra={
                    "feature": feature_name,
                    "status_code": response.status_code,
                },
            )
            raise ClaudeGatewayError(
                "AI matching is temporarily unavailable. Search without AI."
            )
        try:
            result = _read_model_response(response)
        except ClaudeGatewayError:
            if attempt == 0:
                continue
            raise

        if any(matched_id not in candidate_ids for matched_id in result.matched_ids):
            if attempt == 0:
                continue
            raise ClaudeGatewayError(
                "AI returned an invalid catalog match. Search without AI or ask the pharmacy."
            )
        logger.info(
            "Claude catalog matching completed",
            extra={"feature": feature_name, "match_count": len(result.matched_ids)},
        )
        return set(result.matched_ids)

    raise ClaudeGatewayError(
        "AI returned an invalid catalog match. Search without AI or ask the pharmacy."
    )
