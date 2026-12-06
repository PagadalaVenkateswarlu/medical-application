"""Add customer medication reminders and dose logs."""

import sqlalchemy as sa
from alembic import op

revision = "20261208_0016"
down_revision = "20261207_0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "medication_reminders",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("customer_uid", sa.String(length=128), nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=False),
        sa.Column("medicine_id", sa.BigInteger(), nullable=False),
        sa.Column("medicine_name", sa.String(length=160), nullable=False),
        sa.Column("period", sa.String(length=16), nullable=False),
        sa.Column("scheduled_time", sa.String(length=5), nullable=False),
        sa.Column("quantity_remaining", sa.Integer(), server_default="0", nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "period IN ('morning','afternoon','night')",
            name="ck_medication_reminders_period",
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_medication_reminders_customer",
        "medication_reminders",
        ["customer_uid", "scheduled_time"],
    )
    op.create_table(
        "medication_dose_logs",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("reminder_id", sa.BigInteger(), nullable=False),
        sa.Column("customer_uid", sa.String(length=128), nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["reminder_id"], ["medication_reminders.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_medication_dose_logs_customer_taken",
        "medication_dose_logs",
        ["customer_uid", "taken_at"],
    )
    for table in ("medication_reminders", "medication_dose_logs"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")

    op.execute(
        """
        CREATE POLICY medication_reminders_self ON public.medication_reminders
        USING (customer_uid = current_setting('app.actor_id', true))
        WITH CHECK (customer_uid = current_setting('app.actor_id', true))
        """
    )
    op.execute(
        """
        CREATE POLICY medication_dose_logs_self ON public.medication_dose_logs
        USING (customer_uid = current_setting('app.actor_id', true))
        WITH CHECK (customer_uid = current_setting('app.actor_id', true))
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.medication_reminders TO app_runtime"
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.medication_dose_logs TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.medication_reminders_id_seq, "
        "public.medication_dose_logs_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS medication_dose_logs_self ON public.medication_dose_logs")
    op.execute("DROP POLICY IF EXISTS medication_reminders_self ON public.medication_reminders")
    op.drop_index("ix_medication_dose_logs_customer_taken", table_name="medication_dose_logs")
    op.drop_table("medication_dose_logs")
    op.drop_index("ix_medication_reminders_customer", table_name="medication_reminders")
    op.drop_table("medication_reminders")
