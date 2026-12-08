"""Seed synthetic cabinet records into the disposable local medicine_demo database."""

from __future__ import annotations

import os
from datetime import date, timedelta
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import unquote, urlsplit

if TYPE_CHECKING:
    from app.models import MedicineCabinetItem


CUSTOMER_ID = "local-dev-customer"
DEMO_NAMES = {
    "DEMO - Sealed, long-dated sample",
    "DEMO - Expiring soon sample",
    "DEMO - Expired sample",
    "DEMO - Opened pack sample",
    "DEMO - Refrigerated sample",
    "DEMO - Prescription review sample",
    "DEMO - Unknown details sample",
}


def _validate_local_target() -> None:
    if os.environ.get("APP_ENV", "").strip().casefold() != "development":
        raise SystemExit("Demo seeding requires APP_ENV=development.")
    if os.environ.get("DEV_AUTH_BYPASS", "").strip().casefold() != "true":
        raise SystemExit("Demo seeding requires DEV_AUTH_BYPASS=true.")
    if os.environ.get("FEATURE_MEDICINE_CABINET", "").strip().casefold() != "true":
        raise SystemExit("Demo seeding requires FEATURE_MEDICINE_CABINET=true.")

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
            raise SystemExit(
                "Configure the local database runtime user before seeding."
            ) from error

    if (
        hostname not in {"127.0.0.1", "localhost", "::1"}
        or database != "medicine_demo"
        or username != "app_runtime"
    ):
        raise SystemExit(
            "Demo seeding is restricted to the loopback medicine_demo database "
            "using the non-owner app_runtime role."
        )


def _fixture_items(today: date) -> list[MedicineCabinetItem]:
    from app.models import MedicineCabinetItem

    return [
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Sealed, long-dated sample",
            strength="500 mg",
            expiry_date=(today + timedelta(days=300)).isoformat(),
            quantity=12,
            pack_condition="sealed",
            storage_type="ambient",
            batch_number="DEMO-BATCH-001",
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Expiring soon sample",
            strength="10 mg",
            expiry_date=(today + timedelta(days=45)).isoformat(),
            quantity=4,
            pack_condition="sealed",
            storage_type="ambient",
            batch_number="DEMO-BATCH-002",
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Expired sample",
            strength="250 mg",
            expiry_date=(today - timedelta(days=10)).isoformat(),
            quantity=2,
            pack_condition="sealed",
            storage_type="ambient",
            batch_number="DEMO-BATCH-003",
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Opened pack sample",
            strength="100 mg",
            expiry_date=(today + timedelta(days=300)).isoformat(),
            quantity=1,
            pack_condition="opened",
            storage_type="ambient",
            batch_number="DEMO-BATCH-004",
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Refrigerated sample",
            strength="1 unit",
            expiry_date=(today + timedelta(days=300)).isoformat(),
            quantity=1,
            pack_condition="sealed",
            storage_type="refrigerated",
            batch_number="DEMO-BATCH-005",
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Prescription review sample",
            strength="20 mg",
            expiry_date=(today + timedelta(days=300)).isoformat(),
            quantity=3,
            pack_condition="sealed",
            storage_type="ambient",
            batch_number="DEMO-BATCH-006",
            is_controlled=False,
            is_injectable=False,
            prescription_required=True,
        ),
        MedicineCabinetItem(
            subject_uid=CUSTOMER_ID,
            medicine_name="DEMO - Unknown details sample",
            strength=None,
            expiry_date=(today + timedelta(days=300)).isoformat(),
            quantity=None,
            pack_condition=None,
            storage_type=None,
            batch_number=None,
            is_controlled=None,
            is_injectable=None,
            prescription_required=None,
        ),
    ]


def seed() -> bool:
    _validate_local_target()
    from sqlalchemy import select, text

    from app.database import SessionLocal
    from app.models import MedicineCabinetItem

    with SessionLocal() as session:
        with session.begin():
            session.execute(
                text("select set_config('app.actor_id', :actor_id, true)"),
                {"actor_id": CUSTOMER_ID},
            )
            existing = list(
                session.scalars(
                    select(MedicineCabinetItem).where(
                        MedicineCabinetItem.subject_uid == CUSTOMER_ID
                    )
                )
            )
            if existing:
                existing_names = {item.medicine_name for item in existing}
                if len(existing) == len(DEMO_NAMES) and existing_names == DEMO_NAMES:
                    return False
                raise RuntimeError(
                    "The local demo customer already has cabinet records. "
                    "No data was changed; use a disposable demo database."
                )
            session.add_all(_fixture_items(date.today()))

    print(
        "Seeded 7 synthetic medicine cabinet records. "
        "No consent was created; grant it in the app to view the fixtures."
    )
    print("All items are DEMO-only and the API keeps sharing blocked.")
    return True


def main() -> None:
    if not seed():
        print("DEMO cabinet fixtures are already present; no data was changed.")


if __name__ == "__main__":
    main()
