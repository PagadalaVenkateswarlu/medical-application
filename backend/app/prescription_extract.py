"""Claude Sonnet prescription extraction with strict JSON validation."""

from __future__ import annotations

import base64
import os
from pathlib import Path

import requests
from pydantic import BaseModel, ConfigDict, Field, ValidationError


class PrescriptionExtractError(RuntimeError):
    pass


class ExtractedMedicine(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    medicine: str | None = None
    strength: str | None = None
    quantity: int | None = Field(default=None, ge=1, le=20)
    confidence: float = Field(ge=0, le=1)


class PrescriptionExtractResult(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    medicines: list[ExtractedMedicine] = Field(default_factory=list, max_length=20)
    unreadable_parts: list[str] = Field(default_factory=list, max_length=100)


def extract_prescription_image(image: bytes, media_type: str) -> PrescriptionExtractResult:
    api_key_file = os.environ.get("ANTHROPIC_API_KEY_FILE", "").strip()
    api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if api_key_file:
        try:
            api_key = Path(api_key_file).read_text(encoding="utf-8").strip()
        except OSError as error:
            raise PrescriptionExtractError("Prescription extraction is not configured.") from error
    if not api_key:
        raise PrescriptionExtractError("Prescription extraction is not configured.")
    prompt_path = Path(__file__).resolve().parents[1] / "prompts" / "prescription-extract.txt"
    try:
        prompt = prompt_path.read_text(encoding="utf-8").strip()
    except OSError as error:
        raise PrescriptionExtractError("Prescription extraction prompt is unavailable.") from error
    body = {
        "model": os.environ.get("ANTHROPIC_PRESCRIPTION_MODEL", "claude-sonnet-5-5"),
        "max_tokens": 1200,
        "system": prompt,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": base64.b64encode(image).decode("ascii")}},
                {"type": "text", "text": "Transcribe printed prescription data only."},
            ],
        }],
        "output_config": {
            "format": {
                "type": "json_schema",
                "schema": PrescriptionExtractResult.model_json_schema(),
            }
        },
    }
    for attempt in range(2):
        if attempt:
            body["messages"].append({"role": "user", "content": "Return valid JSON matching the schema only."})
        try:
            response = requests.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=body,
                timeout=(3, 30),
            )
        except requests.RequestException as error:
            raise PrescriptionExtractError("Prescription extraction is temporarily unavailable.") from error
        if not response.ok:
            raise PrescriptionExtractError("Prescription extraction is temporarily unavailable.")
        try:
            content = response.json()["content"]
            text = next(item["text"] for item in content if item.get("type") == "text" and isinstance(item.get("text"), str))
            return PrescriptionExtractResult.model_validate_json(text)
        except (AttributeError, KeyError, StopIteration, TypeError, ValueError, ValidationError):
            if attempt == 0:
                continue
            raise PrescriptionExtractError("Prescription extraction returned invalid data.")
    raise PrescriptionExtractError("Prescription extraction returned invalid data.")
