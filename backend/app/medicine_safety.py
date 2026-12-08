"""Fail-closed cabinet sharing assessment; this module does not publish listings."""

from __future__ import annotations

import calendar
import os
import re
from dataclasses import dataclass
from datetime import date, timedelta
from typing import TypedDict


DEFAULT_DISCLAIMER = "Always follow your doctor's advice before use."
DEFAULT_DISPOSAL_TIPS = (
    "Do not share this pack. Keep it away from children and pets. "
    "Ask a local pharmacy or municipal waste service about safe disposal. "
    "Do not flush it unless the label or local guidance says to."
)


@dataclass(frozen=True)
class SafetyPolicy:
    country_code: str = "IN"
    allow_listings: bool = False
    minimum_days_to_expiry: int = 90
    disclaimer: str = DEFAULT_DISCLAIMER

    def __post_init__(self) -> None:
        if not re.fullmatch(r"[A-Z]{2}", self.country_code):
            raise ValueError("Medicine-sharing country code must be a two-letter ISO code.")
        if not 1 <= self.minimum_days_to_expiry <= 3650:
            raise ValueError("Minimum days to expiry must be between 1 and 3650.")
        if not self.disclaimer.strip() or len(self.disclaimer) > 500:
            raise ValueError("Medicine-sharing disclaimer must contain 1 to 500 characters.")


class SafetyReason(TypedDict):
    code: str
    message: str


def normalize_expiry_date(value: str) -> str:
    value = value.strip()
    month_year = re.fullmatch(r"(\d{2})/(\d{4})", value)
    if month_year:
        month, year = (int(part) for part in month_year.groups())
        if not 1 <= month <= 12:
            raise ValueError("Expiry must be a valid month and year.")
        return date(year, month, calendar.monthrange(year, month)[1]).isoformat()
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as error:
        raise ValueError("Enter expiry as MM/YYYY.") from error


def _environment_bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    normalized = value.strip().casefold()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off", ""}:
        return False
    raise RuntimeError(f"{name} must be a boolean value.")


def safety_policy_from_environment() -> SafetyPolicy:
    country_code = os.environ.get("MEDICINE_SHARE_COUNTRY_CODE", "IN").strip().upper()
    try:
        minimum_days = int(os.environ.get("MEDICINE_SHARE_MIN_DAYS_TO_EXPIRY", "90"))
    except ValueError as error:
        raise RuntimeError("MEDICINE_SHARE_MIN_DAYS_TO_EXPIRY must be an integer.") from error
    return SafetyPolicy(
        country_code=country_code,
        allow_listings=_environment_bool("MEDICINE_SHARE_COUNTRY_ALLOW_LISTINGS", False),
        minimum_days_to_expiry=minimum_days,
        disclaimer=os.environ.get("MEDICINE_SHARE_DISCLAIMER", DEFAULT_DISCLAIMER),
    )


def cabinet_expiry_status(expiry_date: date, today: date) -> str:
    if expiry_date < today:
        return "Expired"
    if expiry_date <= today + timedelta(days=90):
        return "Expiring soon"
    six_months_later = today.replace(
        year=today.year + (today.month + 5) // 12,
        month=(today.month + 5) % 12 + 1,
        day=1,
    )
    next_month = six_months_later.replace(day=28) + timedelta(days=4)
    last_day = (next_month - timedelta(days=next_month.day)).day
    six_months_later = six_months_later.replace(day=min(today.day, last_day))
    return "OK" if expiry_date > six_months_later else "Review"


def cabinet_expiry_reminder(
    expiry_date: date,
    today: date,
) -> dict[str, int | str] | None:
    days_remaining = (expiry_date - today).days
    if not 0 <= days_remaining <= 30:
        return None
    window_days = 7 if days_remaining <= 7 else 30
    return {
        "code": f"expiry_{window_days}_day",
        "window_days": window_days,
        "days_remaining": days_remaining,
    }


def evaluate_medicine_safety(
    *,
    expiry_date: date,
    pack_condition: str | None,
    storage_type: str | None,
    is_controlled: bool | None,
    is_injectable: bool | None,
    prescription_required: bool | None,
    recalled: bool | None,
    verified_clinic: bool = False,
    today: date,
    policy: SafetyPolicy,
) -> dict[str, object]:
    blocking: list[SafetyReason] = []
    notices: list[SafetyReason] = []
    days_to_expiry = (expiry_date - today).days

    if not policy.allow_listings:
        blocking.append({
            "code": "country_policy_disabled",
            "message": f"Medicine sharing is disabled for {policy.country_code} until local policy and legal review are completed.",
        })
    if pack_condition == "opened":
        blocking.append({"code": "opened_pack", "message": "Opened packs cannot be listed."})
    elif pack_condition != "sealed":
        blocking.append({"code": "pack_condition_unknown", "message": "Confirm that the pack is sealed before any sharing review."})

    if days_to_expiry < 0:
        blocking.append({"code": "expired", "message": "Expired medicines cannot be listed."})
    elif days_to_expiry < policy.minimum_days_to_expiry:
        blocking.append({
            "code": "expiry_too_soon",
            "message": f"At least {policy.minimum_days_to_expiry} days must remain before expiry.",
        })

    if storage_type is None:
        blocking.append({"code": "storage_type_unknown", "message": "Storage requirements have not been confirmed."})
    elif storage_type == "refrigerated" and not verified_clinic:
        blocking.append({"code": "refrigerated_requires_clinic", "message": "Refrigerated medicines are restricted to verified clinics."})

    if is_controlled is None:
        blocking.append({"code": "controlled_status_unknown", "message": "Controlled-medicine status has not been confirmed."})
    elif is_controlled and not verified_clinic:
        blocking.append({"code": "controlled_requires_clinic", "message": "Controlled medicines are restricted to verified clinics."})

    if is_injectable is None:
        blocking.append({"code": "injectable_status_unknown", "message": "Injectable status has not been confirmed."})
    elif is_injectable and not verified_clinic:
        blocking.append({"code": "injectable_requires_clinic", "message": "Injectables are restricted to verified clinics."})

    if prescription_required is None:
        blocking.append({"code": "prescription_status_unknown", "message": "Prescription status has not been confirmed."})
    elif prescription_required:
        notices.append({
            "code": "pharmacist_confirmation_required",
            "message": "A pharmacist must confirm the prescription medicine before handover.",
        })

    if recalled is None:
        blocking.append({"code": "recall_check_unavailable", "message": "A recall source has not been configured; this medicine cannot be cleared for listing."})
    elif recalled:
        blocking.append({"code": "recalled_batch", "message": "This batch appears on the recall list."})

    if pack_condition == "opened":
        notices.append({"code": "safe_disposal", "message": DEFAULT_DISPOSAL_TIPS})

    return {
        "country_code": policy.country_code,
        "days_to_expiry": days_to_expiry,
        "listing_rules_passed": not blocking,
        "can_list": policy.allow_listings and not blocking,
        "requires_pharmacist_confirmation": prescription_required is True,
        "blocking_reasons": blocking,
        "notices": notices,
        "disclaimer": policy.disclaimer,
    }
