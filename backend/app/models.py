"""Normalized PostgreSQL models for store, inventory, and transactions."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Float,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Store(Base):
    __tablename__ = "stores"
    __table_args__ = (
        CheckConstraint(
            "(latitude IS NULL AND longitude IS NULL) OR "
            "(latitude IS NOT NULL AND longitude IS NOT NULL)",
            name="ck_stores_location_pair",
        ),
        CheckConstraint(
            "latitude IS NULL OR latitude BETWEEN -90 AND 90",
            name="ck_stores_latitude_bounds",
        ),
        CheckConstraint(
            "longitude IS NULL OR longitude BETWEEN -180 AND 180",
            name="ck_stores_longitude_bounds",
        ),
    )

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    store_name: Mapped[str] = mapped_column(
        String(120), nullable=False, default="My Store", server_default="My Store"
    )
    store_address: Mapped[str | None] = mapped_column(String(600))
    region: Mapped[str | None] = mapped_column(String(120))
    postal_code: Mapped[str | None] = mapped_column(String(12), index=True)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    contact_phone: Mapped[str | None] = mapped_column(String(32))
    contact_email: Mapped[str | None] = mapped_column(String(254))
    public_storefront_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    notification_email: Mapped[str | None] = mapped_column(String(254))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    privacy: Mapped["PrivacySettings"] = relationship(
        back_populates="store", cascade="all, delete-orphan", uselist=False
    )


class PrivacySettings(Base):
    __tablename__ = "privacy_settings"

    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), primary_key=True
    )
    customer_retention_months: Mapped[int] = mapped_column(
        Integer, nullable=False, default=24, server_default="24"
    )
    transaction_retention_months: Mapped[int | None] = mapped_column(Integer)
    privacy_contact_email: Mapped[str | None] = mapped_column(String(254))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
    store: Mapped[Store] = relationship(back_populates="privacy")


class Medicine(Base):
    __tablename__ = "medicines"
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_medicines_owner_id"),
        Index("ix_medicines_owner_name", "owner_id", "name"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    generic: Mapped[str] = mapped_column(String(160), nullable=False, default="", server_default="")
    brand: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    company: Mapped[str] = mapped_column(String(160), nullable=False, default="", server_default="")
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="Other", server_default="Other")
    stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=0, server_default="0")
    sales: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0, server_default="0")
    expiry: Mapped[str | None] = mapped_column(String(32))
    icon: Mapped[str] = mapped_column(String(32), nullable=False, default="pill", server_default="pill")
    tone: Mapped[str] = mapped_column(String(32), nullable=False, default="mint", server_default="mint")
    public_listed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    prescription_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    label_information: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint("owner_id", "id", name="uq_customers_owner_id"),
        Index(
            "uq_customers_owner_phone_digits",
            "owner_id",
            "phone_digits",
            unique=True,
            postgresql_where=text("phone_digits <> ''"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(32))
    name_normalized: Mapped[str] = mapped_column(
        String(100),
        Computed("lower(trim(coalesce(name, '')))", persisted=True),
        nullable=False,
    )
    phone_digits: Mapped[str] = mapped_column(
        String(32),
        Computed(
            "regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')",
            persisted=True,
        ),
        nullable=False,
    )
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consent_notice_version: Mapped[str] = mapped_column(String(40), nullable=False)
    erased_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    sales: Mapped[list["Sale"]] = relationship(back_populates="customer")


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        ForeignKeyConstraint(
            ["owner_id", "customer_id"],
            ["customers.owner_id", "customers.id"],
            name="fk_sales_customer_same_owner",
        ),
        Index("ix_sales_owner_created", "owner_id", "created_at"),
        Index("ix_sales_owner_customer", "owner_id", "customer_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reference: Mapped[str] = mapped_column(String(40), nullable=False)
    medicine_id: Mapped[int | None] = mapped_column(BigInteger)
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    company: Mapped[str] = mapped_column(String(160), nullable=False, default="", server_default="")
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    customer_id: Mapped[int | None] = mapped_column(BigInteger, index=True)
    customer_data_anonymized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )
    customer: Mapped[Customer | None] = relationship(back_populates="sales")


class Purchase(Base):
    __tablename__ = "purchases"
    __table_args__ = (Index("ix_purchases_owner_created", "owner_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reference: Mapped[str] = mapped_column(String(40), nullable=False)
    medicine_id: Mapped[int | None] = mapped_column(BigInteger)
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    company: Mapped[str] = mapped_column(String(160), nullable=False, default="", server_default="")
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )


class WorkspaceCollection(Base):
    __tablename__ = "workspace_collections"

    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), primary_key=True
    )
    collection: Mapped[str] = mapped_column(String(40), primary_key=True)
    payload: Mapped[list[dict[str, object]]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (Index("ix_audit_owner_created", "owner_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    collection: Mapped[str | None] = mapped_column(String(40))
    record_count: Mapped[int | None] = mapped_column(Integer)
    verification_method: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class PrivacyRequestLog(Base):
    __tablename__ = "privacy_request_log"
    __table_args__ = (Index("ix_privacy_request_owner_completed", "owner_id", "completed_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    request_type: Mapped[str] = mapped_column(String(40), nullable=False)
    verification_method: Mapped[str] = mapped_column(String(40), nullable=False)
    records_anonymized: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class StaffInvitation(Base):
    __tablename__ = "staff_invitations"
    __table_args__ = (
        Index("ix_staff_invitations_owner_email", "owner_id", "email"),
        Index("ix_staff_invitations_owner_created", "owner_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    email: Mapped[str] = mapped_column(String(254), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    created_by: Mapped[str] = mapped_column(String(128), nullable=False)
    accepted_by: Mapped[str | None] = mapped_column(String(128))
    permissions: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=lambda: ["inventory", "sales"],
        server_default=text("""'["inventory","sales"]'::jsonb"""),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OnlineOrder(Base):
    __tablename__ = "online_orders"
    __table_args__ = (
        Index("ix_online_orders_owner_created", "owner_id", "created_at"),
        Index("ix_online_orders_customer_created", "customer_uid", "created_at"),
        Index("ix_online_orders_owner_status", "owner_id", "status"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    customer_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    customer_email: Mapped[str] = mapped_column(String(254), nullable=False)
    store_name: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    region: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    customer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    customer_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    delivery_address: Mapped[str] = mapped_column(String(600), nullable=False)
    items: Mapped[list[dict[str, object]]] = mapped_column(JSONB, nullable=False)
    sourcing_medicine_name: Mapped[str | None] = mapped_column(String(160))
    sourcing_quantity: Mapped[int | None] = mapped_column(Integer)
    region_postal_code: Mapped[str | None] = mapped_column(String(12))
    screenshot_data: Mapped[str | None] = mapped_column(Text)
    bill: Mapped[dict[str, object] | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="requested", server_default="requested")
    requires_pharmacist_review: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    customer_notice_version: Mapped[str] = mapped_column(String(40), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class StoreChatMessage(Base):
    __tablename__ = "store_chat_messages"
    __table_args__ = (
        Index("ix_store_chat_owner_created", "owner_id", "created_at"),
        Index("ix_store_chat_thread_created", "thread_id", "created_at"),
        Index("ix_store_chat_customer_created", "customer_uid", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    customer_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    customer_email: Mapped[str] = mapped_column(String(254), nullable=False)
    thread_id: Mapped[str] = mapped_column(String(36), nullable=False)
    sender: Mapped[str] = mapped_column(String(16), nullable=False)
    body: Mapped[str] = mapped_column(String(1000), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
