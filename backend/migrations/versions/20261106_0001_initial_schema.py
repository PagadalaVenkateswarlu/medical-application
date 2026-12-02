"""Create the initial normalized store schema.

Revision ID: 20261106_0001
Revises:
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261106_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "stores",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("store_name", sa.String(120), nullable=False, server_default="My Store"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "privacy_settings",
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("customer_retention_months", sa.Integer(), nullable=False, server_default="24"),
        sa.Column("transaction_retention_months", sa.Integer()),
        sa.Column("privacy_contact_email", sa.String(254)),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "medicines",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("generic", sa.String(160), nullable=False, server_default=""),
        sa.Column("brand", sa.String(120), nullable=False, server_default=""),
        sa.Column("company", sa.String(160), nullable=False, server_default=""),
        sa.Column("category", sa.String(80), nullable=False, server_default="Other"),
        sa.Column("stock", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("price", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("sales", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("expiry", sa.String(32)),
        sa.Column("icon", sa.String(32), nullable=False, server_default="pill"),
        sa.Column("tone", sa.String(32), nullable=False, server_default="mint"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("owner_id", "id", name="uq_medicines_owner_id"),
    )
    op.create_index("ix_medicines_owner_id", "medicines", ["owner_id"])
    op.create_index("ix_medicines_owner_name", "medicines", ["owner_id", "name"])
    op.create_table(
        "customers",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(100)),
        sa.Column("phone", sa.String(32)),
        sa.Column(
            "name_normalized",
            sa.String(100),
            sa.Computed("lower(trim(coalesce(name, '')))", persisted=True),
            nullable=False,
        ),
        sa.Column(
            "phone_digits",
            sa.String(32),
            sa.Computed(
                "regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')",
                persisted=True,
            ),
            nullable=False,
        ),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consent_notice_version", sa.String(40), nullable=False),
        sa.Column("erased_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("owner_id", "id", name="uq_customers_owner_id"),
    )
    op.create_index("ix_customers_owner_id", "customers", ["owner_id"])
    op.create_index(
        "uq_customers_owner_phone_digits",
        "customers",
        ["owner_id", "phone_digits"],
        unique=True,
        postgresql_where=sa.text("phone_digits <> ''"),
    )
    op.create_table(
        "sales",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reference", sa.String(40), nullable=False),
        sa.Column("medicine_id", sa.BigInteger()),
        sa.Column("medicine_name", sa.String(160), nullable=False),
        sa.Column("company", sa.String(160), nullable=False, server_default=""),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("customer_id", sa.BigInteger()),
        sa.Column("customer_data_anonymized_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.ForeignKeyConstraint(
            ["owner_id", "customer_id"],
            ["customers.owner_id", "customers.id"],
            name="fk_sales_customer_same_owner",
        ),
    )
    op.create_index("ix_sales_owner_id", "sales", ["owner_id"])
    op.create_index("ix_sales_customer_id", "sales", ["customer_id"])
    op.create_index("ix_sales_created_at", "sales", ["created_at"])
    op.create_index("ix_sales_owner_created", "sales", ["owner_id", "created_at"])
    op.create_index("ix_sales_owner_customer", "sales", ["owner_id", "customer_id"])
    op.create_table(
        "purchases",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reference", sa.String(40), nullable=False),
        sa.Column("medicine_id", sa.BigInteger()),
        sa.Column("medicine_name", sa.String(160), nullable=False),
        sa.Column("company", sa.String(160), nullable=False, server_default=""),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_purchases_owner_id", "purchases", ["owner_id"])
    op.create_index("ix_purchases_created_at", "purchases", ["created_at"])
    op.create_index("ix_purchases_owner_created", "purchases", ["owner_id", "created_at"])
    op.create_table(
        "workspace_collections",
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("collection", sa.String(40), primary_key=True),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "audit_events",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("actor_id", sa.String(128), nullable=False),
        sa.Column("event_type", sa.String(100), nullable=False),
        sa.Column("collection", sa.String(40)),
        sa.Column("record_count", sa.Integer()),
        sa.Column("verification_method", sa.String(40)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_audit_owner_created", "audit_events", ["owner_id", "created_at"])
    op.create_table(
        "privacy_request_log",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("request_type", sa.String(40), nullable=False),
        sa.Column("verification_method", sa.String(40), nullable=False),
        sa.Column("records_anonymized", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index(
        "ix_privacy_request_owner_completed",
        "privacy_request_log",
        ["owner_id", "completed_at"],
    )


def downgrade() -> None:
    op.drop_table("privacy_request_log")
    op.drop_index("ix_audit_owner_created", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_table("workspace_collections")
    op.drop_index("ix_purchases_owner_created", table_name="purchases")
    op.drop_index("ix_purchases_created_at", table_name="purchases")
    op.drop_index("ix_purchases_owner_id", table_name="purchases")
    op.drop_table("purchases")
    op.drop_index("ix_sales_owner_customer", table_name="sales")
    op.drop_index("ix_sales_owner_created", table_name="sales")
    op.drop_index("ix_sales_created_at", table_name="sales")
    op.drop_index("ix_sales_customer_id", table_name="sales")
    op.drop_index("ix_sales_owner_id", table_name="sales")
    op.drop_table("sales")
    op.drop_index("uq_customers_owner_phone_digits", table_name="customers")
    op.drop_index("ix_customers_owner_id", table_name="customers")
    op.drop_table("customers")
    op.drop_index("ix_medicines_owner_name", table_name="medicines")
    op.drop_index("ix_medicines_owner_id", table_name="medicines")
    op.drop_table("medicines")
    op.drop_table("privacy_settings")
    op.drop_table("stores")
