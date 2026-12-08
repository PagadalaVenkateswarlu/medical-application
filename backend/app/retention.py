"""Scheduled PostgreSQL data retention operations."""

from __future__ import annotations

import os
from datetime import datetime, timezone

from sqlalchemy import delete, func, select, update

from app.database import SessionLocal
from app.models import (
    AuditEvent,
    Customer,
    OnlineOrder,
    PrivacySettings,
    PrescriptionScan,
    Purchase,
    Sale,
    StoreChatMessage,
)


def _require_approved_retention_policy() -> None:
    if os.environ.get("RETENTION_POLICY_APPROVED", "").strip().casefold() not in {
        "1",
        "true",
        "yes",
        "on",
    }:
        raise RuntimeError(
            "Retention is disabled until per-record periods and recovery behavior "
            "are approved."
        )


def run_retention() -> dict[str, int]:
    _require_approved_retention_policy()
    now = datetime.now(timezone.utc)
    customers_anonymized = 0
    transactions_deleted = 0
    order_requests_deleted = 0
    chat_messages_deleted = 0
    prescription_assets_deleted = 0

    with SessionLocal.begin() as db:
        expired_prescriptions = db.scalars(
            select(PrescriptionScan)
            .where(PrescriptionScan.expires_at <= now)
            .with_for_update()
        ).all()
        for scan in expired_prescriptions:
            if scan.order_id is None:
                db.delete(scan)
            else:
                scan.encrypted_image = None
                scan.review_status = "expired"
            db.add(
                AuditEvent(
                    owner_id=scan.owner_id,
                    actor_id="system:retention",
                    event_type="retention.prescription_assets_deleted",
                    collection="prescription_scans",
                    record_count=1,
                )
            )
            prescription_assets_deleted += 1

        settings_rows = db.scalars(select(PrivacySettings)).all()
        for settings in settings_rows:
            owner_id = settings.owner_id
            inactive_customer_ids = select(Customer.id).where(
                Customer.owner_id == owner_id,
                Customer.name.is_not(None) | Customer.phone.is_not(None),
                func.coalesce(
                    select(func.max(Sale.created_at))
                    .where(Sale.owner_id == owner_id, Sale.customer_id == Customer.id)
                    .scalar_subquery(),
                    Customer.created_at,
                )
                < func.now()
                - func.make_interval(
                    0, settings.customer_retention_months, 0, 0, 0, 0, 0
                ),
            )
            customer_ids = list(db.scalars(inactive_customer_ids).all())
            if customer_ids:
                db.execute(
                    update(Sale)
                    .where(Sale.owner_id == owner_id, Sale.customer_id.in_(customer_ids))
                    .values(customer_data_anonymized_at=now)
                )
                db.execute(
                    update(Customer)
                    .where(Customer.owner_id == owner_id, Customer.id.in_(customer_ids))
                    .values(name=None, phone=None, erased_at=now)
                )
                db.add(
                    AuditEvent(
                        owner_id=owner_id,
                        actor_id="system:retention",
                        event_type="retention.customer_data_anonymized",
                        collection="sales",
                        record_count=len(customer_ids),
                    )
                )
                customers_anonymized += len(customer_ids)

            if settings.transaction_retention_months is not None:
                cutoff = func.now() - func.make_interval(
                    0, settings.transaction_retention_months, 0, 0, 0, 0, 0
                )
                removed_sales = db.execute(
                    delete(Sale).where(Sale.owner_id == owner_id, Sale.created_at < cutoff)
                ).rowcount or 0
                removed_purchases = db.execute(
                    delete(Purchase).where(
                        Purchase.owner_id == owner_id, Purchase.created_at < cutoff
                    )
                ).rowcount or 0
                removed = removed_sales + removed_purchases
                if removed:
                    db.add(
                        AuditEvent(
                            owner_id=owner_id,
                            actor_id="system:retention",
                            event_type="retention.transactions_deleted",
                            collection="transactions",
                            record_count=removed,
                        )
                    )
                transactions_deleted += removed

            request_cutoff = func.now() - func.make_interval(
                0, settings.customer_retention_months, 0, 0, 0, 0, 0
            )
            removed_orders = db.execute(
                delete(OnlineOrder).where(
                    OnlineOrder.owner_id == owner_id,
                    OnlineOrder.updated_at < request_cutoff,
                )
            ).rowcount or 0
            removed_messages = db.execute(
                delete(StoreChatMessage).where(
                    StoreChatMessage.owner_id == owner_id,
                    StoreChatMessage.created_at < request_cutoff,
                )
            ).rowcount or 0
            if removed_orders or removed_messages:
                db.add(
                    AuditEvent(
                        owner_id=owner_id,
                        actor_id="system:retention",
                        event_type="retention.customer_requests_deleted",
                        collection="online_orders_and_chat",
                        record_count=removed_orders + removed_messages,
                    )
                )
            order_requests_deleted += removed_orders
            chat_messages_deleted += removed_messages

    return {
        "owners_processed": len(settings_rows),
        "customers_anonymized": customers_anonymized,
        "transactions_deleted": transactions_deleted,
        "order_requests_deleted": order_requests_deleted,
        "chat_messages_deleted": chat_messages_deleted,
        "prescription_assets_deleted": prescription_assets_deleted,
    }


if __name__ == "__main__":
    print(run_retention())
