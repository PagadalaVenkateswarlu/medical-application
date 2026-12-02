"""Add public store coordinates for opt-in nearby discovery."""

import sqlalchemy as sa
from alembic import op

revision = "20261109_0010"
down_revision = "20261109_0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stores", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("stores", sa.Column("longitude", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_stores_location_pair",
        "stores",
        "(latitude IS NULL AND longitude IS NULL) OR "
        "(latitude IS NOT NULL AND longitude IS NOT NULL)",
    )
    op.create_check_constraint(
        "ck_stores_latitude_bounds",
        "stores",
        "latitude IS NULL OR latitude BETWEEN -90 AND 90",
    )
    op.create_check_constraint(
        "ck_stores_longitude_bounds",
        "stores",
        "longitude IS NULL OR longitude BETWEEN -180 AND 180",
    )


def downgrade() -> None:
    op.drop_constraint("ck_stores_longitude_bounds", "stores", type_="check")
    op.drop_constraint("ck_stores_latitude_bounds", "stores", type_="check")
    op.drop_constraint("ck_stores_location_pair", "stores", type_="check")
    op.drop_column("stores", "longitude")
    op.drop_column("stores", "latitude")
