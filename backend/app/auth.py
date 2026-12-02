"""Google Identity Platform ID-token verification for API requests."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

import firebase_admin
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth as firebase_auth


logger = logging.getLogger(__name__)
bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    uid: str
    email: str
    name: str | None
    actor_uid: str | None = None
    role: str = "owner"


@lru_cache(maxsize=1)
def _identity_platform_app() -> firebase_admin.App:
    project_id = os.environ.get("GOOGLE_CLOUD_PROJECT")
    if not project_id:
        raise RuntimeError("GOOGLE_CLOUD_PROJECT must be configured.")
    try:
        return firebase_admin.get_app()
    except ValueError:
        return firebase_admin.initialize_app(options={"projectId": project_id})


def get_identity_platform_app() -> firebase_admin.App:
    return _identity_platform_app()


def verify_id_token(token: str) -> dict[str, Any]:
    return firebase_auth.verify_id_token(
        token, app=_identity_platform_app(), check_revoked=True
    )


def _get_authenticated_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in with a verified account.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        claims = verify_id_token(credentials.credentials)
    except (ValueError, firebase_admin.auth.InvalidIdTokenError, firebase_admin.auth.ExpiredIdTokenError) as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired sign-in token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from error
    except firebase_admin.auth.RevokedIdTokenError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign-in session is no longer valid.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from error
    except Exception as error:
        logger.exception("Identity token verification failed.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Identity verification is temporarily unavailable.",
        ) from error

    if claims.get("email_verified") is not True:
        raise HTTPException(status_code=403, detail="Verify your email address before continuing.")
    actor_uid = str(claims["uid"])
    role = claims.get("store_role", "owner")
    if role == "owner":
        store_uid = actor_uid
    elif role == "staff":
        store_uid = claims.get("store_owner_id")
        if not isinstance(store_uid, str) or not store_uid.strip():
            raise HTTPException(status_code=403, detail="Staff account is missing its store assignment.")
    elif role == "customer":
        store_uid = actor_uid
    else:
        raise HTTPException(status_code=403, detail="This account is not authorized for store access.")
    return AuthenticatedUser(
        uid=store_uid,
        email=str(claims.get("email", "")),
        name=claims.get("name"),
        actor_uid=actor_uid,
        role=role,
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> AuthenticatedUser:
    return _get_authenticated_user(credentials)


def get_verified_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> AuthenticatedUser:
    return _get_authenticated_user(credentials)


def get_optional_verified_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> AuthenticatedUser | None:
    if credentials is None:
        return None
    return _get_authenticated_user(credentials)


def require_owner(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> AuthenticatedUser:
    if user.role != "owner":
        raise HTTPException(status_code=403, detail="Only the store owner can access this service.")
    return user


def require_customer(
    user: Annotated[AuthenticatedUser, Depends(get_verified_user)],
) -> AuthenticatedUser:
    if user.role != "customer":
        raise HTTPException(status_code=403, detail="A verified customer account is required.")
    return user
