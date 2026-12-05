"""Add owner-configurable staff section permissions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261205_0013"
down_revision = "20261205_0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "staff_invitations",
        sa.Column(
            "permissions",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("""'["inventory","sales"]'::jsonb"""),
        ),
    )
    op.create_check_constraint(
        "ck_staff_invitations_permissions",
        "staff_invitations",
        "jsonb_typeof(permissions) = 'array' "
        "AND permissions <@ '[\"inventory\", \"sales\"]'::jsonb",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_staff_invitations_permissions",
        "staff_invitations",
        type_="check",
    )
    op.drop_column("staff_invitations", "permissions")
