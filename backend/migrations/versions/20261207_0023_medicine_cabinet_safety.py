"""Add medicine cabinet details for fail-closed safety assessment."""

import sqlalchemy as sa
from alembic import op

revision = "20261207_0023"
down_revision = "20261215_0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("medicine_cabinet_items", sa.Column("quantity", sa.Integer(), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("pack_condition", sa.String(16), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("storage_type", sa.String(20), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("batch_number", sa.String(80), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("is_controlled", sa.Boolean(), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("is_injectable", sa.Boolean(), nullable=True))
    op.add_column("medicine_cabinet_items", sa.Column("prescription_required", sa.Boolean(), nullable=True))
    op.create_check_constraint(
        "ck_medicine_cabinet_quantity",
        "medicine_cabinet_items",
        "quantity IS NULL OR quantity > 0",
    )
    op.create_check_constraint(
        "ck_medicine_cabinet_pack_condition",
        "medicine_cabinet_items",
        "pack_condition IS NULL OR pack_condition IN ('sealed','opened')",
    )
    op.create_check_constraint(
        "ck_medicine_cabinet_storage_type",
        "medicine_cabinet_items",
        "storage_type IS NULL OR storage_type IN ('ambient','refrigerated')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_medicine_cabinet_storage_type", "medicine_cabinet_items", type_="check")
    op.drop_constraint("ck_medicine_cabinet_pack_condition", "medicine_cabinet_items", type_="check")
    op.drop_constraint("ck_medicine_cabinet_quantity", "medicine_cabinet_items", type_="check")
    op.drop_column("medicine_cabinet_items", "prescription_required")
    op.drop_column("medicine_cabinet_items", "is_injectable")
    op.drop_column("medicine_cabinet_items", "is_controlled")
    op.drop_column("medicine_cabinet_items", "batch_number")
    op.drop_column("medicine_cabinet_items", "storage_type")
    op.drop_column("medicine_cabinet_items", "pack_condition")
    op.drop_column("medicine_cabinet_items", "quantity")
