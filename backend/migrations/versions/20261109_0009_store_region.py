"""Add customer-searchable shop region."""

import sqlalchemy as sa
from alembic import op

revision = "20261109_0009"
down_revision = "20261109_0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stores", sa.Column("region", sa.String(120)))
    op.add_column(
        "online_orders",
        sa.Column("store_name", sa.String(120), nullable=False, server_default=""),
    )
    op.execute(
        """
        UPDATE public.online_orders AS orders
        SET store_name = stores.store_name
        FROM public.stores AS stores
        WHERE stores.id = orders.owner_id
        """
    )


def downgrade() -> None:
    op.drop_column("online_orders", "store_name")
    op.drop_column("stores", "region")
