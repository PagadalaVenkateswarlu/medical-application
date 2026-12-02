"""Enable database-enforced tenant isolation.

Revision ID: 20261106_0002
Revises: 20261106_0001
"""
from alembic import op

revision = "20261106_0002"
down_revision = "20261106_0001"
branch_labels = None
depends_on = None

TABLES = (
    "stores",
    "privacy_settings",
    "medicines",
    "customers",
    "sales",
    "purchases",
    "workspace_collections",
    "audit_events",
    "privacy_request_log",
)


def upgrade() -> None:
    for table in TABLES:
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY')
        op.execute(f'ALTER TABLE public."{table}" FORCE ROW LEVEL SECURITY')

    op.execute(
        """
        CREATE POLICY stores_tenant_isolation ON public.stores
        USING (
            current_user = 'app_retention'
            OR id = current_setting('app.user_id', true)
        )
        WITH CHECK (
            current_user = 'app_retention'
            OR id = current_setting('app.user_id', true)
        )
        """
    )
    for table in TABLES[1:]:
        if table == "audit_events":
            continue
        op.execute(
            f"""
            CREATE POLICY tenant_isolation ON public."{table}"
            USING (
                current_user = 'app_retention'
                OR owner_id = current_setting('app.user_id', true)
            )
            WITH CHECK (
                current_user = 'app_retention'
                OR owner_id = current_setting('app.user_id', true)
            )
            """
        )
    op.execute(
        """
        CREATE POLICY audit_read ON public.audit_events
        FOR SELECT
        USING (
            current_user = 'app_retention'
            OR owner_id = current_setting('app.user_id', true)
        )
        """
    )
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


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS audit_insert ON public.audit_events")
    op.execute("DROP POLICY IF EXISTS audit_read ON public.audit_events")
    op.execute("DROP POLICY IF EXISTS stores_tenant_isolation ON public.stores")
    for table in TABLES[1:]:
        if table != "audit_events":
            op.execute(f'DROP POLICY IF EXISTS tenant_isolation ON public."{table}"')
    for table in TABLES:
        op.execute(f'ALTER TABLE public."{table}" NO FORCE ROW LEVEL SECURITY')
        op.execute(f'ALTER TABLE public."{table}" DISABLE ROW LEVEL SECURITY')
