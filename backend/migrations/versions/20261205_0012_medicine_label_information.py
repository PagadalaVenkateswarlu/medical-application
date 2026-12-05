"""Store pharmacist-reviewed manufacturer label summaries."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261205_0012"
down_revision = "20261205_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "medicines",
        sa.Column("label_information", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("medicines", "label_information")
