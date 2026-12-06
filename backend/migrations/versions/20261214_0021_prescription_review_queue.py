"""Add extracted prescription review metadata and decision fields."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261214_0021"
down_revision = "20261213_0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("online_orders", sa.Column("family_profile_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_online_orders_family_profile",
        "online_orders",
        "family_profiles",
        ["family_profile_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column("prescription_scans", sa.Column("extracted_medicines", postgresql.JSONB(), nullable=True))
    op.add_column("prescription_scans", sa.Column("confidence_summary", postgresql.JSONB(), nullable=True))
    op.add_column("prescription_scans", sa.Column("allergy_flags", postgresql.JSONB(), nullable=True))
    op.add_column("prescription_scans", sa.Column("interaction_flags", postgresql.JSONB(), nullable=True))
    op.add_column("prescription_scans", sa.Column("stock_flags", postgresql.JSONB(), nullable=True))
    op.add_column("prescription_scans", sa.Column("review_decision", sa.String(length=24), nullable=True))
    op.add_column("prescription_scans", sa.Column("reviewed_by", sa.String(length=128), nullable=True))


def downgrade() -> None:
    op.drop_constraint("fk_online_orders_family_profile", "online_orders", type_="foreignkey")
    op.drop_column("online_orders", "family_profile_id")
    op.drop_column("prescription_scans", "reviewed_by")
    op.drop_column("prescription_scans", "review_decision")
    op.drop_column("prescription_scans", "stock_flags")
    op.drop_column("prescription_scans", "interaction_flags")
    op.drop_column("prescription_scans", "allergy_flags")
    op.drop_column("prescription_scans", "confidence_summary")
    op.drop_column("prescription_scans", "extracted_medicines")
