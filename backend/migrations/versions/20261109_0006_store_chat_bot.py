"""Enable automated assistant replies in customer store chats."""

from alembic import op

revision = "20261109_0006"
down_revision = "20261109_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_store_chat_sender", "store_chat_messages", type_="check")
    op.create_check_constraint(
        "ck_store_chat_sender",
        "store_chat_messages",
        "sender IN ('customer', 'owner', 'bot')",
    )
    op.execute(
        """
        DROP POLICY store_chat_messages_customer_insert
        ON public.store_chat_messages
        """
    )
    op.execute(
        """
        CREATE POLICY store_chat_messages_customer_insert
        ON public.store_chat_messages
        FOR INSERT WITH CHECK (
            customer_uid = current_setting('app.actor_id', true)
            AND sender IN ('customer', 'bot')
            AND EXISTS (
                SELECT 1 FROM public.stores
                WHERE id = owner_id AND public_storefront_enabled = true
            )
        )
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP POLICY store_chat_messages_customer_insert
        ON public.store_chat_messages
        """
    )
    op.execute(
        """
        UPDATE public.store_chat_messages
        SET sender = 'owner'
        WHERE sender = 'bot'
        """
    )
    op.drop_constraint("ck_store_chat_sender", "store_chat_messages", type_="check")
    op.create_check_constraint(
        "ck_store_chat_sender",
        "store_chat_messages",
        "sender IN ('customer', 'owner')",
    )
    op.execute(
        """
        CREATE POLICY store_chat_messages_customer_insert
        ON public.store_chat_messages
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
