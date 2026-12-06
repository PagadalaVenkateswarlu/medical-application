"""Add feature-flagged advanced care, family, caregiver, and insight tables."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261211_0018"
down_revision = "20261209_0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tables = [
        ("family_profiles", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("subject_uid", sa.String(128), nullable=False),
            sa.Column("name", sa.String(100), nullable=False),
            sa.Column("allergies", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
            sa.Column("conditions", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
            sa.Column("current_medicines", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
        ("health_readings", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("subject_uid", sa.String(128), nullable=False),
            sa.Column("reading_type", sa.String(32), nullable=False),
            sa.Column("value", postgresql.JSONB(), nullable=False),
            sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
        ("medicine_cabinet_items", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("subject_uid", sa.String(128), nullable=False),
            sa.Column("medicine_name", sa.String(160), nullable=False),
            sa.Column("strength", sa.String(80)),
            sa.Column("expiry_date", sa.String(10), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
        ("emergency_cards", [
            sa.Column("subject_uid", sa.String(128), nullable=False),
            sa.Column("fields", postgresql.JSONB(), nullable=False),
            sa.Column("visible_fields", postgresql.JSONB(), nullable=False),
            sa.Column("share_expires_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
        ("caregiver_invites", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("patient_uid", sa.String(128), nullable=False),
            sa.Column("caregiver_uid", sa.String(128), nullable=False),
            sa.Column("status", sa.String(16), server_default="invited", nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("accepted_at", sa.DateTime(timezone=True)),
            sa.Column("revoked_at", sa.DateTime(timezone=True)),
        ]),
        ("store_owner_insights", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("owner_id", sa.String(128), nullable=False),
            sa.Column("payload", postgresql.JSONB(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
        ("optional_extra_requests", [
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column("subject_uid", sa.String(128), nullable=False),
            sa.Column("extra_type", sa.String(64), nullable=False),
            sa.Column("payload", postgresql.JSONB(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        ]),
    ]
    for table_name, columns in tables:
        constraints = []
        if table_name == "emergency_cards":
            constraints.append(sa.PrimaryKeyConstraint("subject_uid"))
        elif table_name == "caregiver_invites":
            constraints.append(sa.PrimaryKeyConstraint("id"))
            constraints.append(sa.CheckConstraint("status IN ('invited','accepted','revoked')", name="ck_caregiver_invites_status"))
        elif table_name == "family_profiles":
            constraints.append(sa.PrimaryKeyConstraint("id"))
        elif table_name == "health_readings":
            constraints.append(sa.PrimaryKeyConstraint("id"))
        elif table_name == "medicine_cabinet_items":
            constraints.append(sa.PrimaryKeyConstraint("id"))
        elif table_name == "store_owner_insights":
            constraints.append(sa.PrimaryKeyConstraint("id"))
            constraints.append(sa.ForeignKeyConstraint(["owner_id"], ["stores.id"], ondelete="CASCADE"))
        elif table_name == "optional_extra_requests":
            constraints.append(sa.PrimaryKeyConstraint("id"))
        op.create_table(table_name, *columns, *constraints)

    subject_tables = (
        "family_profiles",
        "health_readings",
        "medicine_cabinet_items",
        "emergency_cards",
        "caregiver_invites",
        "optional_extra_requests",
    )
    for table in subject_tables:
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        subject_column = "patient_uid" if table == "caregiver_invites" else "subject_uid"
        if table == "caregiver_invites":
            policy = (
                f"CREATE POLICY {table}_subject ON public.{table} "
                f"USING (patient_uid = current_setting('app.actor_id', true) "
                f"OR caregiver_uid = current_setting('app.actor_id', true)) "
                f"WITH CHECK (patient_uid = current_setting('app.actor_id', true))"
            )
        else:
            policy = (
                f"CREATE POLICY {table}_subject ON public.{table} "
                f"USING ({subject_column} = current_setting('app.actor_id', true)) "
                f"WITH CHECK ({subject_column} = current_setting('app.actor_id', true))"
            )
        op.execute(policy)
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON public.{table} TO app_runtime")
    op.execute(
        "ALTER TABLE public.store_owner_insights ENABLE ROW LEVEL SECURITY"
    )
    op.execute("ALTER TABLE public.store_owner_insights FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY store_owner_insights_owner ON public.store_owner_insights
        USING (owner_id = current_setting('app.user_id', true))
        WITH CHECK (owner_id = current_setting('app.user_id', true))
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_owner_insights TO app_runtime"
    )
    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE public.family_profiles_id_seq, "
        "public.health_readings_id_seq, public.medicine_cabinet_items_id_seq, "
        "public.caregiver_invites_id_seq, public.store_owner_insights_id_seq, "
        "public.optional_extra_requests_id_seq TO app_runtime"
    )


def downgrade() -> None:
    for table in (
        "optional_extra_requests",
        "store_owner_insights",
        "caregiver_invites",
        "emergency_cards",
        "medicine_cabinet_items",
        "health_readings",
        "family_profiles",
    ):
        op.execute(f"DROP POLICY IF EXISTS {table}_subject ON public.{table}")
        if table == "store_owner_insights":
            op.execute("DROP POLICY IF EXISTS store_owner_insights_owner ON public.store_owner_insights")
        op.drop_table(table)
