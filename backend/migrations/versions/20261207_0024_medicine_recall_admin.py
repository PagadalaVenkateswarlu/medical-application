"""Add a platform-admin-only medicine recall registry."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261207_0024"
down_revision = "20261207_0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "medicine_recalls",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("country_code", sa.String(length=2), server_default="IN", nullable=False),
        sa.Column("medicine_name", sa.String(length=160), nullable=False),
        sa.Column("manufacturer", sa.String(length=120), nullable=True),
        sa.Column("batch_number", sa.String(length=80), nullable=True),
        sa.Column("recall_reason", sa.String(length=500), nullable=False),
        sa.Column("source_title", sa.String(length=180), nullable=False),
        sa.Column("source_url", sa.String(length=2048), nullable=False),
        sa.Column("effective_date", sa.Date(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_by", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "country_code ~ '^[A-Z]{2}$'",
            name="ck_medicine_recalls_country_code",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_medicine_recalls_active_country_name",
        "medicine_recalls",
        ["is_active", "country_code", "medicine_name"],
    )
    op.create_table(
        "medicine_recall_audit_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("recall_id", sa.BigInteger(), nullable=False),
        sa.Column("actor_uid", sa.String(length=128), nullable=False),
        sa.Column("action", sa.String(length=24), nullable=False),
        sa.Column(
            "details",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "action IN ('created','activated','deactivated')",
            name="ck_medicine_recall_audit_action",
        ),
        sa.ForeignKeyConstraint(
            ["recall_id"],
            ["medicine_recalls.id"],
            name="fk_medicine_recall_audit_events_recall_id_medicine_recalls",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_medicine_recall_audit_recall_created",
        "medicine_recall_audit_events",
        ["recall_id", "created_at"],
    )

    for table in ("medicine_recalls", "medicine_recall_audit_events"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {table}_platform_admin ON public.{table}
            USING (current_setting('app.platform_admin', true) = 'true')
            WITH CHECK (current_setting('app.platform_admin', true) = 'true')
            """
        )
    op.execute(
        "GRANT SELECT, INSERT ON public.medicine_recalls TO app_runtime"
    )
    op.execute(
        "GRANT UPDATE (is_active, updated_at) ON public.medicine_recalls TO app_runtime"
    )
    op.execute(
        "GRANT SELECT, INSERT ON public.medicine_recall_audit_events TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.medicine_recalls_id_seq TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.medicine_recall_audit_events_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS medicine_recall_audit_events_platform_admin "
        "ON public.medicine_recall_audit_events"
    )
    op.execute(
        "DROP POLICY IF EXISTS medicine_recalls_platform_admin ON public.medicine_recalls"
    )
    op.drop_index(
        "ix_medicine_recall_audit_recall_created",
        table_name="medicine_recall_audit_events",
    )
    op.drop_table("medicine_recall_audit_events")
    op.drop_index("ix_medicine_recalls_active_country_name", table_name="medicine_recalls")
    op.drop_table("medicine_recalls")
