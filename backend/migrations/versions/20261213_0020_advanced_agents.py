"""Add RAG sources, agent metrics and kill switches."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261213_0020"
down_revision = "20261212_0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rag_sources",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("owner_id", sa.String(128)),
        sa.Column("source_type", sa.String(32), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("version", sa.String(40), nullable=False),
        sa.Column("source_date", sa.String(32), nullable=False),
        sa.Column("verified", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rag_sources_type_version", "rag_sources", ["source_type", "version"])
    op.create_table(
        "rag_chunks",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("source_id", sa.BigInteger(), nullable=False),
        sa.Column("section", sa.String(200), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["rag_sources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rag_chunks_source", "rag_chunks", ["source_id"])
    op.create_table(
        "agent_metrics",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("agent_name", sa.String(64), nullable=False),
        sa.Column("metric_name", sa.String(64), nullable=False),
        sa.Column("metric_value", sa.Float(), nullable=False),
        sa.Column("trace_id", sa.String(32)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_agent_metrics_name_created", "agent_metrics", ["agent_name", "created_at"])
    op.create_table(
        "agent_kill_switches",
        sa.Column("agent_name", sa.String(64), nullable=False),
        sa.Column("disabled", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("agent_name"),
    )

    op.execute("ALTER TABLE public.rag_sources ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.rag_sources FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY rag_sources_owner
        ON public.rag_sources
        USING (owner_id IS NULL OR owner_id = current_setting('app.user_id', true))
        WITH CHECK (owner_id = current_setting('app.user_id', true))
        """
    )
    op.execute("ALTER TABLE public.rag_chunks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.rag_chunks FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY rag_chunks_owner
        ON public.rag_chunks
        USING (
            EXISTS (
                SELECT 1 FROM public.rag_sources source
                WHERE source.id = rag_chunks.source_id
                  AND (source.owner_id IS NULL OR source.owner_id = current_setting('app.user_id', true))
            )
        )
        WITH CHECK (
            EXISTS (
                SELECT 1 FROM public.rag_sources source
                WHERE source.id = rag_chunks.source_id
                  AND source.owner_id = current_setting('app.user_id', true)
            )
        )
        """
    )
    for table in ("agent_metrics", "agent_kill_switches"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {table}_subject
            ON public.{table}
            USING (true)
            WITH CHECK (true)
            """
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON public.{table} TO app_runtime")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.rag_sources TO app_runtime")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.rag_chunks TO app_runtime")
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.rag_sources_id_seq, "
        "public.rag_chunks_id_seq, public.agent_metrics_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS agent_kill_switches_subject ON public.agent_kill_switches")
    op.execute("DROP POLICY IF EXISTS agent_metrics_subject ON public.agent_metrics")
    op.execute("DROP POLICY IF EXISTS rag_chunks_owner ON public.rag_chunks")
    op.execute("DROP POLICY IF EXISTS rag_sources_owner ON public.rag_sources")
    op.drop_table("agent_kill_switches")
    op.drop_index("ix_agent_metrics_name_created", table_name="agent_metrics")
    op.drop_table("agent_metrics")
    op.drop_index("ix_rag_chunks_source", table_name="rag_chunks")
    op.drop_table("rag_chunks")
    op.drop_index("ix_rag_sources_type_version", table_name="rag_sources")
    op.drop_table("rag_sources")
