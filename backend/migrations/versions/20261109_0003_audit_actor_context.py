"""Allow tenant audit entries to record the authenticated staff actor."""

from alembic import op

revision = "20261109_0003"
down_revision = "20261106_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DROP POLICY audit_insert ON public.audit_events")
    op.execute(
        """
        CREATE POLICY audit_insert ON public.audit_events
        FOR INSERT
        WITH CHECK (
            current_user = 'app_retention'
            OR (
                owner_id = current_setting('app.user_id', true)
                AND actor_id = current_setting('app.actor_id', true)
            )
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY audit_insert ON public.audit_events")
    op.execute(
        """
        CREATE POLICY audit_insert ON public.audit_events
        FOR INSERT
        WITH CHECK (
            current_user = 'app_retention'
            OR (
                owner_id = current_setting('app.user_id', true)
                AND actor_id = current_setting('app.user_id', true)
            )
        )
        """
    )
