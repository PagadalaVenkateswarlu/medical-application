"""Match public medicine search and requests to a selected postal region."""

import sqlalchemy as sa
from alembic import op

revision = "20261109_0008"
down_revision = "20261109_0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stores", sa.Column("postal_code", sa.String(12)))
    op.add_column("online_orders", sa.Column("region_postal_code", sa.String(12)))
    op.create_index("ix_stores_postal_code", "stores", ["postal_code"])


def downgrade() -> None:
    op.drop_index("ix_stores_postal_code", table_name="stores")
    op.drop_column("online_orders", "region_postal_code")
    op.drop_column("stores", "postal_code")
