"""Add encrypted, consent-gated medicine cabinet photos."""

import sqlalchemy as sa
from alembic import op

revision = "20261216_0026"
down_revision = "20261207_0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "medicine_cabinet_photos",
        sa.Column("item_id", sa.BigInteger(), nullable=False),
        sa.Column("subject_uid", sa.String(length=128), nullable=False),
        sa.Column("media_type", sa.String(length=32), nullable=False),
        sa.Column("encryption_key_version", sa.String(length=64), nullable=False),
        sa.Column("encrypted_image", sa.LargeBinary(), nullable=False),
        sa.Column(
            "uploaded_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["item_id"],
            ["medicine_cabinet_items.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("item_id"),
    )
    op.create_index(
        "ix_medicine_cabinet_photos_subject",
        "medicine_cabinet_photos",
        ["subject_uid"],
    )
    op.execute(
        "ALTER TABLE public.medicine_cabinet_photos ENABLE ROW LEVEL SECURITY"
    )
    op.execute(
        "ALTER TABLE public.medicine_cabinet_photos FORCE ROW LEVEL SECURITY"
    )
    op.execute(
        """
        CREATE POLICY medicine_cabinet_photos_self
        ON public.medicine_cabinet_photos
        USING (subject_uid = current_setting('app.actor_id', true))
        WITH CHECK (subject_uid = current_setting('app.actor_id', true))
        """
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE "
        "ON public.medicine_cabinet_photos TO app_runtime"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS medicine_cabinet_photos_self "
        "ON public.medicine_cabinet_photos"
    )
    op.drop_index(
        "ix_medicine_cabinet_photos_subject",
        table_name="medicine_cabinet_photos",
    )
    op.drop_table("medicine_cabinet_photos")
