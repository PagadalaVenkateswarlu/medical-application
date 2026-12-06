"""Agent platform runs, durable workflows, MCP tool audit and approvals."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261212_0019"
down_revision = "20261211_0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent_runs",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(128), nullable=False),
        sa.Column("session_id", sa.String(64), nullable=False),
        sa.Column("agent_name", sa.String(64), nullable=False),
        sa.Column("status", sa.String(24), server_default="running", nullable=False),
        sa.Column("route", sa.String(64), nullable=False),
        sa.Column("trace_id", sa.String(32), nullable=False),
        sa.Column("span_id", sa.String(16), nullable=False),
        sa.Column("model_name", sa.String(64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_agent_runs_subject_created", "agent_runs", ["subject_uid", "started_at"])
    op.create_index("ix_agent_runs_status", "agent_runs", ["status"])
    op.create_table(
        "agent_workflows",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(128), nullable=False),
        sa.Column("run_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(24), server_default="awaiting_approval", nullable=False),
        sa.Column("plan", postgresql.JSONB(), nullable=False),
        sa.Column("estimated_total", sa.Numeric(12, 2), server_default="0", nullable=False),
        sa.Column("customer_approved_at", sa.DateTime(timezone=True)),
        sa.Column("pharmacist_approved_at", sa.DateTime(timezone=True)),
        sa.Column("approver_uid", sa.String(128)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["run_id"], ["agent_runs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_agent_workflows_subject_status", "agent_workflows", ["subject_uid", "status"])
    op.create_table(
        "agent_tool_audit",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(128), nullable=False),
        sa.Column("run_id", sa.BigInteger()),
        sa.Column("agent_name", sa.String(64), nullable=False),
        sa.Column("mcp_server", sa.String(64), nullable=False),
        sa.Column("tool_name", sa.String(64), nullable=False),
        sa.Column("permission_tier", sa.Integer(), nullable=False),
        sa.Column("input_payload", postgresql.JSONB(), nullable=False),
        sa.Column("output_payload", postgresql.JSONB(), nullable=False),
        sa.Column("approver_uid", sa.String(128)),
        sa.Column("trace_id", sa.String(32)),
        sa.Column("success", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["run_id"], ["agent_runs.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_agent_tool_audit_subject_created", "agent_tool_audit", ["subject_uid", "created_at"])
    op.create_index("ix_agent_tool_audit_run", "agent_tool_audit", ["run_id"])

    for table in ("agent_runs", "agent_workflows", "agent_tool_audit"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {table}_subject ON public.{table}
            USING (subject_uid = current_setting('app.actor_id', true))
            WITH CHECK (subject_uid = current_setting('app.actor_id', true))
            """
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON public.{table} TO app_runtime")
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.agent_runs_id_seq, "
        "public.agent_workflows_id_seq, public.agent_tool_audit_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS agent_tool_audit_subject ON public.agent_tool_audit")
    op.execute("DROP POLICY IF EXISTS agent_workflows_subject ON public.agent_workflows")
    op.execute("DROP POLICY IF EXISTS agent_runs_subject ON public.agent_runs")
    op.drop_index("ix_agent_tool_audit_run", table_name="agent_tool_audit")
    op.drop_index("ix_agent_tool_audit_subject_created", table_name="agent_tool_audit")
    op.drop_table("agent_tool_audit")
    op.drop_index("ix_agent_workflows_subject_status", table_name="agent_workflows")
    op.drop_table("agent_workflows")
    op.drop_index("ix_agent_runs_status", table_name="agent_runs")
    op.drop_index("ix_agent_runs_subject_created", table_name="agent_runs")
    op.drop_table("agent_runs")
