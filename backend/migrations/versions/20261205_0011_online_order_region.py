"""Store the region for each customer order."""

import sqlalchemy as sa
from alembic import op

revision = "20261205_0011"
down_revision = "20261109_0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "online_orders",
        sa.Column("region", sa.String(120), nullable=False, server_default=""),
    )


def downgrade() -> None:
    op.drop_column("online_orders", "region")
