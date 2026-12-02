"""Add customer order requests, public listings, and availability messaging."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261109_0005"
down_revision = "20261109_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "stores",
        sa.Column(
            "public_storefront_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column("stores", sa.Column("notification_email", sa.String(254)))
    op.add_column(
        "medicines",
        sa.Column("public_listed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "medicines",
        sa.Column(
            "prescription_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    op.create_table(
        "online_orders",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("customer_uid", sa.String(128), nullable=False),
        sa.Column("customer_email", sa.String(254), nullable=False),
        sa.Column("customer_name", sa.String(100), nullable=False),
        sa.Column("customer_phone", sa.String(32), nullable=False),
        sa.Column("delivery_address", sa.String(600), nullable=False),
        sa.Column("items", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="requested"),
        sa.Column(
            "requires_pharmacist_review",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("customer_notice_version", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "status IN ('requested', 'reviewing', 'confirmed', 'declined', 'completed')",
            name="ck_online_orders_status",
        ),
    )
    op.create_index("ix_online_orders_owner_created", "online_orders", ["owner_id", "created_at"])
    op.create_index("ix_online_orders_customer_created", "online_orders", ["customer_uid", "created_at"])
    op.create_index("ix_online_orders_owner_status", "online_orders", ["owner_id", "status"])

    op.create_table(
        "store_chat_messages",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("customer_uid", sa.String(128), nullable=False),
        sa.Column("customer_email", sa.String(254), nullable=False),
        sa.Column("thread_id", sa.String(36), nullable=False),
        sa.Column("sender", sa.String(16), nullable=False),
        sa.Column("body", sa.String(1000), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("sender IN ('customer', 'owner')", name="ck_store_chat_sender"),
    )
    op.create_index("ix_store_chat_owner_created", "store_chat_messages", ["owner_id", "created_at"])
    op.create_index("ix_store_chat_thread_created", "store_chat_messages", ["thread_id", "created_at"])
    op.create_index("ix_store_chat_customer_created", "store_chat_messages", ["customer_uid", "created_at"])

    op.execute('ALTER TABLE public."online_orders" ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE public."online_orders" FORCE ROW LEVEL SECURITY')
    op.execute(
        """
        CREATE POLICY online_orders_read ON public.online_orders
        FOR SELECT USING (
            current_user = 'app_retention'
            OR
            owner_id = current_setting('app.user_id', true)
            OR customer_uid = current_setting('app.actor_id', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY online_orders_customer_insert ON public.online_orders
        FOR INSERT WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND EXISTS (
                SELECT 1 FROM public.stores
                WHERE id = owner_id AND public_storefront_enabled = true
            )
        )
        """
    )
    op.execute(
        """
        CREATE POLICY online_orders_owner_update ON public.online_orders
        FOR UPDATE USING (owner_id = current_setting('app.user_id', true))
        WITH CHECK (owner_id = current_setting('app.user_id', true))
        """
    )
    op.execute(
        """
        CREATE POLICY online_orders_retention_delete ON public.online_orders
        FOR DELETE USING (current_user = 'app_retention')
        """
    )

    op.execute('ALTER TABLE public."store_chat_messages" ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE public."store_chat_messages" FORCE ROW LEVEL SECURITY')
    op.execute(
        """
        CREATE POLICY store_chat_messages_read ON public.store_chat_messages
        FOR SELECT USING (
            current_user = 'app_retention'
            OR
            owner_id = current_setting('app.user_id', true)
            OR customer_uid = current_setting('app.actor_id', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY store_chat_messages_retention_delete ON public.store_chat_messages
        FOR DELETE USING (current_user = 'app_retention')
        """
    )
    op.execute(
        """
        CREATE POLICY store_chat_messages_customer_insert ON public.store_chat_messages
        FOR INSERT WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND sender = 'customer'
            AND EXISTS (
                SELECT 1 FROM public.stores
                WHERE id = owner_id AND public_storefront_enabled = true
            )
        )
        """
    )
    op.execute(
        """
        CREATE POLICY store_chat_messages_owner_insert ON public.store_chat_messages
        FOR INSERT WITH CHECK (
            owner_id = current_setting('app.user_id', true)
            AND sender = 'owner'
        )
        """
    )
    op.execute(
        """
        CREATE POLICY stores_public_storefront ON public.stores
        FOR SELECT USING (public_storefront_enabled = true)
        """
    )
    op.execute(
        """
        CREATE POLICY medicines_public_listing ON public.medicines
        FOR SELECT USING (
            public_listed = true
            AND EXISTS (
                SELECT 1 FROM public.stores
                WHERE id = owner_id AND public_storefront_enabled = true
            )
        )
        """
    )
    op.execute("GRANT UPDATE ON public.stores TO app_runtime")
    op.execute("GRANT SELECT, INSERT, UPDATE ON public.online_orders TO app_runtime")
    op.execute("GRANT SELECT, INSERT ON public.store_chat_messages TO app_runtime")
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.online_orders_id_seq, "
        "public.store_chat_messages_id_seq TO app_runtime"
    )
    op.execute("GRANT SELECT, DELETE ON public.online_orders TO app_retention")
    op.execute("GRANT SELECT, DELETE ON public.store_chat_messages TO app_retention")


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS store_chat_messages_retention_delete ON public.store_chat_messages")
    op.execute("DROP POLICY IF EXISTS medicines_public_listing ON public.medicines")
    op.execute("DROP POLICY IF EXISTS stores_public_storefront ON public.stores")
    op.execute("DROP POLICY IF EXISTS store_chat_messages_owner_insert ON public.store_chat_messages")
    op.execute("DROP POLICY IF EXISTS store_chat_messages_customer_insert ON public.store_chat_messages")
    op.execute("DROP POLICY IF EXISTS store_chat_messages_read ON public.store_chat_messages")
    op.execute("DROP POLICY IF EXISTS online_orders_owner_update ON public.online_orders")
    op.execute("DROP POLICY IF EXISTS online_orders_retention_delete ON public.online_orders")
    op.execute("DROP POLICY IF EXISTS online_orders_customer_insert ON public.online_orders")
    op.execute("DROP POLICY IF EXISTS online_orders_read ON public.online_orders")
    op.drop_index("ix_store_chat_customer_created", table_name="store_chat_messages")
    op.drop_index("ix_store_chat_thread_created", table_name="store_chat_messages")
    op.drop_index("ix_store_chat_owner_created", table_name="store_chat_messages")
    op.drop_table("store_chat_messages")
    op.drop_index("ix_online_orders_owner_status", table_name="online_orders")
    op.drop_index("ix_online_orders_customer_created", table_name="online_orders")
    op.drop_index("ix_online_orders_owner_created", table_name="online_orders")
    op.drop_table("online_orders")
    op.drop_column("medicines", "prescription_required")
    op.drop_column("medicines", "public_listed")
    op.drop_column("stores", "notification_email")
    op.drop_column("stores", "public_storefront_enabled")
