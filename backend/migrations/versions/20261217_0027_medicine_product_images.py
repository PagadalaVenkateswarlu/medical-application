"""Add owner-managed medicine product image references."""

import sqlalchemy as sa
from alembic import op

revision = "20261217_0027"
down_revision = "20261216_0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "medicines",
        sa.Column("image_object_name", sa.String(length=512), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("medicines", "image_object_name")
