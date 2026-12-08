"""Normalized PostgreSQL models for store, inventory, and transactions."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Float,
    Index,
    Integer,
    LargeBinary,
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
    image_object_name: Mapped[str | None] = mapped_column(String(512))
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


class CustomerConsent(Base):
    __tablename__ = "customer_consents"
    __table_args__ = (
        CheckConstraint(
            "(consented AND consented_at IS NOT NULL AND revoked_at IS NULL) OR "
            "(NOT consented AND revoked_at IS NOT NULL)",
            name="ck_customer_consents_state",
        ),
    )

    subject_uid: Mapped[str] = mapped_column(String(128), primary_key=True)
    purpose: Mapped[str] = mapped_column(String(64), primary_key=True)
    consented: Mapped[bool] = mapped_column(Boolean, nullable=False)
    notice_version: Mapped[str] = mapped_column(String(40), nullable=False)
    consented_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class CustomerAuditEvent(Base):
    __tablename__ = "customer_audit_events"
    __table_args__ = (
        Index("ix_customer_audit_subject_created", "subject_uid", "created_at"),
        Index("ix_customer_audit_owner_created", "owner_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    owner_id: Mapped[str | None] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE")
    )
    actor_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False)
    resource_id: Mapped[str | None] = mapped_column(String(128))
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
    family_profile_id: Mapped[int | None] = mapped_column(
        ForeignKey("family_profiles.id", ondelete="SET NULL")
    )
    prescription_scan: Mapped["PrescriptionScan | None"] = relationship(
        back_populates="order", uselist=False, lazy="selectin"
    )


class PrescriptionScan(Base):
    __tablename__ = "prescription_scans"
    __table_args__ = (
        Index("ix_prescription_scans_owner_status", "owner_id", "review_status"),
        Index("ix_prescription_scans_expires", "expires_at"),
        CheckConstraint(
            "review_status IN ('scanned','submitted','in_review','reviewed','rejected','expired','deleted')",
            name="ck_prescription_scans_review_status",
        ),
        CheckConstraint(
            "media_type IN ('image/jpeg','image/png','image/webp')",
            name="ck_prescription_scans_media_type",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    customer_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    order_id: Mapped[int | None] = mapped_column(
        ForeignKey("online_orders.id", ondelete="SET NULL"), unique=True
    )
    review_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="scanned", server_default="scanned"
    )
    media_type: Mapped[str] = mapped_column(String(32), nullable=False)
    encryption_key_version: Mapped[str] = mapped_column(String(64), nullable=False)
    encrypted_image: Mapped[bytes | None] = mapped_column(LargeBinary)
    encrypted_order_items: Mapped[bytes | None] = mapped_column(LargeBinary)
    encrypted_bill: Mapped[bytes | None] = mapped_column(LargeBinary)
    extracted_medicines: Mapped[list[dict] | None] = mapped_column(JSONB)
    confidence_summary: Mapped[dict | None] = mapped_column(JSONB)
    allergy_flags: Mapped[list[dict] | None] = mapped_column(JSONB)
    interaction_flags: Mapped[list[dict] | None] = mapped_column(JSONB)
    stock_flags: Mapped[list[dict] | None] = mapped_column(JSONB)
    review_decision: Mapped[str | None] = mapped_column(String(24))
    reviewed_by: Mapped[str | None] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    order: Mapped[OnlineOrder | None] = relationship(back_populates="prescription_scan")


class MedicationReminder(Base):
    __tablename__ = "medication_reminders"
    __table_args__ = (
        Index("ix_medication_reminders_customer", "customer_uid", "scheduled_time"),
        CheckConstraint(
            "period IN ('morning','afternoon','night')",
            name="ck_medication_reminders_period",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    customer_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    owner_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), nullable=False
    )
    medicine_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    period: Mapped[str] = mapped_column(String(16), nullable=False)
    scheduled_time: Mapped[str] = mapped_column(String(5), nullable=False)
    quantity_remaining: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class MedicationDoseLog(Base):
    __tablename__ = "medication_dose_logs"
    __table_args__ = (
        Index("ix_medication_dose_logs_customer_taken", "customer_uid", "taken_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    reminder_id: Mapped[int] = mapped_column(
        ForeignKey("medication_reminders.id", ondelete="CASCADE"), nullable=False
    )
    customer_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    taken_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class MedicalReport(Base):
    __tablename__ = "reports"
    __table_args__ = (
        Index("ix_reports_subject_created", "subject_uid", "created_at"),
        Index("ix_reports_owner_status", "owner_id", "status"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    owner_id: Mapped[str | None] = mapped_column(
        ForeignKey("stores.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="captured", server_default="captured"
    )
    report_date: Mapped[str | None] = mapped_column(String(32))
    lab_name: Mapped[str | None] = mapped_column(String(160))
    report_type: Mapped[str | None] = mapped_column(String(160))
    patient_name_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    encryption_key_version: Mapped[str | None] = mapped_column(String(64))
    summary: Mapped[str | None] = mapped_column(Text)
    consent_notice_version: Mapped[str] = mapped_column(String(40), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ReportPage(Base):
    __tablename__ = "report_pages"
    __table_args__ = (Index("ix_report_pages_report", "report_id", "page_number"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), nullable=False
    )
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    media_type: Mapped[str] = mapped_column(String(32), nullable=False)
    encryption_key_version: Mapped[str] = mapped_column(String(64), nullable=False)
    encrypted_original: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ReportSection(Base):
    __tablename__ = "report_sections"
    __table_args__ = (Index("ix_report_sections_report", "report_id"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str | None] = mapped_column(String(160))


class ReportTest(Base):
    __tablename__ = "report_tests"
    __table_args__ = (
        Index("ix_report_tests_report", "report_id"),
        Index("ix_report_tests_name", "name"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    report_id: Mapped[int] = mapped_column(
        ForeignKey("reports.id", ondelete="CASCADE"), nullable=False
    )
    section_id: Mapped[int | None] = mapped_column(
        ForeignKey("report_sections.id", ondelete="SET NULL")
    )
    name: Mapped[str | None] = mapped_column(String(160))
    value: Mapped[str | None] = mapped_column(String(80))
    unit: Mapped[str | None] = mapped_column(String(40))
    reference_range: Mapped[str | None] = mapped_column(String(160))
    flag_printed_on_report: Mapped[str | None] = mapped_column(String(40))
    confidence: Mapped[Decimal] = mapped_column(
        Numeric(3, 2), nullable=False, default=0, server_default="0"
    )
    status: Mapped[str | None] = mapped_column(String(16))
    what_it_measures: Mapped[str | None] = mapped_column(Text)
    outside_range: Mapped[str | None] = mapped_column(Text)
    ask_the_doctor: Mapped[str | None] = mapped_column(Text)
    critical: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )


class FamilyProfile(Base):
    __tablename__ = "family_profiles"
    __table_args__ = (Index("ix_family_profiles_subject", "subject_uid"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    allergies: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    conditions: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    current_medicines: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class HealthReading(Base):
    __tablename__ = "health_readings"
    __table_args__ = (Index("ix_health_readings_subject_type", "subject_uid", "reading_type", "recorded_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    reading_type: Mapped[str] = mapped_column(String(32), nullable=False)
    value: Mapped[dict] = mapped_column(JSONB, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class MedicineCabinetItem(Base):
    __tablename__ = "medicine_cabinet_items"
    __table_args__ = (
        Index("ix_medicine_cabinet_subject", "subject_uid", "expiry_date"),
        CheckConstraint("quantity IS NULL OR quantity > 0", name="ck_medicine_cabinet_quantity"),
        CheckConstraint(
            "pack_condition IS NULL OR pack_condition IN ('sealed','opened')",
            name="ck_medicine_cabinet_pack_condition",
        ),
        CheckConstraint(
            "storage_type IS NULL OR storage_type IN ('ambient','refrigerated')",
            name="ck_medicine_cabinet_storage_type",
        ),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    strength: Mapped[str | None] = mapped_column(String(80))
    expiry_date: Mapped[str] = mapped_column(String(10), nullable=False)
    quantity: Mapped[int | None] = mapped_column(Integer)
    pack_condition: Mapped[str | None] = mapped_column(String(16))
    storage_type: Mapped[str | None] = mapped_column(String(20))
    batch_number: Mapped[str | None] = mapped_column(String(80))
    is_controlled: Mapped[bool | None] = mapped_column(Boolean)
    is_injectable: Mapped[bool | None] = mapped_column(Boolean)
    prescription_required: Mapped[bool | None] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class MedicineCabinetPhoto(Base):
    __tablename__ = "medicine_cabinet_photos"

    item_id: Mapped[int] = mapped_column(
        ForeignKey("medicine_cabinet_items.id", ondelete="CASCADE"),
        primary_key=True,
    )
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    media_type: Mapped[str] = mapped_column(String(32), nullable=False)
    encryption_key_version: Mapped[str] = mapped_column(String(64), nullable=False)
    encrypted_image: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class MedicineRecall(Base):
    __tablename__ = "medicine_recalls"
    __table_args__ = (
        CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="ck_medicine_recalls_country_code"),
        Index("ix_medicine_recalls_active_country_name", "is_active", "country_code", "medicine_name"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    country_code: Mapped[str] = mapped_column(String(2), nullable=False, server_default="IN")
    medicine_name: Mapped[str] = mapped_column(String(160), nullable=False)
    manufacturer: Mapped[str | None] = mapped_column(String(120))
    batch_number: Mapped[str | None] = mapped_column(String(80))
    recall_reason: Mapped[str] = mapped_column(String(500), nullable=False)
    source_title: Mapped[str] = mapped_column(String(180), nullable=False)
    source_url: Mapped[str] = mapped_column(String(2048), nullable=False)
    effective_date: Mapped[date | None] = mapped_column(Date)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_by: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class MedicineRecallAuditEvent(Base):
    __tablename__ = "medicine_recall_audit_events"
    __table_args__ = (
        CheckConstraint(
            "action IN ('created','activated','deactivated')",
            name="ck_medicine_recall_audit_action",
        ),
        Index("ix_medicine_recall_audit_recall_created", "recall_id", "created_at"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    recall_id: Mapped[int] = mapped_column(
        ForeignKey("medicine_recalls.id", ondelete="RESTRICT"), nullable=False
    )
    actor_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    action: Mapped[str] = mapped_column(String(24), nullable=False)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ClinicVerificationApplication(Base):
    __tablename__ = "clinic_verification_applications"
    __table_args__ = (
        CheckConstraint(
            "business_type IN ('clinic','pharmacy')",
            name="ck_clinic_verification_business_type",
        ),
        CheckConstraint(
            "status IN ('submitted','mock_approved','mock_rejected')",
            name="ck_clinic_verification_status",
        ),
        CheckConstraint(
            "document_media_type IN ('application/pdf','image/jpeg','image/png')",
            name="ck_clinic_verification_media_type",
        ),
        CheckConstraint(
            "document_size_bytes BETWEEN 1 AND 10485760",
            name="ck_clinic_verification_document_size",
        ),
        Index("ix_clinic_verification_status_submitted", "status", "submitted_at"),
    )

    store_id: Mapped[str] = mapped_column(
        ForeignKey("stores.id", ondelete="CASCADE"), primary_key=True
    )
    business_type: Mapped[str] = mapped_column(String(16), nullable=False)
    legal_name: Mapped[str] = mapped_column(String(160), nullable=False)
    license_number: Mapped[str] = mapped_column(String(80), nullable=False)
    license_expires_on: Mapped[date] = mapped_column(Date, nullable=False)
    document_media_type: Mapped[str] = mapped_column(String(32), nullable=False)
    document_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    mock_document_ref: Mapped[str] = mapped_column(String(36), nullable=False)
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="submitted", server_default="submitted"
    )
    review_note: Mapped[str | None] = mapped_column(String(500))
    reviewed_by: Mapped[str | None] = mapped_column(String(128))
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_mock: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )


class ClinicVerificationAuditEvent(Base):
    __tablename__ = "clinic_verification_audit_events"
    __table_args__ = (
        CheckConstraint(
            "action IN ('submitted','owner_viewed','mock_approved','mock_rejected')",
            name="ck_clinic_verification_audit_action",
        ),
        Index("ix_clinic_verification_audit_store_created", "store_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    store_id: Mapped[str] = mapped_column(String(128), nullable=False)
    actor_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    action: Mapped[str] = mapped_column(String(24), nullable=False)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class EmergencyCard(Base):
    __tablename__ = "emergency_cards"
    subject_uid: Mapped[str] = mapped_column(String(128), primary_key=True)
    fields: Mapped[dict] = mapped_column(JSONB, nullable=False)
    visible_fields: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    share_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class CaregiverInvite(Base):
    __tablename__ = "caregiver_invites"
    __table_args__ = (
        Index("ix_caregiver_invites_patient", "patient_uid", "status"),
        CheckConstraint("status IN ('invited','accepted','revoked')", name="ck_caregiver_invites_status"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    patient_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    caregiver_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="invited")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StoreOwnerInsight(Base):
    __tablename__ = "store_owner_insights"
    __table_args__ = (Index("ix_store_owner_insights_owner", "owner_id", "created_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AIChatHistory(Base):
    __tablename__ = "ai_chat_history"
    __table_args__ = (
        Index("ix_ai_chat_history_subject_created", "subject_uid", "created_at"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    store_id: Mapped[str] = mapped_column(String(128), nullable=False)
    reply: Mapped[str] = mapped_column(Text, nullable=False)
    why: Mapped[str] = mapped_column(Text, nullable=False)
    product_ids: Mapped[list[int]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    emergency_stop: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AgentRun(Base):
    __tablename__ = "agent_runs"
    __table_args__ = (
        Index("ix_agent_runs_subject_created", "subject_uid", "started_at"),
        Index("ix_agent_runs_status", "status"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    session_id: Mapped[str] = mapped_column(String(64), nullable=False)
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="running")
    route: Mapped[str] = mapped_column(String(64), nullable=False)
    trace_id: Mapped[str] = mapped_column(String(32), nullable=False)
    span_id: Mapped[str] = mapped_column(String(16), nullable=False)
    model_name: Mapped[str] = mapped_column(String(64), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AgentWorkflow(Base):
    __tablename__ = "agent_workflows"
    __table_args__ = (
        Index("ix_agent_workflows_subject_status", "subject_uid", "status"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    run_id: Mapped[int] = mapped_column(ForeignKey("agent_runs.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="awaiting_approval")
    plan: Mapped[dict] = mapped_column(JSONB, nullable=False)
    estimated_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, server_default="0")
    customer_approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    pharmacist_approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approver_uid: Mapped[str | None] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AgentToolAudit(Base):
    __tablename__ = "agent_tool_audit"
    __table_args__ = (
        Index("ix_agent_tool_audit_subject_created", "subject_uid", "created_at"),
        Index("ix_agent_tool_audit_run", "run_id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("agent_runs.id", ondelete="SET NULL"))
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False)
    mcp_server: Mapped[str] = mapped_column(String(64), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(64), nullable=False)
    permission_tier: Mapped[int] = mapped_column(Integer, nullable=False)
    input_payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    output_payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    approver_uid: Mapped[str | None] = mapped_column(String(128))
    trace_id: Mapped[str | None] = mapped_column(String(32))
    success: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class RagSource(Base):
    __tablename__ = "rag_sources"
    __table_args__ = (Index("ix_rag_sources_type_version", "source_type", "version"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    version: Mapped[str] = mapped_column(String(40), nullable=False)
    source_date: Mapped[str] = mapped_column(String(32), nullable=False)
    verified: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class RagChunk(Base):
    __tablename__ = "rag_chunks"
    __table_args__ = (Index("ix_rag_chunks_source", "source_id"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("rag_sources.id", ondelete="CASCADE"), nullable=False)
    section: Mapped[str] = mapped_column(String(200), nullable=False)
    chunk_text: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AgentMetric(Base):
    __tablename__ = "agent_metrics"
    __table_args__ = (Index("ix_agent_metrics_name_created", "agent_name", "created_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    agent_name: Mapped[str] = mapped_column(String(64), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(64), nullable=False)
    metric_value: Mapped[float] = mapped_column(Float, nullable=False)
    trace_id: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class AgentKillSwitch(Base):
    __tablename__ = "agent_kill_switches"
    agent_name: Mapped[str] = mapped_column(String(64), primary_key=True)
    disabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class OptionalExtraRequest(Base):
    __tablename__ = "optional_extra_requests"
    __table_args__ = (Index("ix_optional_extra_requests_subject", "subject_uid", "created_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    subject_uid: Mapped[str] = mapped_column(String(128), nullable=False)
    extra_type: Mapped[str] = mapped_column(String(64), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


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
