"""Authenticated FastAPI service for the GCP/PostgreSQL deployment."""

from __future__ import annotations

import os
import re
import hashlib
import html
import json
import base64
import math
import secrets
import urllib.error
import urllib.request
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import quote, urlsplit
from uuid import uuid4

import firebase_admin.auth as firebase_admin_auth
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth import AuthenticatedUser, get_current_user, get_identity_platform_app, get_optional_verified_user, get_verified_user, require_customer, require_owner
from app.database import get_customer_db, get_db, get_tenant_db
from app.AI.Agentic.insights_agent import build_insights
from app.models import (
    AuditEvent,
    Customer,
    Medicine,
    OnlineOrder,
    PrivacySettings,
    PrivacyRequestLog,
    Purchase,
    Sale,
    StaffInvitation,
    Store,
    StoreChatMessage,
    WorkspaceCollection,
)
from app.permissions import DEFAULT_STAFF_PERMISSIONS, STAFF_PERMISSION_KEYS
from app.vertex_ai import VertexAIError, match_catalog_ids, match_catalog_request

APP_ENV = os.environ.get("APP_ENV", "production").lower()
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
if APP_ENV == "development":
    ALLOWED_ORIGINS.extend(
        ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

app = FastAPI(
    title="Venkateswara Medical Store API",
    version="1.0.0",
    docs_url="/docs" if APP_ENV == "development" else None,
    redoc_url=None,
    openapi_url="/openapi.json" if APP_ENV == "development" else None,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def disable_api_response_caching(request: Request, call_next: Any) -> Response:
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = (
            "camera=(), microphone=(), geolocation=(self), display-capture=(self)"
        )
    return response


CollectionName = Literal["notes", "notifications", "online_orders"]
FORBIDDEN_COLLECTION_FIELDS = {
    "customer",
    "phone",
    "email",
    "customeremail",
    "customerphone",
    "address",
    "dateofbirth",
    "patient",
    "diagnosis",
    "prescription",
    "clinicalnotes",
    "reason",
}


class WorkspaceCollectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    payload: list[dict[str, Any]] = Field(max_length=10000)


class MedicineLabelInformationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    uses: str = Field(min_length=1, max_length=3000)
    precautions: str = Field(min_length=1, max_length=3000)
    side_effects: str = Field(min_length=1, max_length=3000)
    source_title: str = Field(min_length=1, max_length=200)
    source_url: str = Field(min_length=1, max_length=2048)
    reviewer_name: str = Field(min_length=1, max_length=120)
    pharmacist_review_confirmed: bool = False

    @field_validator("uses", "precautions", "side_effects", "source_title", "reviewer_name")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("source_url")
    @classmethod
    def require_https_source(cls, value: str) -> str:
        value = value.strip()
        parsed = urlsplit(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Use a secure HTTPS link to the official manufacturer package insert.")
        return value

    @model_validator(mode="after")
    def require_pharmacist_review(self) -> "MedicineLabelInformationInput":
        if not self.pharmacist_review_confirmed:
            raise ValueError("A responsible pharmacist must review this information before it can be saved.")
        return self


class MedicineInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=160)
    generic: str = Field(default="", max_length=160)
    brand: str = Field(default="", max_length=120)
    company: str = Field(default="", max_length=160)
    category: str = Field(default="Other", max_length=80)
    stock: int = Field(default=0, ge=0, le=1_000_000)
    price: Decimal = Field(default=Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    sales: int = Field(default=0, ge=0, le=1_000_000_000)
    expiry: str | None = Field(default=None, max_length=32)
    icon: str = Field(default="pill", max_length=32)
    tone: str = Field(default="mint", max_length=32)
    public_listed: bool = False
    prescription_required: bool = False
    label_information: MedicineLabelInformationInput | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Medicine name cannot be blank.")
        return value


class TransactionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["sale", "purchase"]
    medicineId: int
    quantity: int = Field(gt=0, le=100_000)
    unitPrice: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    customer: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=32)
    customerConsent: bool = False
    pharmacistReviewCompleted: bool = False


class PrivacySettingsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    customer_retention_months: int = Field(default=24, ge=1, le=120)
    transaction_retention_months: int | None = Field(default=None, ge=1, le=1200)
    privacy_contact_email: str | None = Field(default=None, max_length=254)

    @field_validator("privacy_contact_email")
    @classmethod
    def validate_privacy_contact(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid privacy contact email address.")
        return value


class CustomerRequestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=32)
    verification_method: Literal["in_person", "callback_to_on_file", "other"]
    identity_verified: Literal[True]


class StaffInvitationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    permissions: list[Literal["inventory", "sales"]] = Field(
        default_factory=lambda: list(DEFAULT_STAFF_PERMISSIONS),
        max_length=len(STAFF_PERMISSION_KEYS),
    )

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid staff email address.")
        return value

    @field_validator("permissions")
    @classmethod
    def normalize_permissions(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError("Staff permissions must not contain duplicates.")
        return [permission for permission in DEFAULT_STAFF_PERMISSIONS if permission in value]


class StaffPermissionsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    permissions: list[Literal["inventory", "sales"]] = Field(
        max_length=len(STAFF_PERMISSION_KEYS)
    )

    @field_validator("permissions")
    @classmethod
    def normalize_permissions(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError("Staff permissions must not contain duplicates.")
        return [permission for permission in DEFAULT_STAFF_PERMISSIONS if permission in value]


class StaffInvitationAcceptance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=32, max_length=128)


class StorefrontSettingsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    store_name: str = Field(min_length=1, max_length=120)
    store_address: str = Field(min_length=8, max_length=600)
    region: str = Field(min_length=2, max_length=120)
    postal_code: str = Field(min_length=6, max_length=6)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    contact_phone: str = Field(min_length=7, max_length=32)
    contact_email: str = Field(min_length=3, max_length=254)
    notification_email: str | None = Field(default=None, max_length=254)

    @model_validator(mode="after")
    def validate_store_coordinates(self) -> "StorefrontSettingsInput":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Enter both shop coordinates or leave both blank.")
        return self

    @field_validator("store_name", "store_address", "region", "contact_phone", "contact_email")
    @classmethod
    def strip_profile_fields(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Shop profile fields cannot be blank.")
        return value

    @field_validator("postal_code")
    @classmethod
    def validate_postal_code(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[1-9][0-9]{5}", value):
            raise ValueError("Enter a valid six-digit Indian PIN code.")
        return value

    @field_validator("contact_email", "notification_email")
    @classmethod
    def validate_notification_email(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip().casefold()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid order notification email address.")
        return value


class SourcingOrderInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    store_id: str = Field(min_length=1, max_length=128)
    region: str = Field(min_length=2, max_length=120)
    region_postal_code: str | None = Field(default=None, min_length=6, max_length=6)
    customer_name: str = Field(min_length=1, max_length=100)
    customer_phone: str = Field(min_length=7, max_length=32)
    delivery_address: str = Field(min_length=8, max_length=600)
    medicine_name: str = Field(min_length=1, max_length=160)
    quantity: int = Field(ge=1, le=20)
    screenshot_data: str = Field(min_length=40, max_length=2_800_000)
    privacy_notice_accepted: Literal[True]

    @field_validator("customer_name", "customer_phone", "delivery_address", "medicine_name", "region")
    @classmethod
    def strip_sourcing_fields(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("region_postal_code")
    @classmethod
    def validate_region_postal_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not re.fullmatch(r"[1-9][0-9]{5}", value):
            raise ValueError("Enter a valid six-digit Indian PIN code.")
        return value

    @field_validator("screenshot_data")
    @classmethod
    def validate_screenshot_data(cls, value: str) -> str:
        match = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})", value)
        if not match:
            raise ValueError("Attach a PNG, JPEG, or WebP screenshot.")
        try:
            image = base64.b64decode(match.group(2), validate=True)
        except ValueError as error:
            raise ValueError("The screenshot could not be decoded.") from error
        if not image or len(image) > 2_000_000:
            raise ValueError("Screenshots must be smaller than 2 MB.")
        image_signatures = {
            "png": image.startswith(b"\x89PNG\r\n\x1a\n"),
            "jpeg": image.startswith(b"\xff\xd8\xff"),
            "webp": len(image) >= 12 and image[:4] == b"RIFF" and image[8:12] == b"WEBP",
        }
        if not image_signatures[match.group(1)]:
            raise ValueError("The screenshot file does not match its image format.")
        return value


class OrderLineInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    medicine_id: int = Field(gt=0)
    quantity: int = Field(gt=0, le=20)


class PublicOrderInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    store_id: str = Field(min_length=1, max_length=128)
    region: str = Field(min_length=2, max_length=120)
    region_postal_code: str | None = Field(default=None, min_length=6, max_length=6)
    customer_name: str = Field(min_length=1, max_length=100)
    customer_phone: str = Field(min_length=7, max_length=32)
    delivery_address: str = Field(min_length=8, max_length=600)
    privacy_notice_accepted: Literal[True]
    items: list[OrderLineInput] = Field(min_length=1, max_length=20)

    @field_validator("customer_name", "customer_phone", "delivery_address", "region")
    @classmethod
    def strip_order_fields(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field cannot be blank.")
        return value

    @field_validator("region_postal_code")
    @classmethod
    def validate_region_postal_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not re.fullmatch(r"[1-9][0-9]{5}", value):
            raise ValueError("Enter a valid six-digit Indian PIN code.")
        return value


class OrderBillLineInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=160)
    quantity: int = Field(gt=0, le=20)
    unit_price: Decimal = Field(gt=0, max_digits=10, decimal_places=2)

    @field_validator("name")
    @classmethod
    def strip_bill_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Bill item names cannot be blank.")
        return value


class OrderStatusInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["reviewing", "confirmed", "declined", "completed"]
    bill_lines: list[OrderBillLineInput] | None = Field(default=None, max_length=20)
    delivery_fee: Decimal = Field(default=Decimal("0"), ge=0, max_digits=10, decimal_places=2)
    tax_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=10, decimal_places=2)
    payment_details: str = Field(default="", max_length=1000)
    pharmacist_review_completed: bool = False


class CustomerChatInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    store_id: str = Field(min_length=1, max_length=128)
    thread_id: str | None = Field(default=None, max_length=36)
    body: str = Field(min_length=1, max_length=1000)
    ai_assist: bool = False

    @field_validator("body")
    @classmethod
    def strip_message(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank.")
        return value


class NearbyCatalogSearchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(default="", max_length=100)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    ai_assist: bool = False

    @field_validator("query")
    @classmethod
    def strip_nearby_query(cls, value: str) -> str:
        return value.strip()


class PublicCatalogSearchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(default="", max_length=100)
    region: str = Field(default="", max_length=120)
    postal_code: str = Field(default="", max_length=6)
    ai_assist: bool = False

    @field_validator("query", "region", "postal_code", mode="before")
    @classmethod
    def strip_search_fields(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class PublicMedicineSuggestionsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=2, max_length=100)
    region: str = Field(default="", max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @field_validator("query", "region", mode="before")
    @classmethod
    def strip_suggestion_fields(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def require_search_location(self) -> "PublicMedicineSuggestionsInput":
        if sum(character.isalnum() for character in self.query) < 2:
            raise ValueError("Enter at least two letters or numbers.")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Choose a complete map location.")
        if self.latitude is None and len(self.region) < 2:
            raise ValueError("Choose a city, locality, or nearby map location first.")
        return self


class OwnerChatReplyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(min_length=1, max_length=1000)

    @field_validator("body")
    @classmethod
    def strip_message(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank.")
        return value


def _reject_sensitive_workspace_fields(payload: list[dict[str, Any]]) -> None:
    def visit(value: Any) -> bool:
        if isinstance(value, dict):
            return any(
                str(key).replace("_", "").casefold() in FORBIDDEN_COLLECTION_FIELDS
                or visit(child)
                for key, child in value.items()
            )
        if isinstance(value, list):
            return any(visit(child) for child in value)
        return False

    if visit(payload):
        raise HTTPException(
            status_code=422,
            detail="Customer or health-related information is not allowed in this collection.",
        )


def _send_staff_invitation(email: str, token: str) -> None:
    api_key = os.environ.get("SENDGRID_API_KEY")
    api_key_file = os.environ.get("SENDGRID_API_KEY_FILE")
    if not api_key and api_key_file:
        try:
            api_key = Path(api_key_file).read_text(encoding="utf-8").strip()
        except OSError as error:
            raise HTTPException(
                status_code=503,
                detail="Staff invitation email credentials are unavailable.",
            ) from error
    from_email = os.environ.get("INVITE_FROM_EMAIL")
    public_app_url = os.environ.get("PUBLIC_APP_URL")
    if not api_key or not from_email or not public_app_url:
        raise HTTPException(
            status_code=503,
            detail="Staff invitations are not configured. Contact the deployment administrator.",
        )

    parsed_url = urlsplit(public_app_url)
    if parsed_url.scheme != "https" and parsed_url.hostname not in {"localhost", "127.0.0.1"}:
        raise HTTPException(status_code=503, detail="Staff invitation URL must use HTTPS.")
    invite_url = f"{public_app_url.rstrip('/')}?staffInvite={quote(token)}"
    safe_url = html.escape(invite_url, quote=True)
    payload = {
        "personalizations": [{"to": [{"email": email}]}],
        "from": {"email": from_email},
        "subject": "Invitation to access a medical store workspace",
        "content": [
            {
                "type": "text/plain",
                "value": f"You have been invited to access a store workspace as staff. Accept within 24 hours: {invite_url}",
            },
            {
                "type": "text/html",
                "value": f'<p>You have been invited to access a store workspace as staff.</p><p><a href="{safe_url}">Review and accept invitation</a></p><p>This link expires in 24 hours. If you did not expect this invitation, ignore this email.</p>',
            },
        ],
    }
    request = urllib.request.Request(
        "https://api.sendgrid.com/v3/mail/send",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            if response.status not in (200, 202):
                raise HTTPException(status_code=502, detail="Invitation email provider rejected the request.")
    except urllib.error.HTTPError as error:
        raise HTTPException(status_code=502, detail="Invitation email could not be delivered.") from error
    except urllib.error.URLError as error:
        raise HTTPException(status_code=502, detail="Invitation email service is temporarily unavailable.") from error
    except TimeoutError as error:
        raise HTTPException(status_code=502, detail="Invitation email service is temporarily unavailable.") from error


def _build_label_information(
    information: MedicineLabelInformationInput,
) -> dict[str, str]:
    return {
        **information.model_dump(exclude={"pharmacist_review_confirmed"}),
        "reviewed_at": datetime.now(timezone.utc).isoformat(),
    }


def _jsonable_medicine(row: Medicine, *, include_sales: bool = True) -> dict[str, Any]:
    value = {
        "id": int(row.id),
        "name": row.name,
        "generic": row.generic,
        "brand": row.brand,
        "company": row.company,
        "category": row.category,
        "stock": row.stock,
        "price": float(row.price),
        "expiry": row.expiry,
        "icon": row.icon,
        "tone": row.tone,
        "public_listed": row.public_listed,
        "prescription_required": row.prescription_required,
        "label_information": getattr(row, "label_information", None),
    }
    if include_sales:
        value["sales"] = row.sales
    return value


def _public_label_information(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or not value.get("reviewed_at"):
        return None
    fields = (
        "uses",
        "precautions",
        "side_effects",
        "source_title",
        "source_url",
        "reviewed_at",
    )
    if any(not isinstance(value.get(field), str) or not value[field].strip() for field in fields):
        return None
    try:
        source = urlsplit(value["source_url"])
    except ValueError:
        return None
    if source.scheme != "https" or not source.hostname or source.username or source.password:
        return None
    return {field: value[field] for field in fields}


def _jsonable_transaction(
    row: Sale | Purchase,
    kind: str,
    *,
    include_customer: bool = True,
) -> dict[str, Any]:
    value = {
        "id": row.id,
        "reference": row.reference,
        "medicineId": row.medicine_id,
        "medicine": row.medicine_name,
        "company": row.company,
        "quantity": row.quantity,
        "unitPrice": float(row.unit_price),
        "amount": float(row.amount),
        "date": row.created_at.astimezone().strftime("%d %b %Y, %I:%M %p"),
        "createdAt": row.created_at.isoformat(),
        "payment": "Supplier purchase" if kind == "purchase" else "Recorded sale",
        "status": "Received" if kind == "purchase" else "Completed",
    }
    if kind == "sale" and include_customer:
        if row.customer_id and row.customer and (row.customer.name or row.customer.phone):
            value["customer"] = row.customer.name
            value["phone"] = row.customer.phone
            value["customerConsent"] = True
            value["customerConsentAt"] = row.customer.consent_at.isoformat()
            value["customerConsentNoticeVersion"] = row.customer.consent_notice_version
        if row.customer_data_anonymized_at:
            value["customerDataAnonymizedAt"] = row.customer_data_anonymized_at.isoformat()
    return value


def _audit(
    db: Session,
    owner_id: str,
    user_id: str,
    event_type: str,
    collection: str | None = None,
    record_count: int | None = None,
) -> None:
    db.add(
        AuditEvent(
            owner_id=owner_id,
            actor_id=user_id,
            event_type=event_type,
            collection=collection,
            record_count=record_count,
        )
    )


def _ensure_store(db: Session, user: AuthenticatedUser) -> Store:
    store = db.get(Store, user.uid)
    if store is None:
        if user.role != "owner":
            raise HTTPException(status_code=403, detail="The assigned store is unavailable.")
        store = Store(id=user.uid, store_name=(user.name or "My Store")[:120])
        db.add(store)
        db.flush()
        db.add(PrivacySettings(owner_id=user.uid))
        db.flush()
    elif user.role == "owner" and db.get(PrivacySettings, user.uid) is None:
        db.add(PrivacySettings(owner_id=user.uid))
        db.flush()
    return store


def _staff_permissions_for_user(db: Session, user: AuthenticatedUser) -> tuple[str, ...]:
    if user.role != "staff":
        return ()
    permissions: Any = user.staff_permissions
    if permissions is None:
        actor_uid = user.actor_uid
        if not actor_uid:
            raise HTTPException(status_code=403, detail="This staff account has no active store assignment.")
        invitation = db.scalar(
            select(StaffInvitation)
            .where(
                StaffInvitation.owner_id == user.uid,
                StaffInvitation.accepted_by == actor_uid,
                StaffInvitation.accepted_at.is_not(None),
                StaffInvitation.revoked_at.is_(None),
            )
            .order_by(StaffInvitation.accepted_at.desc())
            .limit(1)
            .with_for_update(read=True)
        )
        if invitation is None:
            raise HTTPException(status_code=403, detail="This staff account has no active store assignment.")
        permissions = invitation.permissions
    if not isinstance(permissions, (list, tuple, set, frozenset)):
        raise HTTPException(status_code=503, detail="Staff access settings are invalid.")
    if any(
        not isinstance(permission, str) or permission not in STAFF_PERMISSION_KEYS
        for permission in permissions
    ):
        raise HTTPException(status_code=503, detail="Staff access settings are invalid.")
    return tuple(permission for permission in DEFAULT_STAFF_PERMISSIONS if permission in permissions)


def require_staff_permission(permission: str):
    if permission not in STAFF_PERMISSION_KEYS:
        raise ValueError(f"Unknown staff permission: {permission}")

    def authorize(
        user: AuthenticatedUser = Depends(get_current_user),
        db: Session = Depends(get_tenant_db),
    ) -> AuthenticatedUser:
        if user.role == "owner":
            return user
        if user.role != "staff":
            raise HTTPException(status_code=403, detail="A store account is required.")
        permissions = _staff_permissions_for_user(db, user)
        if permission not in permissions:
            raise HTTPException(status_code=403, detail="The store owner has not granted this access.")
        return replace(user, staff_permissions=permissions)

    return authorize


def _staff_workspace_data(
    data: dict[str, Any], permissions: tuple[str, ...]
) -> dict[str, Any]:
    medicines = data["medicines"]
    if "inventory" not in permissions:
        medicines = [
            medicine
            for medicine in medicines
            if medicine.get("stock", 0) > 0 and not medicine.get("prescription_required")
        ]
    return {
        "medicines": medicines,
        "sales": [],
        "purchases": [],
    }


@app.get("/health/live")
def liveness() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/ready")
def readiness(db: Session = Depends(get_db)) -> dict[str, str]:
    try:
        db.execute(select(1))
    except SQLAlchemyError as error:
        raise HTTPException(status_code=503, detail="Database unavailable.") from error
    return {"status": "ready"}


@app.post("/api/customer/activate")
def activate_customer_account(
    user: Annotated[AuthenticatedUser, Depends(get_verified_user)],
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if user.role != "owner":
        raise HTTPException(status_code=409, detail="This account already has a role assignment.")
    actor_uid = user.actor_uid or user.uid
    db.execute(
        text("select set_config('app.user_id', :user_id, true)"),
        {"user_id": actor_uid},
    )
    if db.get(Store, actor_uid) is not None:
        raise HTTPException(status_code=409, detail="A store-owner account cannot be converted to a customer account.")
    firebase_user = firebase_admin_auth.get_user(actor_uid, app=get_identity_platform_app())
    claims = dict(firebase_user.custom_claims or {})
    if claims.get("store_role") not in (None, "owner"):
        raise HTTPException(status_code=409, detail="This account already has a role assignment.")
    claims["store_role"] = "customer"
    claims.pop("store_owner_id", None)
    firebase_admin_auth.set_custom_user_claims(actor_uid, claims, app=get_identity_platform_app())
    return {"status": "activated", "message": "Customer account enabled. Sign in again to continue."}


@app.get("/api/storefront/settings")
def get_storefront_settings(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    store = _ensure_store(db, user)
    db.commit()
    return {
        "enabled": store.public_storefront_enabled,
        "store_name": store.store_name,
        "store_address": store.store_address or "",
        "region": store.region or "",
        "postal_code": store.postal_code or "",
        "latitude": store.latitude,
        "longitude": store.longitude,
        "contact_phone": store.contact_phone or "",
        "contact_email": store.contact_email or "",
        "notification_email": store.notification_email,
    }


@app.post("/api/public/catalog")
def search_public_catalog(
    body: PublicCatalogSearchInput,
    db: Session = Depends(get_db),
    user: AuthenticatedUser | None = Depends(get_optional_verified_user),
) -> list[dict[str, Any]]:
    return get_public_catalog(
        query=body.query,
        region=body.region,
        postal_code=body.postal_code,
        ai_assist=body.ai_assist,
        db=db,
        user=user,
    )


@app.post("/api/public/catalog/suggestions")
def suggest_public_medicines(
    body: PublicMedicineSuggestionsInput,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stores = _public_stores_for_search(
        db=db,
        region=body.region,
        postal_code="",
        latitude=body.latitude,
        longitude=body.longitude,
    )
    if not stores:
        return {"suggestions": [], "correction": None}

    medicines = db.scalars(
        select(Medicine)
        .where(
            Medicine.owner_id.in_([store.id for store in stores]),
            Medicine.public_listed.is_(True),
        )
        .order_by(Medicine.name)
        .limit(1000)
    ).all()
    return _rank_public_medicine_suggestions(body.query, medicines)


def get_public_catalog(
    query: str = "",
    region: str = "",
    postal_code: str = "",
    ai_assist: bool = False,
    db: Session = Depends(get_db),
    user: AuthenticatedUser | None = Depends(get_optional_verified_user),
) -> list[dict[str, Any]]:
    return _search_public_catalog(
        query=query,
        region=region,
        postal_code=postal_code,
        ai_assist=ai_assist,
        db=db,
        user=user,
    )


@app.post("/api/public/catalog/nearby")
def get_nearby_public_catalog(
    body: NearbyCatalogSearchInput,
    db: Session = Depends(get_db),
    user: AuthenticatedUser | None = Depends(get_optional_verified_user),
) -> list[dict[str, Any]]:
    return _search_public_catalog(
        query=body.query,
        region="",
        postal_code="",
        ai_assist=body.ai_assist,
        db=db,
        user=user,
        latitude=body.latitude,
        longitude=body.longitude,
    )


def _haversine_km(latitude: float, longitude: float, store_latitude: float, store_longitude: float) -> float:
    latitude_delta = math.radians(store_latitude - latitude)
    longitude_delta = math.radians(store_longitude - longitude)
    haversine = (
        math.sin(latitude_delta / 2) ** 2
        + math.cos(math.radians(latitude))
        * math.cos(math.radians(store_latitude))
        * math.sin(longitude_delta / 2) ** 2
    )
    return 6371.0 * 2 * math.asin(math.sqrt(min(1.0, haversine)))


def _public_stores_for_search(
    *,
    db: Session,
    region: str,
    postal_code: str,
    latitude: float | None,
    longitude: float | None,
) -> list[Store]:
    stores_query = select(Store).where(Store.public_storefront_enabled.is_(True))
    nearby = latitude is not None and longitude is not None
    if nearby:
        latitude_radians = func.radians(latitude)
        store_latitude_radians = func.radians(Store.latitude)
        latitude_delta = store_latitude_radians - latitude_radians
        longitude_delta = func.radians(Store.longitude - longitude)
        haversine = (
            func.pow(func.sin(latitude_delta / 2), 2)
            + func.cos(latitude_radians)
            * func.cos(store_latitude_radians)
            * func.pow(func.sin(longitude_delta / 2), 2)
        )
        distance = 6371.0 * 2 * func.asin(func.sqrt(func.least(1.0, haversine)))
        stores_query = stores_query.where(
            Store.latitude.is_not(None),
            Store.longitude.is_not(None),
            distance <= 25,
        ).order_by(distance, Store.store_name)
        stores = db.scalars(stores_query.limit(100)).all()
        stores = [
            store
            for store in stores
            if store.latitude is not None
            and store.longitude is not None
            and _haversine_km(
                latitude,
                longitude,
                store.latitude,
                store.longitude,
            ) <= 25
        ]
        stores.sort(
            key=lambda store: (
                _haversine_km(
                    latitude,
                    longitude,
                    store.latitude,
                    store.longitude,
                ),
                store.store_name,
            )
        )
        return stores

    if region:
        stores_query = stores_query.where(func.lower(Store.region) == region.casefold())
    if postal_code:
        stores_query = stores_query.where(Store.postal_code == postal_code)
    return db.scalars(stores_query.order_by(Store.store_name).limit(100)).all()


def _normalize_medicine_match(value: str) -> str:
    return "".join(character for character in value.casefold() if character.isalnum())


def _rank_public_medicine_suggestions(
    query: str,
    medicines: list[Medicine],
) -> dict[str, Any]:
    normalized_query = _normalize_medicine_match(query)
    ranked: dict[str, tuple[int, float, str]] = {}
    fuzzy_candidates = []
    for medicine in medicines:
        name = medicine.name.strip()
        normalized_name = _normalize_medicine_match(name)
        if not normalized_name:
            continue
        fields = [
            name,
            getattr(medicine, "generic", ""),
            getattr(medicine, "brand", ""),
        ]
        normalized_fields = [
            _normalize_medicine_match(value or "") for value in fields
        ]
        if normalized_query == normalized_name:
            rank = (0, 1.0)
        elif normalized_name.startswith(normalized_query):
            rank = (1, 1.0)
        elif any(value.startswith(normalized_query) for value in normalized_fields):
            rank = (2, 1.0)
        elif any(normalized_query in value for value in normalized_fields):
            rank = (3, 1.0)
        elif len(normalized_query) >= 5:
            fuzzy_candidates.append((name, normalized_name, fields, normalized_fields))
            continue
        else:
            continue

        current = ranked.get(normalized_name)
        candidate = (rank[0], rank[1], name)
        if current is None or (rank[0], -rank[1], name) < (
            current[0],
            -current[1],
            current[2],
        ):
            ranked[normalized_name] = candidate

    if not ranked:
        for name, normalized_name, fields, normalized_fields in fuzzy_candidates:
            tokens = {
                token.casefold()
                for value in fields
                for token in re.findall(r"[^\W_]+", value or "")
            }
            tokens.update(value for value in normalized_fields if value)
            similarity = max(
                (
                    SequenceMatcher(None, normalized_query, token).ratio()
                    for token in tokens
                    if len(token) >= 5
                ),
                default=0.0,
            )
            if similarity >= 0.82:
                current = ranked.get(normalized_name)
                candidate = (4, similarity, name)
                if current is None or (-similarity, name) < (
                    -current[1],
                    current[2],
                ):
                    ranked[normalized_name] = candidate

    ordered = sorted(
        ranked.values(),
        key=lambda item: (item[0], -item[1], item[2].casefold()),
    )
    fuzzy = [item for item in ordered if item[0] == 4]
    correction = None
    if fuzzy and fuzzy[0][1] >= 0.88:
        runner_up_score = fuzzy[1][1] if len(fuzzy) > 1 else 0.0
        if fuzzy[0][1] - runner_up_score >= 0.05:
            correction = fuzzy[0][2]
    return {
        "suggestions": [item[2] for item in ordered[:10]],
        "correction": correction,
    }


def _search_public_catalog(
    *,
    query: str,
    region: str,
    postal_code: str,
    ai_assist: bool,
    db: Session,
    user: AuthenticatedUser | None,
    latitude: float | None = None,
    longitude: float | None = None,
) -> list[dict[str, Any]]:
    nearby = latitude is not None and longitude is not None
    normalized_region = region.strip()
    normalized_postal_code = postal_code.strip()
    if normalized_region and len(normalized_region) < 2:
        raise HTTPException(status_code=422, detail="Enter a city, locality, or region name.")
    if normalized_postal_code and not re.fullmatch(r"[1-9][0-9]{5}", normalized_postal_code):
        raise HTTPException(status_code=422, detail="Enter a valid six-digit Indian PIN code.")
    if not nearby and normalized_postal_code and not normalized_region:
        raise HTTPException(status_code=422, detail="Choose a city or locality when filtering by PIN code.")
    if ai_assist and (user is None or user.role != "customer"):
        raise HTTPException(
            status_code=401 if user is None else 403,
            detail="Sign in with a verified customer account to use AI-assisted search.",
        )
    stores = _public_stores_for_search(
        db=db,
        region=normalized_region,
        postal_code=normalized_postal_code,
        latitude=latitude,
        longitude=longitude,
    )
    if not stores:
        return []
    store_ids = [store.id for store in stores]
    search = query.strip()[:100]
    medicines_query = select(Medicine).where(
        Medicine.owner_id.in_(store_ids),
        Medicine.public_listed.is_(True),
    )
    if search:
        pattern = f"%{search}%"
        medicines_query = medicines_query.where(
            Medicine.name.ilike(pattern)
            | Medicine.generic.ilike(pattern)
            | Medicine.brand.ilike(pattern)
            | Medicine.company.ilike(pattern)
        )
    medicines = (
        db.scalars(medicines_query.order_by(Medicine.name).limit(1000)).all()
        if search
        else []
    )
    ai_matched_ids: set[int] = set()
    if search and ai_assist and not medicines and not _is_medical_advice_request(search):
        candidate_medicines = db.scalars(
            select(Medicine)
            .where(
                Medicine.owner_id.in_(store_ids),
                Medicine.public_listed.is_(True),
            )
            .order_by(Medicine.name)
            .limit(251)
        ).all()
        if len(candidate_medicines) > 250:
            raise HTTPException(
                status_code=422,
                detail="AI matching is limited to 250 local listings. Use a more specific name or search without AI.",
            )
        if candidate_medicines:
            try:
                ai_matched_ids = match_catalog_ids(
                    search,
                    [
                        {
                            "id": medicine.id,
                            "name": medicine.name,
                            "generic": medicine.generic,
                            "brand": medicine.brand,
                        }
                        for medicine in candidate_medicines
                    ],
                )
            except VertexAIError as error:
                raise HTTPException(status_code=503, detail=str(error)) from error
        medicines = [
            medicine for medicine in candidate_medicines
            if medicine.id in ai_matched_ids
        ]
    by_store: dict[str, list[dict[str, Any]]] = {store.id: [] for store in stores}
    for medicine in medicines:
        by_store[medicine.owner_id].append(
            {
                "id": medicine.id,
                "name": medicine.name,
                "generic": medicine.generic,
                "brand": medicine.brand,
                "company": medicine.company,
                "category": medicine.category,
                "price": str(medicine.price),
                "available": medicine.stock > 0,
                "prescription_required": medicine.prescription_required,
                "ai_assisted": medicine.id in ai_matched_ids,
                "label_information": _public_label_information(
                    getattr(medicine, "label_information", None)
                ),
            }
        )
    result = [
        {
            "id": store.id,
            "name": store.store_name,
            "address": store.store_address,
            "region": store.region,
            **(
                {
                    "latitude": store.latitude,
                    "longitude": store.longitude,
                }
                if getattr(store, "latitude", None) is not None
                and getattr(store, "longitude", None) is not None
                else {}
            ),
            "phone": store.contact_phone,
            "email": store.contact_email,
            "medicines": by_store[store.id],
            **(
                {
                    "distance_km": round(
                        _haversine_km(
                            latitude,
                            longitude,
                            store.latitude,
                            store.longitude,
                        ),
                        1,
                    )
                }
                if nearby and store.latitude is not None and store.longitude is not None
                else {}
            ),
        }
        for store in stores
    ]
    if nearby:
        result.sort(key=lambda store: (store["distance_km"], store["name"]))
    return result


@app.put("/api/storefront/settings")
def update_storefront_settings(
    body: StorefrontSettingsInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    store = _ensure_store(db, user)
    store.public_storefront_enabled = body.enabled
    store.store_name = body.store_name
    store.store_address = body.store_address
    store.region = body.region
    store.postal_code = body.postal_code
    store.latitude = body.latitude
    store.longitude = body.longitude
    store.contact_phone = body.contact_phone
    store.contact_email = body.contact_email
    store.notification_email = body.notification_email
    _audit(db, user.uid, user.actor_uid or user.uid, "storefront.settings.updated")
    db.commit()
    return {
        "enabled": store.public_storefront_enabled,
        "store_name": store.store_name,
        "store_address": store.store_address or "",
        "region": store.region or "",
        "postal_code": store.postal_code or "",
        "latitude": store.latitude,
        "longitude": store.longitude,
        "contact_phone": store.contact_phone or "",
        "contact_email": store.contact_email or "",
        "notification_email": store.notification_email,
    }


def _jsonable_order(order: OnlineOrder) -> dict[str, Any]:
    return {
        "id": order.id,
        "store_id": order.owner_id,
        "store_name": order.store_name,
        "customer_email": order.customer_email,
        "customer_name": order.customer_name,
        "customer_phone": order.customer_phone,
        "delivery_address": order.delivery_address,
        "region": order.region,
        "items": order.items,
        "sourcing_medicine_name": order.sourcing_medicine_name,
        "sourcing_quantity": order.sourcing_quantity,
        "region_postal_code": order.region_postal_code,
        "bill": order.bill,
        "status": order.status,
        "requires_pharmacist_review": order.requires_pharmacist_review,
        "created_at": order.created_at.isoformat(),
        "updated_at": order.updated_at.isoformat(),
    }


def _build_order_bill(
    order: OnlineOrder, store: Store, body: OrderStatusInput
) -> dict[str, Any]:
    if body.bill_lines is None or not body.bill_lines:
        raise HTTPException(status_code=422, detail="Add final item prices before confirming this request.")
    if not body.payment_details.strip():
        raise HTTPException(status_code=422, detail="Add payment instructions before issuing the bill.")

    expected_lines = (
        [(order.sourcing_medicine_name, order.sourcing_quantity)]
        if order.sourcing_medicine_name
        else [(item["name"], item["quantity"]) for item in order.items]
    )
    supplied_lines = [(line.name, line.quantity) for line in body.bill_lines]
    if supplied_lines != expected_lines:
        raise HTTPException(
            status_code=422,
            detail="Bill items and quantities must match the customer's request.",
        )

    lines = []
    subtotal = Decimal("0")
    for line in body.bill_lines:
        amount = (line.unit_price * line.quantity).quantize(Decimal("0.01"))
        subtotal += amount
        lines.append(
            {
                "name": line.name,
                "quantity": line.quantity,
                "unit_price": str(line.unit_price),
                "amount": str(amount),
            }
        )
    total = (subtotal + body.delivery_fee + body.tax_amount).quantize(Decimal("0.01"))
    if total <= 0:
        raise HTTPException(status_code=422, detail="The bill total must be greater than zero.")

    return {
        "issued_at": datetime.now(timezone.utc).isoformat(),
        "store": {
            "name": store.store_name,
            "address": store.store_address or "",
            "region": store.region or "",
            "postal_code": store.postal_code or "",
            "phone": store.contact_phone or "",
            "email": store.contact_email or "",
        },
        "items": lines,
        "subtotal": str(subtotal.quantize(Decimal("0.01"))),
        "delivery_fee": str(body.delivery_fee),
        "tax_amount": str(body.tax_amount),
        "total": str(total),
        "payment_details": body.payment_details.strip(),
        "payment_note": "No online payment was collected. Arrange payment using the store's instructions.",
    }


def _validate_order_transition(
    order: OnlineOrder, next_status: str, pharmacist_review_completed: bool = False
) -> None:
    allowed = {
        "requested": {"reviewing", "declined"},
        "reviewing": {"confirmed", "declined"},
        "confirmed": {"completed", "declined"},
        "declined": set(),
        "completed": set(),
    }
    if next_status not in allowed.get(order.status, set()):
        raise HTTPException(status_code=409, detail="This order status transition is not allowed.")
    if (
        next_status == "confirmed"
        and order.requires_pharmacist_review
        and not pharmacist_review_completed
    ):
        raise HTTPException(
            status_code=409,
            detail="A pharmacist must review this request before it can be confirmed.",
        )


def _is_medical_advice_request(body: str) -> bool:
    lowered = body.casefold()
    return bool(re.search(
        r"\b(symptom\w*|diagnos\w*|treat\w*|dosage\w*|dose\w*|side effects?|"
        r"adverse reactions?|pregnan\w*|interact\w*|safe to take|can i take|"
        r"should i take|what should i|how much should|how to use|medical advice|"
        r"overdose\w*|allergic reactions?|headache\w*|fever\w*|pain\w*|cough\w*|"
        r"rash\w*|nausea\w*|vomit\w*|diarrh\w*|breath\w*|chest pain|bleed\w*|"
        r"swelling|dizz\w*|blood pressure|blood sugar|pregnant|my child)\b",
        lowered,
    ))


def _matching_chat_medicines(body: str, medicines: list[Medicine]) -> list[Medicine]:
    lowered = body.casefold()
    return [
        medicine
        for medicine in medicines
        if any(
            term
            and len(term.strip()) >= 3
            and re.search(rf"(?<!\w){re.escape(term.strip().casefold())}(?!\w)", lowered)
            for term in (medicine.name, medicine.generic, medicine.brand)
        )
    ]


def _store_chat_bot_reply(
    body: str,
    medicines: list[Medicine],
    ai_matched_ids: set[int] | None = None,
    ai_intent: str | None = None,
    store: Store | None = None,
) -> str:
    if _is_medical_advice_request(body):
        return (
            "I’m the store’s automated assistant and can’t provide medical advice. "
            "Please contact a pharmacist or healthcare professional. For a serious "
            "reaction or overdose, seek emergency medical help now."
        )

    matches = _matching_chat_medicines(body, medicines)

    if not matches and ai_matched_ids:
        matches = [medicine for medicine in medicines if medicine.id in ai_matched_ids]

    if matches:
        medicine = max(matches, key=lambda item: len(item.name))
        availability = (
            "currently listed as available"
            if medicine.stock > 0
            else "currently listed as out of stock"
        )
        prescription = (
            " A prescription is required and a pharmacist must review the request."
            if medicine.prescription_required
            else ""
        )
        return (
            f"{medicine.name} is {availability}. Listed price: ₹{medicine.price}."
            f"{prescription} Availability and price must be confirmed by the store. "
            "I can’t advise on use or treatment."
        )

    if ai_intent == "store_location" and store:
        address = store.store_address or "Contact the store for its address."
        return f"{store.store_name} is located at {address}."
    if ai_intent == "store_contact" and store:
        contacts = [
            value
            for value in (store.contact_phone, store.contact_email)
            if value
        ]
        if contacts:
            return f"You can contact {store.store_name} at {' or '.join(contacts)}."
    if ai_intent == "order_process":
        return (
            "Choose this pharmacy, add a listed medicine to an order request, or "
            "send a sourcing request. The store must confirm stock, final price, "
            "prescription review, and delivery before fulfilling it."
        )

    return (
        "I’m the store’s automated assistant. I can check the public listing for "
        "medicine availability and price, but a store team member must confirm "
        "other requests. Please don’t share symptoms or ask for medical advice here."
    )


def _send_order_notification(email: str | None) -> str:
    if not email:
        return "not_configured"
    api_key = os.environ.get("SENDGRID_API_KEY")
    api_key_file = os.environ.get("SENDGRID_API_KEY_FILE")
    if not api_key and api_key_file:
        try:
            api_key = Path(api_key_file).read_text(encoding="utf-8").strip()
        except OSError:
            return "failed"
    from_email = os.environ.get("INVITE_FROM_EMAIL")
    if not api_key or not from_email:
        return "not_configured"
    payload = {
        "personalizations": [{"to": [{"email": email}]}],
        "from": {"email": from_email},
        "subject": "New medical store order request",
        "content": [
            {
                "type": "text/plain",
                "value": "A customer submitted an order request. Sign in to your store dashboard to review the request and customer details. Do not confirm delivery or payment until availability and any prescription have been reviewed by a pharmacist.",
            }
        ],
    }
    request = urllib.request.Request(
        "https://api.sendgrid.com/v3/mail/send",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return "sent" if response.status in (200, 202) else "failed"
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError):
        return "failed"


@app.post("/api/public/orders", status_code=status.HTTP_201_CREATED)
def create_public_order(
    body: PublicOrderInput,
    user: Annotated[AuthenticatedUser, Depends(require_customer)],
    db: Session = Depends(get_customer_db),
) -> dict[str, Any]:
    store = db.get(Store, body.store_id)
    if store is None or not store.public_storefront_enabled:
        raise HTTPException(status_code=404, detail="This store is not accepting online requests.")
    if (
        (store.region or "").casefold() != body.region.casefold()
        or (
            body.region_postal_code is not None
            and store.postal_code != body.region_postal_code
        )
    ):
        raise HTTPException(status_code=422, detail="The selected pharmacy is outside your chosen region.")
    item_ids = [line.medicine_id for line in body.items]
    if len(set(item_ids)) != len(item_ids):
        raise HTTPException(status_code=422, detail="Each medicine can only appear once in the request.")
    medicines = db.scalars(
        select(Medicine)
        .where(
            Medicine.owner_id == store.id,
            Medicine.public_listed.is_(True),
            Medicine.id.in_(item_ids),
        )
        .with_for_update()
    ).all()
    medicine_map = {medicine.id: medicine for medicine in medicines}
    if len(medicine_map) != len(item_ids):
        raise HTTPException(status_code=422, detail="One or more requested medicines are no longer listed.")
    order_items = []
    requires_review = False
    for line in body.items:
        medicine = medicine_map[line.medicine_id]
        if medicine.stock < line.quantity:
            raise HTTPException(
                status_code=409,
                detail=f"{medicine.name} does not have enough stock for this request.",
            )
        requires_review = requires_review or medicine.prescription_required
        order_items.append(
            {
                "medicine_id": medicine.id,
                "name": medicine.name,
                "quantity": line.quantity,
                "unit_price": str(medicine.price),
                "prescription_required": medicine.prescription_required,
            }
        )
    order = OnlineOrder(
        owner_id=store.id,
        customer_uid=user.actor_uid or user.uid,
        customer_email=user.email,
        store_name=store.store_name,
        region=store.region or body.region,
        customer_name=body.customer_name,
        customer_phone=body.customer_phone,
        delivery_address=body.delivery_address,
        region_postal_code=store.postal_code or body.region_postal_code or "",
        items=order_items,
        status="requested",
        requires_pharmacist_review=requires_review,
        customer_notice_version="2026-11-09-v1",
    )
    db.add(order)
    db.flush()
    db.execute(
        text("select set_config('app.user_id', :user_id, true)"),
        {"user_id": store.id},
    )
    _audit(db, store.id, user.actor_uid or user.uid, "online_order.requested", "online_orders", 1)
    db.commit()
    notification_status = _send_order_notification(store.notification_email or store.contact_email)
    return {
        "order": _jsonable_order(order),
        "notification_status": notification_status,
        "message": "Request submitted. The pharmacist must review availability and any prescription before confirming. No payment or delivery is scheduled yet.",
    }


@app.post("/api/public/sourcing-requests", status_code=status.HTTP_201_CREATED)
def create_sourcing_request(
    body: SourcingOrderInput,
    user: Annotated[AuthenticatedUser, Depends(require_customer)],
    db: Session = Depends(get_customer_db),
) -> dict[str, Any]:
    store = db.get(Store, body.store_id)
    if store is None or not store.public_storefront_enabled:
        raise HTTPException(status_code=404, detail="This store is not accepting online requests.")
    if (
        (store.region or "").casefold() != body.region.casefold()
        or (
            body.region_postal_code is not None
            and store.postal_code != body.region_postal_code
        )
    ):
        raise HTTPException(status_code=422, detail="The selected pharmacy is outside your chosen region.")
    order = OnlineOrder(
        owner_id=store.id,
        customer_uid=user.actor_uid or user.uid,
        customer_email=user.email,
        store_name=store.store_name,
        region=store.region or body.region,
        customer_name=body.customer_name,
        customer_phone=body.customer_phone,
        delivery_address=body.delivery_address,
        region_postal_code=store.postal_code or body.region_postal_code or "",
        items=[],
        sourcing_medicine_name=body.medicine_name,
        sourcing_quantity=body.quantity,
        screenshot_data=body.screenshot_data,
        status="requested",
        requires_pharmacist_review=True,
        customer_notice_version="2026-11-09-v1",
    )
    db.add(order)
    db.flush()
    db.execute(
        text("select set_config('app.user_id', :user_id, true)"),
        {"user_id": store.id},
    )
    _audit(db, store.id, user.actor_uid or user.uid, "online_order.sourcing_requested", "online_orders", 1)
    db.commit()
    notification_status = _send_order_notification(store.notification_email or store.contact_email)
    return {
        "order": _jsonable_order(order),
        "notification_status": notification_status,
        "message": "Sourcing request sent to the pharmacy. A pharmacist must confirm availability, suitability, delivery, and final price before issuing a bill.",
    }


@app.get("/api/customer/orders")
def list_customer_orders(
    user: Annotated[AuthenticatedUser, Depends(require_customer)],
    db: Session = Depends(get_customer_db),
) -> list[dict[str, Any]]:
    orders = db.scalars(
        select(OnlineOrder)
        .where(OnlineOrder.customer_uid == (user.actor_uid or user.uid))
        .order_by(OnlineOrder.created_at.desc())
        .limit(100)
    ).all()
    return [_jsonable_order(order) for order in orders]


@app.get("/api/orders")
def list_store_orders(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> list[dict[str, Any]]:
    orders = db.scalars(
        select(OnlineOrder)
        .where(OnlineOrder.owner_id == user.uid)
        .order_by(OnlineOrder.created_at.desc())
        .limit(250)
    ).all()
    return [_jsonable_order(order) for order in orders]


@app.get("/api/orders/{order_id}/screenshot")
def get_store_order_screenshot(
    order_id: int,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, str]:
    order = db.scalar(
        select(OnlineOrder).where(
            OnlineOrder.owner_id == user.uid,
            OnlineOrder.id == order_id,
        )
    )
    if order is None or not order.screenshot_data:
        raise HTTPException(status_code=404, detail="Order screenshot not found.")
    return {"screenshot_data": order.screenshot_data}


@app.patch("/api/orders/{order_id}")
def update_store_order(
    order_id: int,
    body: OrderStatusInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    order = db.scalar(
        select(OnlineOrder)
        .where(OnlineOrder.owner_id == user.uid, OnlineOrder.id == order_id)
        .with_for_update()
    )
    if order is None:
        raise HTTPException(status_code=404, detail="Order request not found.")
    _validate_order_transition(order, body.status, body.pharmacist_review_completed)
    store = db.get(Store, user.uid)
    if store is None:
        raise HTTPException(status_code=404, detail="Store profile not found.")
    if body.status == "confirmed":
        order.bill = _build_order_bill(order, store, body)
        if body.pharmacist_review_completed:
            order.requires_pharmacist_review = False
    order.status = body.status
    order.updated_at = datetime.now(timezone.utc)
    _audit(db, user.uid, user.actor_uid or user.uid, f"online_order.{body.status}", "online_orders", 1)
    db.commit()
    return _jsonable_order(order)


@app.get("/api/customer/chat")
def list_customer_chat(
    store_id: str,
    user: Annotated[AuthenticatedUser, Depends(require_customer)],
    db: Session = Depends(get_customer_db),
) -> list[dict[str, Any]]:
    messages = db.scalars(
        select(StoreChatMessage)
        .where(
            StoreChatMessage.owner_id == store_id,
            StoreChatMessage.customer_uid == (user.actor_uid or user.uid),
        )
        .order_by(StoreChatMessage.created_at)
        .limit(500)
    ).all()
    return [
        {"id": item.id, "thread_id": item.thread_id, "sender": item.sender, "body": item.body, "created_at": item.created_at.isoformat()}
        for item in messages
    ]


@app.post("/api/customer/chat", status_code=status.HTTP_201_CREATED)
def send_customer_chat(
    body: CustomerChatInput,
    user: Annotated[AuthenticatedUser, Depends(require_customer)],
    db: Session = Depends(get_customer_db),
) -> dict[str, Any]:
    store = db.get(Store, body.store_id)
    if store is None or not store.public_storefront_enabled:
        raise HTTPException(status_code=404, detail="This store is not accepting messages.")
    customer_uid = user.actor_uid or user.uid
    thread_id = body.thread_id or str(uuid4())
    previous = db.scalar(
        select(StoreChatMessage)
        .where(
            StoreChatMessage.owner_id == store.id,
            StoreChatMessage.customer_uid == customer_uid,
            StoreChatMessage.thread_id == thread_id,
        )
        .limit(1)
    )
    if body.thread_id and previous is None:
        raise HTTPException(status_code=404, detail="Chat thread not found.")
    medicines = db.scalars(
        select(Medicine)
        .where(Medicine.owner_id == store.id, Medicine.public_listed.is_(True))
        .order_by(Medicine.name)
    ).all()
    ai_matched_ids: set[int] = set()
    ai_intent: str | None = None
    direct_matches = _matching_chat_medicines(body.body, medicines)
    if (
        body.ai_assist
        and not direct_matches
        and not _is_medical_advice_request(body.body)
    ):
        if len(medicines) > 250:
            raise HTTPException(
                status_code=422,
                detail="AI chat matching is limited to 250 public listings. Continue without AI or ask the store team.",
            )
        try:
            ai_matched_ids, ai_intent = match_catalog_request(
                body.body,
                [
                    {
                        "id": medicine.id,
                        "name": medicine.name,
                        "generic": medicine.generic,
                        "brand": medicine.brand,
                    }
                    for medicine in medicines[:250]
                ],
            )
        except VertexAIError as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
    message = StoreChatMessage(
        owner_id=store.id,
        customer_uid=customer_uid,
        customer_email=user.email,
        thread_id=thread_id,
        sender="customer",
        body=body.body,
    )
    bot_message = StoreChatMessage(
        owner_id=store.id,
        customer_uid=customer_uid,
        customer_email=user.email,
        thread_id=thread_id,
        sender="bot",
        body=_store_chat_bot_reply(
            body.body,
            medicines,
            ai_matched_ids,
            ai_intent,
            store,
        ),
    )
    db.add_all([message, bot_message])
    db.commit()
    return {
        "id": message.id,
        "thread_id": message.thread_id,
        "sender": message.sender,
        "body": message.body,
        "created_at": message.created_at.isoformat(),
        "bot_message": {
            "id": bot_message.id,
            "thread_id": bot_message.thread_id,
            "sender": bot_message.sender,
            "body": bot_message.body,
            "created_at": bot_message.created_at.isoformat(),
        },
    }


@app.get("/api/storefront/chat")
def list_store_chat(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> list[dict[str, Any]]:
    messages = db.scalars(
        select(StoreChatMessage)
        .where(StoreChatMessage.owner_id == user.uid)
        .order_by(StoreChatMessage.created_at.desc())
        .limit(500)
    ).all()
    threads: dict[str, dict[str, Any]] = {}
    for item in messages:
        thread = threads.setdefault(
            item.thread_id,
            {
                "thread_id": item.thread_id,
                "customer_uid": item.customer_uid,
                "customer_email": item.customer_email,
                "messages": [],
            },
        )
        thread["messages"].append(
            {
                "id": item.id,
                "sender": item.sender,
                "body": item.body,
                "created_at": item.created_at.isoformat(),
            }
        )
    return list(threads.values())


@app.post("/api/storefront/chat/{thread_id}", status_code=status.HTTP_201_CREATED)
def reply_store_chat(
    thread_id: str,
    body: OwnerChatReplyInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    previous = db.scalar(
        select(StoreChatMessage)
        .where(StoreChatMessage.owner_id == user.uid, StoreChatMessage.thread_id == thread_id)
        .limit(1)
    )
    if previous is None:
        raise HTTPException(status_code=404, detail="Chat thread not found.")
    message = StoreChatMessage(
        owner_id=user.uid,
        customer_uid=previous.customer_uid,
        customer_email=previous.customer_email,
        thread_id=thread_id,
        sender="owner",
        body=body.body,
    )
    db.add(message)
    db.commit()
    return {
        "id": message.id,
        "thread_id": message.thread_id,
        "sender": message.sender,
        "body": message.body,
        "created_at": message.created_at.isoformat(),
    }


@app.get("/api/team/invitations")
def list_staff_invitations(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> list[dict[str, Any]]:
    invitations = db.scalars(
        select(StaffInvitation)
        .where(StaffInvitation.owner_id == user.uid)
        .order_by(StaffInvitation.created_at.desc())
        .limit(100)
    ).all()
    now = datetime.now(timezone.utc)
    return [
        {
            "id": invitation.id,
            "email": invitation.email,
            "status": (
                "revoked" if invitation.revoked_at
                else "accepted" if invitation.accepted_at
                else "expired" if invitation.expires_at <= now
                else "pending"
            ),
            "created_at": invitation.created_at.isoformat(),
            "expires_at": invitation.expires_at.isoformat(),
            "accepted_by": invitation.accepted_by,
            "permissions": invitation.permissions,
        }
        for invitation in invitations
    ]


@app.post("/api/team/invitations", status_code=status.HTTP_201_CREATED)
def invite_staff(
    body: StaffInvitationInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    _ensure_store(db, user)
    now = datetime.now(timezone.utc)
    active_staff = db.scalar(
        select(StaffInvitation.id)
        .where(
            StaffInvitation.owner_id == user.uid,
            StaffInvitation.email == body.email,
            StaffInvitation.accepted_at.is_not(None),
            StaffInvitation.revoked_at.is_(None),
        )
        .limit(1)
    )
    if active_staff is not None:
        raise HTTPException(status_code=409, detail="This email already has active staff access.")
    previous = db.scalars(
        select(StaffInvitation)
        .where(
            StaffInvitation.owner_id == user.uid,
            StaffInvitation.email == body.email,
            StaffInvitation.accepted_at.is_(None),
            StaffInvitation.revoked_at.is_(None),
            StaffInvitation.expires_at > now,
        )
        .with_for_update()
    ).all()
    for invitation in previous:
        invitation.expires_at = now

    token = secrets.token_urlsafe(32)
    invitation = StaffInvitation(
        owner_id=user.uid,
        email=body.email,
        token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
        created_by=user.actor_uid or user.uid,
        expires_at=now + timedelta(hours=24),
        permissions=body.permissions,
    )
    db.add(invitation)
    db.flush()
    _send_staff_invitation(body.email, token)
    db.commit()
    return {
        "id": invitation.id,
        "email": invitation.email,
        "status": "pending",
        "expires_at": invitation.expires_at.isoformat(),
        "permissions": invitation.permissions,
    }


@app.put("/api/team/invitations/{invitation_id}/permissions")
def update_staff_permissions(
    invitation_id: int,
    body: StaffPermissionsInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    invitation = db.scalar(
        select(StaffInvitation)
        .where(
            StaffInvitation.owner_id == user.uid,
            StaffInvitation.id == invitation_id,
            StaffInvitation.revoked_at.is_(None),
        )
        .with_for_update()
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Active invitation or staff access not found.")
    if invitation.accepted_at is None and invitation.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="This invitation has expired.")
    active_invitations = [invitation]
    if invitation.accepted_by and invitation.accepted_at is not None:
        active_invitations = db.scalars(
            select(StaffInvitation)
            .where(
                StaffInvitation.owner_id == user.uid,
                StaffInvitation.accepted_by == invitation.accepted_by,
                StaffInvitation.accepted_at.is_not(None),
                StaffInvitation.revoked_at.is_(None),
            )
            .order_by(StaffInvitation.id)
            .with_for_update()
        ).all()
    for active_invitation in active_invitations:
        active_invitation.permissions = list(body.permissions)
    _audit(
        db,
        user.uid,
        user.actor_uid or user.uid,
        "staff.permissions.updated",
        "staff_invitations",
        len(active_invitations),
    )
    db.commit()
    return {"id": invitation.id, "permissions": invitation.permissions}


@app.delete("/api/team/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_staff_invitation(
    invitation_id: int,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> Response:
    invitation = db.scalar(
        select(StaffInvitation)
        .where(
            StaffInvitation.owner_id == user.uid,
            StaffInvitation.id == invitation_id,
            StaffInvitation.accepted_at.is_(None),
        )
        .with_for_update()
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Pending staff invitation not found.")
    invitation.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/team/invitations/accept")
def accept_staff_invitation(
    body: StaffInvitationAcceptance,
    user: Annotated[AuthenticatedUser, Depends(get_verified_user)],
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if user.role != "owner":
        raise HTTPException(status_code=403, detail="This account is already assigned to a store.")

    actor_uid = user.actor_uid or user.uid
    db.execute(
        text(
            "select set_config('app.user_id', :user_id, true), "
            "set_config('app.actor_id', :actor_id, true)"
        ),
        {"user_id": actor_uid, "actor_id": actor_uid},
    )
    if db.get(Store, actor_uid) is not None:
        raise HTTPException(
            status_code=409,
            detail="This account already owns a store. Accept the staff invitation with a separate account.",
        )

    token_hash = hashlib.sha256(body.token.encode("utf-8")).hexdigest()
    db.execute(
        text("select set_config('app.invitation_hash', :token_hash, true)"),
        {"token_hash": token_hash},
    )
    invitation = db.scalar(
        select(StaffInvitation).where(StaffInvitation.token_hash == token_hash).with_for_update()
    )
    now = datetime.now(timezone.utc)
    if (
        invitation is None
        or invitation.accepted_at is not None
        or invitation.revoked_at is not None
        or invitation.expires_at <= now
    ):
        raise HTTPException(status_code=400, detail="This staff invitation is invalid or has expired.")
    if invitation.email != user.email.casefold():
        raise HTTPException(status_code=403, detail="Sign in with the email address that received this invitation.")

    firebase_user = firebase_admin_auth.get_user(actor_uid, app=get_identity_platform_app())
    custom_claims = dict(firebase_user.custom_claims or {})
    existing_role = custom_claims.get("store_role")
    if existing_role and not (
        existing_role == "staff"
        and custom_claims.get("store_owner_id") == invitation.owner_id
    ):
        raise HTTPException(status_code=409, detail="This account already has a store access assignment.")
    custom_claims["store_role"] = "staff"
    custom_claims["store_owner_id"] = invitation.owner_id
    firebase_admin_auth.set_custom_user_claims(
        actor_uid,
        custom_claims,
        app=get_identity_platform_app(),
    )
    invitation.accepted_by = actor_uid
    invitation.accepted_at = now
    db.commit()
    return {"status": "accepted", "message": "Sign out and sign in again to activate staff access."}


@app.delete("/api/team/staff/{staff_uid}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_staff_access(
    staff_uid: str,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> Response:
    if staff_uid == user.uid:
        raise HTTPException(status_code=422, detail="The owner account cannot be removed as staff.")
    invitation = db.scalar(
        select(StaffInvitation)
        .where(
            StaffInvitation.owner_id == user.uid,
            StaffInvitation.accepted_by == staff_uid,
            StaffInvitation.revoked_at.is_(None),
        )
        .order_by(StaffInvitation.accepted_at.desc())
        .with_for_update()
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Active staff access not found.")
    firebase_user = firebase_admin_auth.get_user(staff_uid, app=get_identity_platform_app())
    custom_claims = dict(firebase_user.custom_claims or {})
    if (
        custom_claims.get("store_role") != "staff"
        or custom_claims.get("store_owner_id") != user.uid
    ):
        raise HTTPException(status_code=409, detail="Staff assignment no longer matches this store.")
    custom_claims["store_role"] = "disabled"
    custom_claims.pop("store_owner_id", None)
    firebase_admin_auth.set_custom_user_claims(
        staff_uid,
        custom_claims,
        app=get_identity_platform_app(),
    )
    firebase_admin_auth.revoke_refresh_tokens(staff_uid, app=get_identity_platform_app())
    invitation.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/workspace")
def get_workspace(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    staff_permissions = _staff_permissions_for_user(db, user) if user.role == "staff" else ()
    if user.role == "staff" and not staff_permissions:
        raise HTTPException(status_code=403, detail="The store owner has not granted any workspace access.")
    store = _ensure_store(db, user)
    settings = db.get(PrivacySettings, user.uid) if user.role == "owner" else None
    medicines = db.scalars(
        select(Medicine).where(Medicine.owner_id == user.uid).order_by(Medicine.id)
    ).all()
    sales = (
        db.scalars(
            select(Sale).where(Sale.owner_id == user.uid).order_by(Sale.created_at.desc())
        ).all()
        if user.role == "owner"
        else []
    )
    purchases = (
        db.scalars(
            select(Purchase).where(Purchase.owner_id == user.uid).order_by(Purchase.created_at.desc())
        ).all()
        if user.role == "owner"
        else []
    )
    collections = (
        db.scalars(
            select(WorkspaceCollection).where(WorkspaceCollection.owner_id == user.uid)
        ).all()
        if user.role == "owner"
        else []
    )
    sale_rows = [
        _jsonable_transaction(row, "sale", include_customer=user.role == "owner")
        for row in sales
    ]
    workspace_data = {
        "medicines": [
            _jsonable_medicine(row, include_sales=user.role == "owner")
            for row in medicines
        ],
        "sales": sale_rows,
        "purchases": [_jsonable_transaction(row, "purchase") for row in purchases],
    }
    if user.role == "owner":
        workspace_data.update({row.collection: row.payload for row in collections})
    else:
        workspace_data = _staff_workspace_data(workspace_data, staff_permissions)
    _audit(
        db,
        user.uid,
        user.actor_uid or user.uid,
        "workspace.read",
        record_count=(
            len(medicines)
            + len(sales)
            + len(purchases)
            + sum(len(row.payload) for row in collections)
        ),
    )
    db.commit()
    return {
        "store": {"store_name": store.store_name},
        "staff_permissions": list(staff_permissions) if user.role == "staff" else None,
        "privacy": {
            "customer_retention_months": settings.customer_retention_months,
            "transaction_retention_months": settings.transaction_retention_months,
            "privacy_contact_email": settings.privacy_contact_email,
        } if settings is not None else None,
        "data": workspace_data,
    }


@app.put("/api/workspace/{collection}")
def save_workspace_collection(
    collection: CollectionName,
    body: WorkspaceCollectionInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, str]:
    _ensure_store(db, user)
    _reject_sensitive_workspace_fields(body.payload)
    if len(str(body.model_dump_json())) > 1_000_000:
        raise HTTPException(status_code=413, detail="Collection payload is too large.")
    row = db.get(WorkspaceCollection, (user.uid, collection))
    if row is None:
        row = WorkspaceCollection(owner_id=user.uid, collection=collection, payload=body.payload)
        db.add(row)
    else:
        row.payload = body.payload
    _audit(db, user.uid, user.actor_uid or user.uid, "workspace.collection.updated", collection, len(body.payload))
    db.commit()
    return {"status": "saved"}


@app.post("/api/medicines", status_code=status.HTTP_201_CREATED)
def create_medicine(
    body: MedicineInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    _ensure_store(db, user)
    if user.role == "staff" and (body.public_listed or body.prescription_required):
        raise HTTPException(status_code=403, detail="Only the store owner can publish medicines or set prescription requirements.")
    values = body.model_dump(exclude={"label_information"})
    values["label_information"] = (
        _build_label_information(body.label_information)
        if body.label_information
        else None
    )
    medicine = Medicine(owner_id=user.uid, **values)
    db.add(medicine)
    db.flush()
    _audit(db, user.uid, user.actor_uid or user.uid, "medicine.created", "medicines", 1)
    db.commit()
    return _jsonable_medicine(medicine)


@app.put("/api/medicines/{medicine_id}")
def update_medicine(
    medicine_id: int,
    body: MedicineInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    medicine = db.scalar(
        select(Medicine)
        .where(Medicine.owner_id == user.uid, Medicine.id == medicine_id)
        .with_for_update()
    )
    if medicine is None:
        raise HTTPException(status_code=404, detail="Medicine not found.")
    for key, value in body.model_dump(exclude={"label_information"}).items():
        setattr(medicine, key, value)
    if "label_information" in body.model_fields_set:
        medicine.label_information = (
            _build_label_information(body.label_information)
            if body.label_information
            else None
        )
    _audit(db, user.uid, user.actor_uid or user.uid, "medicine.updated", "medicines", 1)
    db.commit()
    return _jsonable_medicine(medicine)


@app.delete("/api/medicines/{medicine_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_medicine(
    medicine_id: int,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> Response:
    medicine = db.scalar(
        select(Medicine)
        .where(Medicine.owner_id == user.uid, Medicine.id == medicine_id)
        .with_for_update()
    )
    if medicine is None:
        raise HTTPException(status_code=404, detail="Medicine not found.")
    db.delete(medicine)
    _audit(db, user.uid, user.actor_uid or user.uid, "medicine.deleted", "medicines", 1)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/transactions", status_code=status.HTTP_201_CREATED)
def record_transaction(
    body: TransactionInput,
    user: Annotated[AuthenticatedUser, Depends(require_staff_permission("sales"))],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    if user.role == "staff":
        if "sales" not in (user.staff_permissions or ()):
            raise HTTPException(status_code=403, detail="The store owner has not granted sales access.")
        if body.type != "sale":
            raise HTTPException(status_code=403, detail="Sales staff cannot record purchases.")
        if body.customer or body.phone or body.customerConsent:
            raise HTTPException(status_code=403, detail="Sales staff cannot access or record customer details.")
    _ensure_store(db, user)
    medicine = db.scalar(
        select(Medicine)
        .where(Medicine.owner_id == user.uid, Medicine.id == body.medicineId)
        .with_for_update()
    )
    if medicine is None:
        raise HTTPException(status_code=404, detail="Medicine not found.")
    if body.type == "sale" and medicine.prescription_required:
        if user.role != "owner":
            raise HTTPException(
                status_code=403,
                detail="Only the store owner can record a prescription-required sale after pharmacist review.",
            )
        if not body.pharmacistReviewCompleted:
            raise HTTPException(
                status_code=422,
                detail="A responsible pharmacist must review prescription requirements and eligibility for sale.",
            )
    settings = db.get(PrivacySettings, user.uid) if user.role == "owner" else None
    customer_name = (body.customer or "").strip() or None
    customer_phone = (body.phone or "").strip() or None
    if body.type == "sale" and (customer_name or customer_phone):
        if not body.customerConsent:
            raise HTTPException(status_code=422, detail="Explicit customer consent is required.")
        if settings is None or not settings.privacy_contact_email:
            raise HTTPException(status_code=422, detail="Configure a privacy contact before saving customer details.")
    if body.type == "sale" and medicine.stock < body.quantity:
        raise HTTPException(status_code=422, detail="Insufficient stock.")

    total = (body.unitPrice * body.quantity).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    now = datetime.now(timezone.utc)
    reference = f"#{'VM' if body.type == 'sale' else 'PO'}-{now.strftime('%y%m%d%H%M%S%f')}"
    if body.type == "sale":
        customer_id = None
        if customer_name or customer_phone:
            phone_digits = re.sub(r"\D", "", customer_phone or "")
            customer_lookup = (
                Customer.phone_digits == phone_digits
                if phone_digits
                else Customer.name_normalized == (customer_name or "").casefold()
            )
            customer = db.scalar(
                select(Customer).where(Customer.owner_id == user.uid, customer_lookup)
            )
            if customer is None:
                customer = Customer(
                    owner_id=user.uid,
                    name=customer_name,
                    phone=customer_phone,
                    consent_at=now,
                    consent_notice_version="2026-12-05-v2",
                )
                db.add(customer)
                db.flush()
            else:
                customer.name = customer_name
                customer.phone = customer_phone
                customer.consent_at = now
                customer.consent_notice_version = "2026-12-05-v2"
            customer_id = customer.id
        medicine.stock -= body.quantity
        medicine.sales += body.quantity
        transaction = Sale(
            owner_id=user.uid,
            reference=reference,
            medicine_id=medicine.id,
            medicine_name=medicine.name,
            company=medicine.company,
            quantity=body.quantity,
            unit_price=body.unitPrice,
            amount=total,
            customer_id=customer_id,
        )
        db.add(transaction)
        kind = "sale"
    else:
        medicine.stock += body.quantity
        transaction = Purchase(
            owner_id=user.uid,
            reference=reference,
            medicine_id=medicine.id,
            medicine_name=medicine.name,
            company=medicine.company,
            quantity=body.quantity,
            unit_price=body.unitPrice,
            amount=total,
        )
        db.add(transaction)
        kind = "purchase"
    db.flush()
    _audit(db, user.uid, user.actor_uid or user.uid, f"transaction.{kind}.created", kind + "s", 1)
    db.commit()
    return {
        "transaction": _jsonable_transaction(transaction, kind),
        "medicine": _jsonable_medicine(medicine, include_sales=user.role == "owner"),
    }


@app.get("/api/privacy")
def get_privacy(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    _ensure_store(db, user)
    settings = db.get(PrivacySettings, user.uid)
    audit = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.owner_id == user.uid)
        .order_by(AuditEvent.created_at.desc())
        .limit(100)
    ).all()
    requests = db.scalars(
        select(PrivacyRequestLog)
        .where(PrivacyRequestLog.owner_id == user.uid)
        .order_by(PrivacyRequestLog.completed_at.desc())
        .limit(50)
    ).all()
    return {
        "settings": {
            "customer_retention_months": settings.customer_retention_months,
            "transaction_retention_months": settings.transaction_retention_months,
            "privacy_contact_email": settings.privacy_contact_email,
        },
        "audit": [
            {
                "id": item.id,
                "event_type": item.event_type,
                "collection": item.collection,
                "record_count": item.record_count,
                "created_at": item.created_at.isoformat(),
            }
            for item in audit
        ],
        "requests": [
            {
                "id": item.id,
                "request_type": item.request_type,
                "verification_method": item.verification_method,
                "records_anonymized": item.records_anonymized,
                "completed_at": item.completed_at.isoformat(),
            }
            for item in requests
        ],
    }


@app.put("/api/privacy")
def save_privacy(
    body: PrivacySettingsInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, str]:
    _ensure_store(db, user)
    settings = db.get(PrivacySettings, user.uid)
    settings.customer_retention_months = body.customer_retention_months
    settings.transaction_retention_months = body.transaction_retention_months
    settings.privacy_contact_email = body.privacy_contact_email
    _audit(db, user.uid, user.actor_uid or user.uid, "privacy.settings.updated")
    db.commit()
    return {"status": "saved"}


@app.post("/api/privacy/customer-export")
def export_customer(
    body: CustomerRequestInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> list[dict[str, Any]]:
    if not body.identity_verified:
        raise HTTPException(status_code=422, detail="Verify the customer's identity before exporting.")
    phone = "".join(char for char in (body.phone or "") if char.isdigit())
    name = (body.name or "").strip().casefold()
    if not phone and not name:
        raise HTTPException(status_code=422, detail="Enter the customer name or phone.")
    query = select(Sale).where(Sale.owner_id == user.uid)
    if phone:
        query = query.join(Customer).where(Customer.phone_digits == phone)
    else:
        query = query.join(Customer).where(Customer.name_normalized == name)
    rows = db.scalars(query.order_by(Sale.created_at.desc())).all()
    db.add(
        PrivacyRequestLog(
            owner_id=user.uid,
            request_type="customer_export",
            verification_method=body.verification_method,
            records_anonymized=0,
        )
    )
    _audit(db, user.uid, user.actor_uid or user.uid, "privacy.customer_export.created", "sales", len(rows))
    db.commit()
    return [_jsonable_transaction(row, "sale") for row in rows]


@app.post("/api/privacy/customer-erasure")
def erase_customer(
    body: CustomerRequestInput,
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, int]:
    if not body.identity_verified:
        raise HTTPException(status_code=422, detail="Verify the customer's identity before erasing.")
    phone = "".join(char for char in (body.phone or "") if char.isdigit())
    name = (body.name or "").strip().casefold()
    if not phone and not name:
        raise HTTPException(status_code=422, detail="Enter the customer name or phone.")
    query = select(Customer).where(Customer.owner_id == user.uid)
    query = query.where(Customer.phone_digits == phone) if phone else query.where(Customer.name_normalized == name)
    customers = db.scalars(query.with_for_update()).all()
    count = 0
    for customer in customers:
        customer.name = None
        customer.phone = None
        customer.erased_at = datetime.now(timezone.utc)
        for sale in customer.sales:
            sale.customer_data_anonymized_at = customer.erased_at
            count += 1
    db.add(
        PrivacyRequestLog(
            owner_id=user.uid,
            request_type="customer_erasure",
            verification_method=body.verification_method,
            records_anonymized=count,
        )
    )
    db.add(
        AuditEvent(
            owner_id=user.uid,
            actor_id=user.actor_uid or user.uid,
            event_type="privacy.customer_erasure.completed",
            collection="sales",
            record_count=count,
            verification_method=body.verification_method,
        )
    )
    db.commit()
    return {"records_anonymized": count}


@app.get("/api/privacy/export")
def export_store(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, Any]:
    store = _ensure_store(db, user)
    settings = db.get(PrivacySettings, user.uid)
    medicines = db.scalars(select(Medicine).where(Medicine.owner_id == user.uid)).all()
    customers = db.scalars(
        select(Customer).where(Customer.owner_id == user.uid).order_by(Customer.id)
    ).all()
    sales = db.scalars(
        select(Sale).where(Sale.owner_id == user.uid).order_by(Sale.created_at.desc())
    ).all()
    purchases = db.scalars(
        select(Purchase).where(Purchase.owner_id == user.uid).order_by(Purchase.created_at.desc())
    ).all()
    collections = db.scalars(
        select(WorkspaceCollection).where(WorkspaceCollection.owner_id == user.uid)
    ).all()
    audit = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.owner_id == user.uid)
        .order_by(AuditEvent.created_at.desc())
    ).all()
    requests = db.scalars(
        select(PrivacyRequestLog)
        .where(PrivacyRequestLog.owner_id == user.uid)
        .order_by(PrivacyRequestLog.completed_at.desc())
    ).all()
    _audit(
        db,
        user.uid,
        user.actor_uid or user.uid,
        "privacy.store_export.created",
        "workspace",
        len(medicines)
        + len(customers)
        + len(sales)
        + len(purchases)
        + sum(len(row.payload) for row in collections),
    )
    db.commit()
    return {
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "store": {"store_name": store.store_name, "account_email": user.email},
        "privacy": {
            "settings": {
                "customer_retention_months": settings.customer_retention_months,
                "transaction_retention_months": settings.transaction_retention_months,
                "privacy_contact_email": settings.privacy_contact_email,
            },
            "audit_history": [
                {
                    "event_type": item.event_type,
                    "collection": item.collection,
                    "record_count": item.record_count,
                    "created_at": item.created_at.isoformat(),
                }
                for item in audit
            ],
            "requests": [
                {
                    "request_type": item.request_type,
                    "verification_method": item.verification_method,
                    "records_anonymized": item.records_anonymized,
                    "completed_at": item.completed_at.isoformat(),
                }
                for item in requests
            ],
        },
        "data": {
            "medicines": [_jsonable_medicine(row) for row in medicines],
            "customers": [
                {
                    "id": item.id,
                    "name": item.name,
                    "phone": item.phone,
                    "consent_at": item.consent_at.isoformat(),
                    "consent_notice_version": item.consent_notice_version,
                    "erased_at": item.erased_at.isoformat() if item.erased_at else None,
                }
                for item in customers
            ],
            "sales": [_jsonable_transaction(row, "sale") for row in sales],
            "purchases": [_jsonable_transaction(row, "purchase") for row in purchases],
            **{row.collection: row.payload for row in collections},
        },
    }


@app.get("/api/insights")
def get_insights(
    user: Annotated[AuthenticatedUser, Depends(require_owner)],
    db: Session = Depends(get_tenant_db),
) -> dict[str, list[dict[str, str]]]:
    medicines = db.scalars(select(Medicine).where(Medicine.owner_id == user.uid)).all()
    return {
        "insights": build_insights(
            [
                {"name": row.name, "stock": row.stock, "units_sold": row.sales}
                for row in medicines
            ]
        )
    }
