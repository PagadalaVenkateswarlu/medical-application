"""Add owner-managed staff invitations."""

import sqlalchemy as sa
from alembic import op

revision = "20261109_0004"
down_revision = "20261109_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "staff_invitations",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "owner_id",
            sa.String(128),
            sa.ForeignKey("stores.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_by", sa.String(128), nullable=False),
        sa.Column("accepted_by", sa.String(128)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
    )
    op.create_index(
        "ix_staff_invitations_owner_email",
        "staff_invitations",
        ["owner_id", "email"],
    )
    op.create_index(
        "ix_staff_invitations_owner_created",
        "staff_invitations",
        ["owner_id", "created_at"],
    )
    op.execute('ALTER TABLE public."staff_invitations" ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE public."staff_invitations" FORCE ROW LEVEL SECURITY')
    op.execute(
        """
        CREATE POLICY staff_invitation_select ON public.staff_invitations
        FOR SELECT
        USING (
            owner_id = current_setting('app.user_id', true)
            OR token_hash = current_setting('app.invitation_hash', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY staff_invitation_insert ON public.staff_invitations
        FOR INSERT
        WITH CHECK (
            owner_id = current_setting('app.user_id', true)
            AND created_by = current_setting('app.actor_id', true)
        )
        """
    )
    op.execute(
        """
        CREATE POLICY staff_invitation_update ON public.staff_invitations
        FOR UPDATE
        USING (
            owner_id = current_setting('app.user_id', true)
            OR token_hash = current_setting('app.invitation_hash', true)
        )
        WITH CHECK (
            owner_id = current_setting('app.user_id', true)
            OR token_hash = current_setting('app.invitation_hash', true)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS staff_invitation_update ON public.staff_invitations")
    op.execute("DROP POLICY IF EXISTS staff_invitation_insert ON public.staff_invitations")
    op.execute("DROP POLICY IF EXISTS staff_invitation_select ON public.staff_invitations")
    op.drop_index("ix_staff_invitations_owner_created", table_name="staff_invitations")
    op.drop_index("ix_staff_invitations_owner_email", table_name="staff_invitations")
    op.drop_table("staff_invitations")
