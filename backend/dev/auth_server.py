"""Development only: the few Supabase Auth endpoints the web app uses, for machines without Docker.

It listens on 127.0.0.1 and refuses to start outside development. Production uses Supabase Auth."""

import base64
import hashlib
import hmac
import os
import secrets
import time
from typing import Any
from uuid import UUID

import jwt
from fastapi import FastAPI, Header, Response
from fastapi.responses import JSONResponse
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel

ACCESS_SECONDS = 3600


class Credentials(BaseModel):
    email: str
    password: str


class TokenRequest(BaseModel):
    email: str = ""
    password: str = ""
    refresh_token: str = ""


def _hash(password: str, salt: bytes) -> str:
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return base64.b64encode(salt + key).decode()


def _matches(password: str, stored: str) -> bool:
    return hmac.compare_digest(_hash(password, base64.b64decode(stored)[:16]), stored)


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _refuse(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": status, "error_code": code, "msg": message}, status_code=status)


def create_auth_app(admin_dsn: str, secret: str, issuer: str) -> FastAPI:
    if os.environ.get("IZIP_ENVIRONMENT", "development") != "development":
        raise RuntimeError("the local auth server is for development only")
    pool: ConnectionPool[Any] = ConnectionPool(
        admin_dsn, min_size=1, max_size=3, open=True, kwargs={"row_factory": dict_row, "autocommit": True}
    )
    app = FastAPI(docs_url=None, openapi_url=None)

    def session(user_id: UUID, email: str) -> dict[str, Any]:
        refresh, now = secrets.token_urlsafe(32), int(time.time())
        with pool.connection() as conn:
            conn.execute(
                "insert into auth.dev_refresh_tokens values (%s, %s, now() + interval '30 days')",
                (_digest(refresh), user_id),
            )
        claims = {
            "sub": str(user_id),
            "email": email,
            "aud": "authenticated",
            "role": "authenticated",
            "iss": issuer,
            "iat": now,
            "exp": now + ACCESS_SECONDS,
            "is_anonymous": False,
        }
        return {
            "access_token": jwt.encode(claims, secret, algorithm="HS256"),
            "token_type": "bearer",
            "expires_in": ACCESS_SECONDS,
            "refresh_token": refresh,
            "user": {"id": str(user_id), "email": email},
        }

    @app.post("/signup", response_model=None)
    def signup(body: Credentials) -> Any:
        email = body.email.strip().lower()
        if "@" not in email:
            return _refuse(422, "validation_failed", "Enter a valid email address")
        if len(body.password) < 8:
            return _refuse(422, "weak_password", "Password should be at least 8 characters")
        try:
            with pool.connection() as conn:
                row = conn.execute(
                    "insert into auth.users (email, encrypted_password) values (%s, %s) returning id",
                    (email, _hash(body.password, secrets.token_bytes(16))),
                ).fetchone()
        except UniqueViolation:
            return _refuse(422, "user_already_exists", "User already registered")
        return session(row["id"], email)

    @app.post("/token", response_model=None)
    def token(body: TokenRequest, grant_type: str) -> Any:
        with pool.connection() as conn:
            if grant_type == "refresh_token":
                row = conn.execute(
                    """with used as (delete from auth.dev_refresh_tokens where token_hash = %s and expires_at > now() returning user_id)
                       select u.id, u.email from used join auth.users u on u.id = used.user_id""",
                    (_digest(body.refresh_token),),
                ).fetchone()
                return (
                    session(row["id"], row["email"])
                    if row
                    else _refuse(400, "refresh_token_not_found", "Invalid Refresh Token")
                )
            row = conn.execute(
                "select id, email, encrypted_password from auth.users where email = %s", (body.email.strip().lower(),)
            ).fetchone()
        if row and row["encrypted_password"] and _matches(body.password, row["encrypted_password"]):
            return session(row["id"], row["email"])
        return _refuse(400, "invalid_credentials", "Invalid login credentials")

    @app.post("/logout", status_code=204, response_model=None)
    def logout(authorization: str = Header(default="")) -> Any:
        try:
            claims = jwt.decode(
                authorization.removeprefix("Bearer "), secret, algorithms=["HS256"], audience="authenticated"
            )
        except jwt.PyJWTError:
            return _refuse(401, "bad_jwt", "Invalid token")
        with pool.connection() as conn:
            conn.execute("delete from auth.dev_refresh_tokens where user_id = %s", (claims["sub"],))
        return Response(status_code=204)

    return app


def app_from_env() -> FastAPI:
    return create_auth_app(
        os.environ["IZIP_DEV_ADMIN_DSN"], os.environ["IZIP_AUTH_JWT_SECRET"], os.environ["IZIP_AUTH_ISSUER"]
    )
