"""Add consent-gated medical report capture and confirmed explanations."""

import sqlalchemy as sa
from alembic import op

revision = "20261209_0017"
down_revision = "20261208_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "reports",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("subject_uid", sa.String(length=128), nullable=False),
        sa.Column("owner_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=24), server_default="captured", nullable=False),
        sa.Column("report_date", sa.String(length=32)),
        sa.Column("lab_name", sa.String(length=160)),
        sa.Column("report_type", sa.String(length=160)),
        sa.Column("patient_name_encrypted", sa.LargeBinary()),
        sa.Column("encryption_key_version", sa.String(length=64)),
        sa.Column("summary", sa.Text()),
        sa.Column("consent_notice_version", sa.String(length=40), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_reports_subject_created", "reports", ["subject_uid", "created_at"])
    op.create_index("ix_reports_owner_status", "reports", ["owner_id", "status"])
    op.create_table(
        "report_pages",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("page_number", sa.Integer(), nullable=False),
        sa.Column("media_type", sa.String(length=32), nullable=False),
        sa.Column("encryption_key_version", sa.String(length=64), nullable=False),
        sa.Column("encrypted_original", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["report_id"], ["reports.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_report_pages_report", "report_pages", ["report_id", "page_number"])
    op.create_table(
        "report_sections",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.String(length=160)),
        sa.ForeignKeyConstraint(["report_id"], ["reports.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_report_sections_report", "report_sections", ["report_id"])
    op.create_table(
        "report_tests",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("report_id", sa.BigInteger(), nullable=False),
        sa.Column("section_id", sa.BigInteger(), nullable=True),
        sa.Column("name", sa.String(length=160)),
        sa.Column("value", sa.String(length=80)),
        sa.Column("unit", sa.String(length=40)),
        sa.Column("reference_range", sa.String(length=160)),
        sa.Column("flag_printed_on_report", sa.String(length=40)),
        sa.Column("confidence", sa.Numeric(3, 2), server_default="0", nullable=False),
        sa.Column("status", sa.String(length=16)),
        sa.Column("what_it_measures", sa.Text()),
        sa.Column("outside_range", sa.Text()),
        sa.Column("ask_the_doctor", sa.Text()),
        sa.Column("critical", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.ForeignKeyConstraint(["report_id"], ["reports.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["section_id"], ["report_sections.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_report_tests_report", "report_tests", ["report_id"])
    op.create_index("ix_report_tests_name", "report_tests", ["name"])

    for table in ("reports", "report_pages", "report_sections", "report_tests"):
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY reports_subject ON public.reports
        USING (subject_uid = current_setting('app.actor_id', true))
        WITH CHECK (subject_uid = current_setting('app.actor_id', true))
        """
    )
    for table in ("report_pages", "report_sections", "report_tests"):
        op.execute(
            f"""
            CREATE POLICY {table}_subject ON public.{table}
            USING (
                EXISTS (
                    SELECT 1 FROM public.reports report
                    WHERE report.id = {table}.report_id
                      AND report.subject_uid = current_setting('app.actor_id', true)
                )
            )
            WITH CHECK (
                EXISTS (
                    SELECT 1 FROM public.reports report
                    WHERE report.id = {table}.report_id
                      AND report.subject_uid = current_setting('app.actor_id', true)
                )
            )
            """
        )
    for table in ("reports", "report_pages", "report_sections", "report_tests"):
        op.execute(
            f"GRANT SELECT, INSERT, UPDATE, DELETE ON public.{table} TO app_runtime"
        )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.reports_id_seq, "
        "public.report_pages_id_seq, public.report_sections_id_seq, "
        "public.report_tests_id_seq TO app_runtime"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS report_tests_subject ON public.report_tests")
    op.execute("DROP POLICY IF EXISTS report_sections_subject ON public.report_sections")
    op.execute("DROP POLICY IF EXISTS report_pages_subject ON public.report_pages")
    op.execute("DROP POLICY IF EXISTS reports_subject ON public.reports")
    op.drop_index("ix_report_tests_name", table_name="report_tests")
    op.drop_index("ix_report_tests_report", table_name="report_tests")
    op.drop_table("report_tests")
    op.drop_index("ix_report_sections_report", table_name="report_sections")
    op.drop_table("report_sections")
    op.drop_index("ix_report_pages_report", table_name="report_pages")
    op.drop_table("report_pages")
    op.drop_index("ix_reports_owner_status", table_name="reports")
    op.drop_index("ix_reports_subject_created", table_name="reports")
    op.drop_table("reports")
