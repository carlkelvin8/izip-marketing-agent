"""Pieces shared by every route: errors, authentication, authorization, paging."""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Annotated, Any
from uuid import UUID

import jwt
from fastapi import Depends, Query, Request
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from izip_engine.db import Database, Tx

from .settings import Settings

ROLES = ["viewer", "editor", "manager", "admin", "owner"]


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


class Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid", str_strip_whitespace=True)


def camel(row: Mapping[str, Any]) -> dict[str, Any]:
    """Database row to API object. Nested JSON from the database is already camelCase or plain data."""
    return {to_camel(k): v for k, v in row.items()}


# ---------------------------------------------------------------- authentication
class TokenVerifier:
    def __init__(self, settings: Settings) -> None:
        self._issuer = settings.auth_issuer
        self._secret = settings.auth_jwt_secret.get_secret_value() if settings.auth_jwt_secret else None
        self._jwks = (
            jwt.PyJWKClient(settings.auth_jwks_url, cache_keys=True, timeout=5) if settings.auth_jwks_url else None
        )

    def user_id(self, token: str) -> UUID:
        try:
            # The allowed algorithms come from configuration, never from the token.
            if self._jwks:
                key: Any = self._jwks.get_signing_key_from_jwt(token).key
                algorithms = ["ES256", "RS256", "EdDSA"]
            else:
                key, algorithms = self._secret, ["HS256"]
            claims = jwt.decode(
                token,
                key,
                algorithms=algorithms,
                audience="authenticated",
                issuer=self._issuer,
                options={"require": ["exp", "sub", "aud", "iss"]},
            )
            if claims.get("is_anonymous"):
                raise ValueError("anonymous")
            return UUID(claims["sub"])
        except jwt.PyJWKClientConnectionError as error:
            raise ApiError(
                503, "auth_unavailable", "Sign in could not be checked right now. Please try again."
            ) from error
        except (jwt.PyJWTError, ValueError) as error:
            raise ApiError(401, "unauthenticated", "Please sign in again.") from error


def current_user(request: Request) -> UUID:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise ApiError(401, "unauthenticated", "Please sign in.")
    return request.app.state.verifier.user_id(token)


def database(request: Request) -> Database:
    return request.app.state.db


def app_settings(request: Request) -> Settings:
    return request.app.state.settings


User = Annotated[UUID, Depends(current_user)]
Db = Annotated[Database, Depends(database)]
Config = Annotated[Settings, Depends(app_settings)]


# ---------------------------------------------------------------- authorization
def require(tx: Tx, org_id: UUID, user: UUID, minimum: str = "viewer") -> str:
    """Row level security already hides other tenants. This adds the role and a clear answer."""
    row = tx.execute("select role from app.memberships where org_id = %s and user_id = %s", (org_id, user)).fetchone()
    if row is None:
        raise ApiError(404, "not_found", "That organization was not found.")
    if ROLES.index(row["role"]) < ROLES.index(minimum):
        raise ApiError(403, "forbidden", f"This needs the {minimum} role or higher. You are {row['role']}.")
    return row["role"]


# ---------------------------------------------------------------- paging
@dataclass
class Page:
    page: int
    size: int

    def of(self, tx: Tx, columns: str, source: str, params: tuple[Any, ...], order: str) -> dict[str, Any]:
        """columns, source and order are constants written in this codebase; every value is a parameter."""
        total = tx.execute(f"select count(*) as n from {source}", params).fetchone()  # noqa: S608
        rows = tx.execute(
            f"select {columns} from {source} order by {order} limit %s offset %s",  # noqa: S608
            (*params, self.size, (self.page - 1) * self.size),
        ).fetchall()
        return {
            "data": [camel(r) for r in rows],
            "pagination": {"page": self.page, "pageSize": self.size, "totalItems": total["n"] if total else 0},
        }


def paging(
    page: Annotated[int, Query(ge=1, le=10_000)] = 1, size: Annotated[int, Query(alias="pageSize", ge=1, le=100)] = 25
) -> Page:
    return Page(page, size)


Paging = Annotated[Page, Depends(paging)]


def no_control_characters(value: str) -> str:
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", value):
        raise ValueError("contains control characters; please upload plain text")
    return value
