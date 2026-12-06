"""Add privacy-minimized customer AI chat history."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261215_0022"
down_revision = "20261214_0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ai_chat_history",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(128), nullable=False),
        sa.Column("store_id", sa.String(128), nullable=False),
        sa.Column("reply", sa.Text(), nullable=False),
        sa.Column("why", sa.Text(), nullable=False),
        sa.Column("product_ids", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("emergency_stop", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_ai_chat_history_subject_created",
        "ai_chat_history",
        ["subject_uid", "created_at"],
    )
    op.execute("ALTER TABLE public.ai_chat_history ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.ai_chat_history FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY ai_chat_history_self ON public.ai_chat_history
        USING (subject_uid = current_setting('app.actor_id', true))
        WITH CHECK (subject_uid = current_setting('app.actor_id', true))
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_chat_history TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.ai_chat_history_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS ai_chat_history_self ON public.ai_chat_history")
    op.drop_index("ix_ai_chat_history_subject_created", table_name="ai_chat_history")
    op.drop_table("ai_chat_history")
