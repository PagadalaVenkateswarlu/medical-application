"""Add public shop profiles and private sourcing request evidence and bills."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261109_0007"
down_revision = "20261109_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stores", sa.Column("store_address", sa.String(600)))
    op.add_column("stores", sa.Column("contact_phone", sa.String(32)))
    op.add_column("stores", sa.Column("contact_email", sa.String(254)))
    op.add_column("online_orders", sa.Column("sourcing_medicine_name", sa.String(160)))
    op.add_column("online_orders", sa.Column("sourcing_quantity", sa.Integer()))
    op.add_column("online_orders", sa.Column("screenshot_data", sa.Text()))
    op.add_column(
        "online_orders",
        sa.Column("bill", postgresql.JSONB(astext_type=sa.Text())),
    )
    op.create_check_constraint(
        "ck_online_orders_sourcing_quantity",
        "online_orders",
        "sourcing_quantity IS NULL OR sourcing_quantity BETWEEN 1 AND 20",
    )


def downgrade() -> None:
    op.drop_constraint("ck_online_orders_sourcing_quantity", "online_orders", type_="check")
    op.drop_column("online_orders", "bill")
    op.drop_column("online_orders", "screenshot_data")
    op.drop_column("online_orders", "sourcing_quantity")
    op.drop_column("online_orders", "sourcing_medicine_name")
    op.drop_column("stores", "contact_email")
    op.drop_column("stores", "contact_phone")
    op.drop_column("stores", "store_address")
