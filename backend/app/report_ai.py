"""Strict Claude report transcription and explanation gateway."""

from __future__ import annotations

import base64
import json
import logging
import os
from pathlib import Path
from typing import Literal

import requests
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.feature_flags import feature_enabled

logger = logging.getLogger(__name__)
_ENDPOINT = "https://api.anthropic.com/v1/messages"
_EXTRACT_PROMPT = Path(__file__).resolve().parents[1] / "prompts" / "extract.txt"
_EXPLAIN_PROMPT = Path(__file__).resolve().parents[1] / "prompts" / "explain.txt"


class ReportAIError(RuntimeError):
    pass


class ExtractedTest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str | None = None
    value: str | None = None
    unit: str | None = None
    reference_range: str | None = None
    flag_printed_on_report: str | None = None
    confidence: float = Field(ge=0, le=1)


class ExtractedSection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str | None = None
    tests: list[ExtractedTest] = Field(max_length=100)


class ExtractedReport(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    error: Literal["not_a_medical_report"] | None = None
    patient_name: str | None = None
    report_date: str | None = None
    lab_name: str | None = None
    report_type: str | None = None
    sections: list[ExtractedSection] = Field(default_factory=list, max_length=30)
    unreadable_parts: list[str] = Field(default_factory=list, max_length=100)


class ExplainedTest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str
    what_it_measures: str
    outside_range: str
    ask_the_doctor: str
    critical: bool = False


class ExplainedReport(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    summary: str
    tests: list[ExplainedTest] = Field(max_length=100)


def _api_key() -> str:
    key_file = os.environ.get("ANTHROPIC_API_KEY_FILE", "").strip()
    if key_file:
        try:
            return Path(key_file).read_text(encoding="utf-8").strip()
        except OSError as error:
            raise ReportAIError("AI report service is not configured.") from error
    return os.environ.get("ANTHROPIC_API_KEY", "").strip()


def _model() -> str:
    return os.environ.get("ANTHROPIC_REPORT_MODEL", "claude-sonnet-5-5")


def _call_claude(
    prompt: str,
    payload: dict,
    schema_model: type[BaseModel],
) -> BaseModel:
    api_key = _api_key()
    if not api_key:
        raise ReportAIError("AI report service is not configured.")
    content = payload if isinstance(payload, list) else json.dumps(payload, ensure_ascii=True)
    body = {
        "model": _model(),
        "max_tokens": 3000,
        "system": prompt,
        "messages": [{"role": "user", "content": content}],
        "output_config": {
            "format": {
                "type": "json_schema",
                "schema": schema_model.model_json_schema(),
            }
        },
    }
    for attempt in range(2):
        if attempt:
            body["messages"].append(
                {"role": "user", "content": "Return valid JSON matching the schema only."}
            )
        try:
            response = requests.post(
                _ENDPOINT,
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=body,
                timeout=(3, 30),
            )
        except requests.RequestException as error:
            raise ReportAIError("Report AI is temporarily unavailable.") from error
        if not response.ok:
            raise ReportAIError("Report AI is temporarily unavailable.")
        try:
            content = response.json()["content"]
            text = next(
                item["text"]
                for item in content
                if item.get("type") == "text" and isinstance(item.get("text"), str)
            )
            return schema_model.model_validate_json(text)
        except (AttributeError, KeyError, StopIteration, TypeError, ValueError, ValidationError):
            if attempt == 0:
                continue
            raise ReportAIError("Report AI returned invalid data. Please ask a pharmacist.")
    raise ReportAIError("Report AI returned invalid data.")


def extract_report(image_or_pdf: bytes, media_type: str) -> ExtractedReport:
    if not feature_enabled("medical_reports"):
        raise ReportAIError("Medical reports are not enabled.")
    if media_type not in {"image/jpeg", "image/png", "image/webp", "application/pdf"}:
        raise ReportAIError("Use a PNG, JPEG, WebP, or PDF file.")
    if not image_or_pdf or len(image_or_pdf) > 8_000_000:
        raise ReportAIError("Report files must be smaller than 8 MB.")
    try:
        prompt = _EXTRACT_PROMPT.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ReportAIError("Report transcription prompt is unavailable.") from error
    kind = "document" if media_type == "application/pdf" else "image"
    source = {
        "type": "base64",
        "media_type": media_type,
        "data": base64.b64encode(image_or_pdf).decode("ascii"),
    }
    content = (
        [{"type": "document", "source": source}, {"type": "text", "text": "Transcribe only this printed report."}]
        if kind == "document"
        else [{"type": "image", "source": source}, {"type": "text", "text": "Transcribe only this printed report."}]
    )
    result = _call_claude(prompt, content, ExtractedReport)
    return result


def explain_report(confirmed_tests: list[dict]) -> ExplainedReport:
    if not feature_enabled("medical_reports"):
        raise ReportAIError("Medical reports are not enabled.")
    try:
        prompt = _EXPLAIN_PROMPT.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise ReportAIError("Report explanation prompt is unavailable.") from error
    payload = {"confirmed_tests": confirmed_tests}
    return _call_claude(prompt, payload, ExplainedReport)
