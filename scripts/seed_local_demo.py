"""Seed synthetic records into the disposable local medicine_demo database."""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select, text

from app.database import SessionLocal
from app.models import (
    AuditEvent,
    Customer,
    Medicine,
    OnlineOrder,
    PrivacySettings,
    Purchase,
    Sale,
    StaffInvitation,
    Store,
    StoreChatMessage,
    WorkspaceCollection,
)


OWNER_ID = "local-dev-store-owner"
CUSTOMER_ID = "local-dev-customer"
CUSTOMER_EMAIL = "dev-customer@local.test"
DEMO_NOTICE_VERSION = "2026-12-05-v2"
PUBLIC_ORDER_NOTICE_VERSION = "2026-11-09-v1"


def _validate_local_target() -> None:
    if os.environ.get("APP_ENV", "").strip().casefold() != "development":
        raise SystemExit("Demo seeding requires APP_ENV=development.")
    if os.environ.get("DEV_AUTH_BYPASS", "").strip().casefold() != "true":
        raise SystemExit("Demo seeding requires DEV_AUTH_BYPASS=true.")

    database_url = os.environ.get("DATABASE_URL")
    if database_url:
        parsed = urlsplit(database_url)
        hostname = parsed.hostname
        username = unquote(parsed.username or "")
        database = unquote(parsed.path.lstrip("/"))
    else:
        hostname = os.environ.get("DATABASE_HOST", "")
        database = os.environ.get("DATABASE_NAME", "")
        user_file = os.environ.get("DB_USER_FILE", "")
        try:
            username = Path(user_file).read_text(encoding="utf-8").strip()
        except OSError as error:
            raise SystemExit("Configure the local database runtime user before seeding.") from error

    if (
        hostname not in {"127.0.0.1", "localhost", "::1"}
        or database != "medicine_demo"
        or username != "app_runtime"
    ):
        raise SystemExit(
            "Demo seeding is restricted to the loopback medicine_demo database "
            "using the non-owner app_runtime role."
        )


def _set_tenant_context(session, user_id: str) -> None:
    session.execute(
        text(
            "select set_config('app.user_id', :user_id, true), "
            "set_config('app.actor_id', :user_id, true)"
        ),
        {"user_id": user_id},
    )


def _ensure_empty_store(session) -> bool:
    if session.scalar(
        select(Medicine.id)
        .where(Medicine.owner_id == OWNER_ID, Medicine.name.like("DEMO - %"))
        .limit(1)
    ):
        return False

    for model in (
        Medicine,
        Customer,
        Sale,
        Purchase,
        OnlineOrder,
        StoreChatMessage,
        StaffInvitation,
    ):
        if session.scalar(
            select(model.id).where(model.owner_id == OWNER_ID).limit(1)
        ) is not None:
            raise RuntimeError(
                f"The local store already has {model.__tablename__} records. "
                "Use an empty disposable demo store; no existing data was changed."
            )

    for row in session.scalars(
        select(WorkspaceCollection).where(WorkspaceCollection.owner_id == OWNER_ID)
    ):
        if row.payload:
            raise RuntimeError(
                "The local store already has workspace collection data. "
                "Use an empty disposable demo store; no existing data was changed."
            )
    return True


def _save_collection(session, name: str, payload: list[dict[str, object]]) -> None:
    row = session.get(WorkspaceCollection, (OWNER_ID, name))
    if row is None:
        session.add(
            WorkspaceCollection(owner_id=OWNER_ID, collection=name, payload=payload)
        )
    else:
        row.payload = payload


def seed() -> bool:
    _validate_local_target()
    now = datetime.now(timezone.utc)
    thread_id = str(uuid5(NAMESPACE_URL, f"local-demo:{OWNER_ID}:customer-chat"))
    medicine_rows: dict[str, Medicine] = {}

    with SessionLocal() as session:
        with session.begin():
            _set_tenant_context(session, OWNER_ID)
            if not _ensure_empty_store(session):
                return False

            store = session.get(Store, OWNER_ID)
            if store is None:
                store = Store(id=OWNER_ID)
                session.add(store)
            store.store_name = "DEMO ONLY - Local test pharmacy"
            store.store_address = "DEMO ONLY - Not a real or deliverable address"
            store.region = "Hyderabad"
            store.postal_code = "599999"
            store.latitude = 17.385
            store.longitude = 78.4867
            store.contact_phone = "0000000000"
            store.contact_email = "demo-owner@example.test"
            store.notification_email = None
            store.public_storefront_enabled = True

            if session.get(PrivacySettings, OWNER_ID) is None:
                session.add(PrivacySettings(owner_id=OWNER_ID))

            definitions = [
                {
                    "key": "paracetamol",
                    "name": "DEMO - Paracetamol 500 mg",
                    "generic": "Paracetamol 500 mg",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Alpha",
                    "category": "Pain relief",
                    "stock": 86,
                    "price": Decimal("2.50"),
                    "sales": 14,
                    "expiry": "2027-12-31",
                    "tone": "mint",
                    "listed": True,
                    "prescription": False,
                },
                {
                    "key": "ors",
                    "name": "DEMO - Oral Rehydration Sachet",
                    "generic": "Oral Rehydration Salts",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Beta",
                    "category": "Other",
                    "stock": 26,
                    "price": Decimal("25.00"),
                    "sales": 4,
                    "expiry": "2028-03-31",
                    "tone": "blue",
                    "listed": True,
                    "prescription": False,
                },
                {
                    "key": "cetirizine",
                    "name": "DEMO - Cetirizine 10 mg",
                    "generic": "Cetirizine 10 mg",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Gamma",
                    "category": "Allergy",
                    "stock": 17,
                    "price": Decimal("4.00"),
                    "sales": 3,
                    "expiry": "2027-09-30",
                    "tone": "lavender",
                    "listed": True,
                    "prescription": False,
                },
                {
                    "key": "metformin",
                    "name": "DEMO - Metformin 500 mg",
                    "generic": "Metformin 500 mg",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Alpha",
                    "category": "Diabetes",
                    "stock": 0,
                    "price": Decimal("8.00"),
                    "sales": 0,
                    "expiry": "2027-06-30",
                    "tone": "peach",
                    "listed": False,
                    "prescription": True,
                },
                {
                    "key": "amoxicillin",
                    "name": "DEMO - Amoxicillin 500 mg",
                    "generic": "Amoxicillin 500 mg",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Beta",
                    "category": "Antibiotic",
                    "stock": 5,
                    "price": Decimal("11.00"),
                    "sales": 0,
                    "expiry": "2027-08-31",
                    "tone": "berry",
                    "listed": True,
                    "prescription": True,
                },
                {
                    "key": "vitamin-c",
                    "name": "DEMO - Vitamin C 500 mg",
                    "generic": "Vitamin C 500 mg",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Gamma",
                    "category": "Vitamin",
                    "stock": 37,
                    "price": Decimal("5.00"),
                    "sales": 13,
                    "expiry": "2028-01-31",
                    "tone": "mint",
                    "listed": True,
                    "prescription": False,
                },
                {
                    "key": "saline-spray",
                    "name": "DEMO - Saline Nasal Spray",
                    "generic": "Saline Nasal Spray",
                    "brand": "DEMO Sample",
                    "company": "DEMO Supplier Alpha",
                    "category": "Other",
                    "stock": 0,
                    "price": Decimal("65.00"),
                    "sales": 0,
                    "expiry": "2028-05-31",
                    "tone": "blue",
                    "listed": False,
                    "prescription": False,
                },
            ]

            for item in definitions:
                medicine = Medicine(
                    owner_id=OWNER_ID,
                    name=item["name"],
                    generic=item["generic"],
                    brand=item["brand"],
                    company=item["company"],
                    category=item["category"],
                    stock=item["stock"],
                    price=item["price"],
                    sales=item["sales"],
                    expiry=item["expiry"],
                    icon="pill",
                    tone=item["tone"],
                    public_listed=item["listed"],
                    prescription_required=item["prescription"],
                )
                session.add(medicine)
                medicine_rows[item["key"]] = medicine
            session.flush()

            customer_one = Customer(
                owner_id=OWNER_ID,
                name="DEMO CUSTOMER 001",
                phone="0000000000",
                consent_at=now - timedelta(days=14),
                consent_notice_version=DEMO_NOTICE_VERSION,
            )
            customer_two = Customer(
                owner_id=OWNER_ID,
                name="DEMO CUSTOMER 002",
                phone="0000000001",
                consent_at=now - timedelta(days=5),
                consent_notice_version=DEMO_NOTICE_VERSION,
            )
            session.add_all([customer_one, customer_two])
            session.flush()

            sale_specs = [
                ("DEMO-SALE-001", "paracetamol", 8, "2.50", customer_one, now - timedelta(hours=2)),
                ("DEMO-SALE-002", "vitamin-c", 5, "5.00", customer_two, now - timedelta(days=1)),
                ("DEMO-SALE-003", "ors", 4, "25.00", None, now - timedelta(days=3)),
                ("DEMO-SALE-004", "cetirizine", 3, "4.00", customer_one, now - timedelta(days=5)),
                ("DEMO-SALE-005", "paracetamol", 6, "2.50", customer_two, now - timedelta(days=14)),
                ("DEMO-SALE-006", "vitamin-c", 8, "5.00", None, now - timedelta(days=40)),
            ]
            for reference, key, quantity, unit_price, customer, created_at in sale_specs:
                price = Decimal(unit_price)
                medicine = medicine_rows[key]
                session.add(
                    Sale(
                        owner_id=OWNER_ID,
                        reference=reference,
                        medicine_id=medicine.id,
                        medicine_name=medicine.name,
                        company=medicine.company,
                        quantity=quantity,
                        unit_price=price,
                        amount=price * quantity,
                        customer_id=customer.id if customer else None,
                        created_at=created_at,
                    )
                )

            purchase_specs = [
                ("DEMO-PURCHASE-001", "paracetamol", 100, "1.50", now - timedelta(days=1)),
                ("DEMO-PURCHASE-002", "ors", 30, "18.00", now - timedelta(days=6)),
                ("DEMO-PURCHASE-003", "cetirizine", 20, "2.00", now - timedelta(days=12)),
                ("DEMO-PURCHASE-004", "vitamin-c", 50, "3.00", now - timedelta(days=35)),
                ("DEMO-PURCHASE-005", "amoxicillin", 5, "6.50", now - timedelta(days=50)),
            ]
            for reference, key, quantity, unit_price, created_at in purchase_specs:
                price = Decimal(unit_price)
                medicine = medicine_rows[key]
                session.add(
                    Purchase(
                        owner_id=OWNER_ID,
                        reference=reference,
                        medicine_id=medicine.id,
                        medicine_name=medicine.name,
                        company=medicine.company,
                        quantity=quantity,
                        unit_price=price,
                        amount=price * quantity,
                        created_at=created_at,
                    )
                )

            notes = [
                {
                    "name": "DEMO - New product note",
                    "company": "DEMO Supplier Alpha",
                    "date": now.strftime("%d %b %Y"),
                    "status": "To review",
                    "_demo_fixture": "local",
                },
                {
                    "name": "DEMO - Compare sample packaging",
                    "company": "DEMO Supplier Beta",
                    "date": (now - timedelta(days=1)).strftime("%d %b %Y"),
                    "status": "To review",
                    "_demo_fixture": "local",
                },
            ]
            notifications = [
                {
                    "id": "demo-local-stock-low",
                    "kind": "stock",
                    "title": "DEMO DATA: Cetirizine sample stock is low",
                    "detail": "17 synthetic units remain in this local fixture.",
                    "page": "Inventory",
                    "time": "DEMO · today",
                    "createdAt": now.isoformat(),
                    "read": False,
                    "_demo_fixture": "local",
                },
                {
                    "id": "demo-local-sale",
                    "kind": "sale",
                    "title": "DEMO DATA: Sample sale recorded",
                    "detail": "A synthetic sale is available in Sales and Bills.",
                    "page": "Sales",
                    "time": "DEMO · yesterday",
                    "createdAt": (now - timedelta(days=1)).isoformat(),
                    "read": False,
                    "_demo_fixture": "local",
                },
                {
                    "id": "demo-local-purchase",
                    "kind": "purchase",
                    "title": "DEMO DATA: Sample stock received",
                    "detail": "A synthetic purchase is available in Purchases.",
                    "page": "Purchases",
                    "time": "DEMO · this week",
                    "createdAt": (now - timedelta(days=6)).isoformat(),
                    "read": True,
                    "_demo_fixture": "local",
                },
            ]
            _save_collection(session, "notes", notes)
            _save_collection(session, "notifications", notifications)

            invitation_token_hash = sha256(
                b"local-demo-expired-invitation-never-valid"
            ).hexdigest()
            session.add(
                StaffInvitation(
                    owner_id=OWNER_ID,
                    email="demo.staff@example.test",
                    token_hash=invitation_token_hash,
                    created_by=OWNER_ID,
                    created_at=now - timedelta(days=3),
                    expires_at=now - timedelta(days=2),
                )
            )

            session.flush()
            _set_tenant_context(session, CUSTOMER_ID)
            amoxicillin = medicine_rows["amoxicillin"]
            session.add(
                OnlineOrder(
                    owner_id=OWNER_ID,
                    customer_uid=CUSTOMER_ID,
                    customer_email=CUSTOMER_EMAIL,
                    store_name="DEMO ONLY - Local test pharmacy",
                    region="Hyderabad",
                    customer_name="DEMO CUSTOMER - NOT REAL",
                    customer_phone="0000000000",
                    delivery_address="DEMO ONLY - Not a deliverable address",
                    items=[
                        {
                            "medicine_id": amoxicillin.id,
                            "name": amoxicillin.name,
                            "quantity": 1,
                            "unit_price": float(amoxicillin.price),
                            "prescription_required": True,
                        }
                    ],
                    status="requested",
                    requires_pharmacist_review=True,
                    customer_notice_version=PUBLIC_ORDER_NOTICE_VERSION,
                    created_at=now - timedelta(hours=1),
                    updated_at=now - timedelta(hours=1),
                )
            )
            session.add(
                StoreChatMessage(
                    owner_id=OWNER_ID,
                    customer_uid=CUSTOMER_ID,
                    customer_email=CUSTOMER_EMAIL,
                    thread_id=thread_id,
                    sender="customer",
                    body="DEMO DATA: Could you confirm this sample listing is for testing only?",
                    created_at=now - timedelta(minutes=50),
                )
            )
            session.flush()

            _set_tenant_context(session, OWNER_ID)
            session.add(
                StoreChatMessage(
                    owner_id=OWNER_ID,
                    customer_uid=CUSTOMER_ID,
                    customer_email=CUSTOMER_EMAIL,
                    thread_id=thread_id,
                    sender="owner",
                    body="DEMO DATA: Correct. This mock listing is not real stock and must not be used for an order.",
                    created_at=now - timedelta(minutes=45),
                )
            )
            session.add(
                AuditEvent(
                    owner_id=OWNER_ID,
                    actor_id=OWNER_ID,
                    event_type="demo.fixtures.seeded",
                    collection="local_demo",
                    record_count=29,
                )
            )

    print(
        "Seeded local-only demo data: 7 medicines, 6 sales, 5 purchases, "
        "2 synthetic customers, 1 pharmacist-review order, sample chat, "
        "notifications, notes, and an expired staff invitation."
    )
    print("All sample records are marked DEMO; no emails or external requests were sent.")
    return True


def main() -> None:
    if not seed():
        print("DEMO fixtures are already present; no data was changed.")


if __name__ == "__main__":
    main()
