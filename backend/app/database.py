"""Database connection and request-scoped sessions."""

import os
from collections.abc import Generator
from pathlib import Path

from fastapi import Depends
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.auth import (
    AuthenticatedUser,
    get_current_user,
    require_customer,
    require_platform_admin,
)
from app.feature_flags import require_staging_synthetic_identity

def _read_secret_file(path_variable: str) -> str:
    path = os.environ.get(path_variable)
    if not path:
        raise RuntimeError(f"{path_variable} is required when DATABASE_URL is unset.")
    try:
        value = Path(path).read_text(encoding="utf-8").strip()
    except OSError as error:
        raise RuntimeError(f"Could not read the configured {path_variable}.") from error
    if not value:
        raise RuntimeError(f"The secret configured by {path_variable} is empty.")
    return value


def _configured_database_url() -> str:
    configured_url = os.environ.get("DATABASE_URL")
    if configured_url:
        return configured_url
    required = ("DATABASE_HOST", "DATABASE_NAME")
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        raise RuntimeError(
            "Set DATABASE_URL or provide DATABASE_HOST and DATABASE_NAME."
        )
    return URL.create(
        "postgresql+psycopg",
        username=_read_secret_file("DB_USER_FILE"),
        password=_read_secret_file("DB_PASSWORD_FILE"),
        host=os.environ["DATABASE_HOST"],
        port=int(os.environ.get("DATABASE_PORT", "5432")),
        database=os.environ["DATABASE_NAME"],
    ).render_as_string(hide_password=False)


DATABASE_URL = _configured_database_url()
if not DATABASE_URL.startswith("postgresql+psycopg://"):
    raise RuntimeError("DATABASE_URL must use postgresql+psycopg://.")

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_size=int(os.environ.get("DB_POOL_SIZE", "5")),
    max_overflow=int(os.environ.get("DB_MAX_OVERFLOW", "2")),
    pool_recycle=1800,
    connect_args={"sslmode": os.environ.get("DB_SSLMODE", "prefer")},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    session = SessionLocal()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def get_tenant_db(
    user: AuthenticatedUser = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Session:
    require_staging_synthetic_identity(user)
    user_id = getattr(user, "uid", None)
    if not user_id:
        raise RuntimeError("Tenant database access requires an authenticated user.")
    session.execute(
        text(
            "select set_config('app.user_id', :user_id, true), "
            "set_config('app.actor_id', :actor_id, true)"
        ),
        {"user_id": user_id, "actor_id": user.actor_uid or user_id},
    )
    return session


def get_customer_db(
    user: AuthenticatedUser = Depends(require_customer),
    session: Session = Depends(get_db),
) -> Session:
    require_staging_synthetic_identity(user)
    session.execute(
        text(
            "select set_config('app.user_id', :user_id, true), "
            "set_config('app.actor_id', :actor_id, true)"
        ),
        {"user_id": user.uid, "actor_id": user.actor_uid or user.uid},
    )
    return session


def get_platform_admin_db(
    user: AuthenticatedUser = Depends(require_platform_admin),
    session: Session = Depends(get_db),
) -> Session:
    require_staging_synthetic_identity(user)
    if user.role != "platform_admin":
        raise RuntimeError("Platform administrator database access requires an authenticated admin.")
    session.execute(text("select set_config('app.platform_admin', 'true', true)"))
    return session
