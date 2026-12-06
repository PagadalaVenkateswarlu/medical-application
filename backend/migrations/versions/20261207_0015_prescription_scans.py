"""Add consent-gated encrypted prescription scans and review metadata."""

import sqlalchemy as sa
from alembic import op

revision = "20261207_0015"
down_revision = "20261206_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "prescription_scans",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=False),
        sa.Column("customer_uid", sa.String(length=128), nullable=False),
        sa.Column("order_id", sa.BigInteger(), nullable=True),
        sa.Column("review_status", sa.String(length=24), server_default="scanned", nullable=False),
        sa.Column("media_type", sa.String(length=32), nullable=False),
        sa.Column("encryption_key_version", sa.String(length=64), nullable=False),
        sa.Column("encrypted_image", sa.LargeBinary(), nullable=True),
        sa.Column("encrypted_order_items", sa.LargeBinary(), nullable=True),
        sa.Column("encrypted_bill", sa.LargeBinary(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("uploaded_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "review_status IN ('scanned','submitted','in_review','reviewed','rejected','expired','deleted')",
            name="ck_prescription_scans_review_status",
        ),
        sa.CheckConstraint(
            "media_type IN ('image/jpeg','image/png','image/webp')",
            name="ck_prescription_scans_media_type",
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["order_id"], ["online_orders.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("order_id", name="uq_prescription_scans_order_id"),
    )
    op.create_index(
        "ix_prescription_scans_owner_status",
        "prescription_scans",
        ["owner_id", "review_status"],
    )
    op.create_index("ix_prescription_scans_expires", "prescription_scans", ["expires_at"])
    op.execute(
        "ALTER TABLE public.prescription_scans ENABLE ROW LEVEL SECURITY"
    )
    op.execute(
        "ALTER TABLE public.prescription_scans FORCE ROW LEVEL SECURITY"
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_customer_read
        ON public.prescription_scans FOR SELECT
        USING (
            customer_uid = current_setting('app.actor_id', true)
            OR customer_uid = current_setting('app.user_id', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_owner_read
        ON public.prescription_scans FOR SELECT
        USING (
            owner_id = current_setting('app.user_id', true)
            AND order_id IS NOT NULL
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_customer_insert
        ON public.prescription_scans FOR INSERT
        WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND EXISTS (
                SELECT 1 FROM public.customer_consents consent
                WHERE consent.subject_uid = current_setting('app.user_id', true)
                  AND consent.purpose = 'prescription_scan'
                  AND consent.consented = true
            )
            AND EXISTS (
                SELECT 1 FROM public.stores
                WHERE id = owner_id AND public_storefront_enabled = true
            )
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_customer_submit
        ON public.prescription_scans FOR UPDATE
        USING (
            customer_uid = current_setting('app.actor_id', true)
            AND order_id IS NULL
            AND review_status = 'scanned'
        )
        WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND order_id IS NOT NULL
            AND review_status = 'submitted'
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_customer_revoke
        ON public.prescription_scans FOR UPDATE
        USING (
            customer_uid = current_setting('app.actor_id', true)
            AND order_id IS NOT NULL
            AND review_status IN ('submitted','in_review')
        )
        WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND order_id IS NOT NULL
            AND review_status = 'deleted'
            AND encrypted_image IS NULL
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_owner_update
        ON public.prescription_scans FOR UPDATE
        USING (owner_id = current_setting('app.user_id', true) AND order_id IS NOT NULL)
        WITH CHECK (owner_id = current_setting('app.user_id', true) AND order_id IS NOT NULL)
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_customer_delete
        ON public.prescription_scans FOR DELETE
        USING (
            (customer_uid = current_setting('app.actor_id', true)
             OR customer_uid = current_setting('app.user_id', true))
            AND order_id IS NULL
        )
        """
    )
    op.execute(
        """
        CREATE POLICY prescription_scans_retention
        ON public.prescription_scans FOR ALL TO app_retention
        USING (expires_at <= now())
        WITH CHECK (expires_at <= now())
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.prescription_scans TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.prescription_scans_id_seq TO app_runtime"
    )
    op.execute(
        "GRANT SELECT, UPDATE, DELETE ON public.prescription_scans TO app_retention"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS prescription_scans_retention ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_customer_delete ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_owner_update ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_customer_revoke ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_customer_submit ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_customer_insert ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_owner_read ON public.prescription_scans")
    op.execute("DROP POLICY IF EXISTS prescription_scans_customer_read ON public.prescription_scans")
    op.drop_index("ix_prescription_scans_expires", table_name="prescription_scans")
    op.drop_index("ix_prescription_scans_owner_status", table_name="prescription_scans")
    op.drop_table("prescription_scans")
