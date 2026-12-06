"""Agent platform foundations: MCP tool registry, approval tiers and audit hooks."""

from __future__ import annotations

import json
import os
import secrets
import threading
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

import requests
from pydantic import BaseModel, ConfigDict, Field, ValidationError


class AgentPlatformError(RuntimeError):
    pass


class AgentRoute(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    route: str = Field(pattern=r"^(inventory|orders|clinical_safety|delivery|payments|pharmacist|general|handoff)$")
    confidence: float = Field(ge=0, le=1)


MCP_SERVERS = (
    "catalog_inventory",
    "orders",
    "patient_profile",
    "review_queue",
    "delivery",
    "payments",
    "notifications",
)

TOOLS: dict[str, dict[str, dict[str, Any]]] = {
    "catalog_inventory": {
        "search": {"tier": 1, "description": "Read public catalog availability."},
        "alternatives": {"tier": 1, "description": "Find code-matched alternatives."},
        "back_in_stock_alert": {"tier": 2, "description": "Subscribe to an availability alert."},
        "reserve": {"tier": 3, "description": "Reserve prescription-linked stock."},
    },
    "orders": {
        "get_status": {"tier": 1, "description": "Read order status."},
        "add_to_cart": {"tier": 2, "description": "Add a catalog item to the customer's cart."},
        "create_request": {"tier": 2, "description": "Create a non-payment order request."},
        "change_address": {"tier": 2, "description": "Request an address change."},
        "cancel": {"tier": 2, "description": "Cancel an eligible order request."},
        "refund": {"tier": 3, "description": "Process a refund or policy exception."},
    },
    "patient_profile": {
        "get_consent_scoped_profile": {"tier": 1, "description": "Read an explicitly consented profile."},
    },
    "review_queue": {
        "get_item": {"tier": 1, "description": "Read a pharmacist review item."},
        "approve": {"tier": 3, "description": "Approve a review item."},
        "edit": {"tier": 3, "description": "Edit a review item."},
        "reject": {"tier": 3, "description": "Reject a review item."},
    },
    "delivery": {
        "get_status": {"tier": 1, "description": "Read delivery status."},
        "change_slot": {"tier": 2, "description": "Change a delivery slot."},
        "collect": {"tier": 2, "description": "Switch to store collection."},
        "cancel": {"tier": 2, "description": "Cancel a delivery."},
    },
    "payments": {
        "estimate": {"tier": 1, "description": "Estimate totals without collecting payment."},
        "authorize": {"tier": 3, "description": "Authorize payment or refund."},
    },
    "notifications": {
        "send": {"tier": 2, "description": "Send a customer notification."},
    },
}


def new_trace() -> tuple[str, str]:
    return secrets.token_hex(16), secrets.token_hex(8)


def route_request(text: str) -> AgentRoute:
    lowered = text.casefold()
    emergency_words = (
        "chest pain",
        "trouble breathing",
        "sudden weakness",
        "severe bleeding",
    )
    if any(word in lowered for word in emergency_words):
        return AgentRoute(route="handoff", confidence=1.0)
    if any(word in lowered for word in ("delivery", "courier", "late", "track")):
        return AgentRoute(route="delivery", confidence=0.9)
    if any(word in lowered for word in ("pay", "refund", "payment", "bill")):
        return AgentRoute(route="payments", confidence=0.9)
    if any(word in lowered for word in ("stock", "medicine", "product", "refill", "alternative")):
        return AgentRoute(route="inventory", confidence=0.75)
    if any(word in lowered for word in ("order", "cart", "address", "cancel")):
        return AgentRoute(route="orders", confidence=0.75)
    if any(word in lowered for word in ("allergy", "interaction", "symptom", "prescription")):
        return AgentRoute(route="clinical_safety", confidence=0.7)
    if "pharmacist" in lowered:
        return AgentRoute(route="pharmacist", confidence=0.9)
    if len(text.strip()) < 8:
        return AgentRoute(route="handoff", confidence=0.2)
    return AgentRoute(route="general", confidence=0.5)


_ACTION_LIMIT_LOCK = threading.Lock()
_SESSION_ACTIONS: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_SESSION_SPEND: dict[tuple[str, str], float] = defaultdict(float)


def consume_action_limit(subject_id: str, session_id: str, limit: int = 20) -> None:
    now = time.monotonic()
    key = (subject_id, session_id)
    with _ACTION_LIMIT_LOCK:
        window = _SESSION_ACTIONS[key]
        cutoff = now - 3600
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= limit:
            raise AgentPlatformError("The session action limit was reached. A pharmacist or support agent can help.")
        window.append(now)


def consume_spend_limit(subject_id: str, session_id: str, amount: float, limit: float = 100000.0) -> None:
    if amount < 0:
        raise AgentPlatformError("A negative spend amount is not allowed.")
    key = (subject_id, session_id)
    with _ACTION_LIMIT_LOCK:
        new_total = _SESSION_SPEND[key] + amount
        if new_total > limit:
            raise AgentPlatformError("The session spend limit was reached.")
        _SESSION_SPEND[key] = new_total


def sanitize_audit_payload(payload: dict[str, Any]) -> dict[str, Any]:
    forbidden = {
        "api_key",
        "authorization",
        "password",
        "otp",
        "pin",
        "card_number",
        "cvv",
        "raw_prompt",
        "prescription_text",
        "report_text",
    }
    return {
        key: "[redacted]"
        if key.casefold() in forbidden
        else value
        for key, value in payload.items()
    }
