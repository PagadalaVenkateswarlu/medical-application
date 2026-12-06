"""Add customer consent records and append-only customer audit events."""

import sqlalchemy as sa
from alembic import op

revision = "20261206_0014"
down_revision = "20261205_0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "customer_consents",
        sa.Column("subject_uid", sa.String(length=128), nullable=False),
        sa.Column("purpose", sa.String(length=64), nullable=False),
        sa.Column("consented", sa.Boolean(), nullable=False),
        sa.Column("notice_version", sa.String(length=40), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(consented AND consented_at IS NOT NULL AND revoked_at IS NULL) OR "
            "(NOT consented AND revoked_at IS NOT NULL)",
            name="ck_customer_consents_state",
        ),
        sa.PrimaryKeyConstraint("subject_uid", "purpose"),
    )
    op.create_table(
        "customer_audit_events",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(length=128), nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=True),
        sa.Column("actor_uid", sa.String(length=128), nullable=False),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("resource_type", sa.String(length=64), nullable=False),
        sa.Column("resource_id", sa.String(length=128), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_customer_audit_subject_created",
        "customer_audit_events",
        ["subject_uid", "created_at"],
    )
    op.create_index(
        "ix_customer_audit_owner_created",
        "customer_audit_events",
        ["owner_id", "created_at"],
    )

    for table in ("customer_consents", "customer_audit_events"):
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY')
        op.execute(f'ALTER TABLE public."{table}" FORCE ROW LEVEL SECURITY')

    op.execute(
        """
        CREATE POLICY customer_consents_self ON public.customer_consents
        USING (subject_uid = current_setting('app.user_id', true))
        WITH CHECK (subject_uid = current_setting('app.user_id', true))
        """
    )
    op.execute(
        """
        CREATE POLICY customer_audit_read ON public.customer_audit_events
        FOR SELECT
        USING (
            subject_uid = current_setting('app.user_id', true)
            OR owner_id = current_setting('app.user_id', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY customer_audit_insert ON public.customer_audit_events
        FOR INSERT
        WITH CHECK (
            actor_uid = current_setting('app.actor_id', true)
            AND (
                subject_uid = current_setting('app.user_id', true)
                OR owner_id = current_setting('app.user_id', true)
            )
        )
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_consents TO app_runtime"
    )
    op.execute(
        "GRANT SELECT, INSERT ON public.customer_audit_events TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.customer_audit_events_id_seq "
        "TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS customer_audit_insert ON public.customer_audit_events")
    op.execute("DROP POLICY IF EXISTS customer_audit_read ON public.customer_audit_events")
    op.execute("DROP POLICY IF EXISTS customer_consents_self ON public.customer_consents")
    op.drop_index("ix_customer_audit_owner_created", table_name="customer_audit_events")
    op.drop_index("ix_customer_audit_subject_created", table_name="customer_audit_events")
    op.drop_table("customer_audit_events")
    op.drop_table("customer_consents")
