"""Add a development-only mock clinic and pharmacy verification workflow."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261207_0025"
down_revision = "20261207_0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "clinic_verification_applications",
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("business_type", sa.String(length=16), nullable=False),
        sa.Column("legal_name", sa.String(length=160), nullable=False),
        sa.Column("license_number", sa.String(length=80), nullable=False),
        sa.Column("license_expires_on", sa.Date(), nullable=False),
        sa.Column("document_media_type", sa.String(length=32), nullable=False),
        sa.Column("document_size_bytes", sa.Integer(), nullable=False),
        sa.Column("mock_document_ref", sa.String(length=36), nullable=False),
        sa.Column(
            "status",
            sa.String(length=24),
            server_default="submitted",
            nullable=False,
        ),
        sa.Column("review_note", sa.String(length=500), nullable=True),
        sa.Column("reviewed_by", sa.String(length=128), nullable=True),
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "is_mock",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "business_type IN ('clinic','pharmacy')",
            name="ck_clinic_verification_business_type",
        ),
        sa.CheckConstraint(
            "status IN ('submitted','mock_approved','mock_rejected')",
            name="ck_clinic_verification_status",
        ),
        sa.CheckConstraint(
            "document_media_type IN ('application/pdf','image/jpeg','image/png')",
            name="ck_clinic_verification_media_type",
        ),
        sa.CheckConstraint(
            "document_size_bytes BETWEEN 1 AND 10485760",
            name="ck_clinic_verification_document_size",
        ),
        sa.ForeignKeyConstraint(
            ["store_id"],
            ["stores.id"],
            name="fk_clinic_verification_applications_store_id_stores",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("store_id"),
    )
    op.create_index(
        "ix_clinic_verification_status_submitted",
        "clinic_verification_applications",
        ["status", "submitted_at"],
    )
    op.create_table(
        "clinic_verification_audit_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("store_id", sa.String(length=128), nullable=False),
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
            "action IN ('submitted','owner_viewed','mock_approved','mock_rejected')",
            name="ck_clinic_verification_audit_action",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_clinic_verification_audit_store_created",
        "clinic_verification_audit_events",
        ["store_id", "created_at"],
    )

    op.execute(
        "ALTER TABLE public.clinic_verification_applications ENABLE ROW LEVEL SECURITY"
    )
    op.execute(
        "ALTER TABLE public.clinic_verification_applications FORCE ROW LEVEL SECURITY"
    )
    op.execute(
        """
        CREATE POLICY clinic_verification_application_scope
        ON public.clinic_verification_applications
        USING (
            current_setting('app.platform_admin', true) = 'true'
            OR store_id = current_setting('app.user_id', true)
        )
        WITH CHECK (
            current_setting('app.platform_admin', true) = 'true'
            OR store_id = current_setting('app.user_id', true)
        )
        """
    )
    op.execute(
        "ALTER TABLE public.clinic_verification_audit_events ENABLE ROW LEVEL SECURITY"
    )
    op.execute(
        "ALTER TABLE public.clinic_verification_audit_events FORCE ROW LEVEL SECURITY"
    )
    op.execute(
        """
        CREATE POLICY clinic_verification_audit_scope
        ON public.clinic_verification_audit_events
        USING (
            current_setting('app.platform_admin', true) = 'true'
            OR store_id = current_setting('app.user_id', true)
        )
        WITH CHECK (
            current_setting('app.platform_admin', true) = 'true'
            OR store_id = current_setting('app.user_id', true)
        )
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE ON public.clinic_verification_applications TO app_runtime"
    )
    op.execute(
        "GRANT SELECT, INSERT ON public.clinic_verification_audit_events TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.clinic_verification_audit_events_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS clinic_verification_audit_scope "
        "ON public.clinic_verification_audit_events"
    )
    op.execute(
        "DROP POLICY IF EXISTS clinic_verification_application_scope "
        "ON public.clinic_verification_applications"
    )
    op.drop_index(
        "ix_clinic_verification_audit_store_created",
        table_name="clinic_verification_audit_events",
    )
    op.drop_table("clinic_verification_audit_events")
    op.drop_index(
        "ix_clinic_verification_status_submitted",
        table_name="clinic_verification_applications",
    )
    op.drop_table("clinic_verification_applications")
