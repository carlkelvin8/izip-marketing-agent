"""Development only: the few Supabase Auth endpoints the web app uses, for machines without Docker.

It listens on 127.0.0.1 and refuses to start outside development. Production uses Supabase Auth."""

import base64
import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import jwt
from fastapi import FastAPI, Header, Response
from fastapi.responses import JSONResponse
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel

ACCESS_SECONDS = 3600
CODE_MINUTES = 60
SEND_EVERY_SECONDS = 60
PASSWORD_MIN, PASSWORD_MAX = 8, 200


class Credentials(BaseModel):
    email: str
    password: str


class RecoverRequest(BaseModel):
    email: str


class VerifyRequest(BaseModel):
    type: str = ""
    email: str = ""
    token: str = ""


class PasswordChange(BaseModel):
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


def create_auth_app(admin_dsn: str, secret: str, issuer: str, outbox: Path | None = None) -> FastAPI:
    if os.environ.get("IZIP_ENVIRONMENT", "development") != "development":
        raise RuntimeError("the local auth server is for development only")
    pool: ConnectionPool[Any] = ConnectionPool(
        admin_dsn, min_size=1, max_size=3, open=True, kwargs={"row_factory": dict_row, "autocommit": True}
    )
    app = FastAPI(docs_url=None, openapi_url=None)

    def caller(authorization: str) -> dict[str, Any] | None:
        try:
            return jwt.decode(
                authorization.removeprefix("Bearer "), secret, algorithms=["HS256"], audience="authenticated"
            )
        except jwt.PyJWTError:
            return None

    def session(user_id: UUID, email: str, session_id: UUID | None = None) -> dict[str, Any]:
        refresh, now, session_id = secrets.token_urlsafe(32), int(time.time()), session_id or uuid4()
        with pool.connection() as conn:
            conn.execute(
                """insert into auth.dev_refresh_tokens (token_hash, user_id, expires_at, session_id)
                   values (%s, %s, now() + interval '30 days', %s)""",
                (_digest(refresh), user_id, session_id),
            )
        claims = {
            "sub": str(user_id),
            "email": email,
            "aud": "authenticated",
            "role": "authenticated",
            "session_id": str(session_id),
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
                    """with used as (delete from auth.dev_refresh_tokens where token_hash = %s and expires_at > now() returning user_id, session_id)
                       select u.id, u.email, used.session_id from used join auth.users u on u.id = used.user_id""",
                    (_digest(body.refresh_token),),
                ).fetchone()
                return (
                    session(row["id"], row["email"], row["session_id"])
                    if row
                    else _refuse(400, "refresh_token_not_found", "Invalid Refresh Token")
                )
            row = conn.execute(
                "select id, email, encrypted_password from auth.users where email = %s", (body.email.strip().lower(),)
            ).fetchone()
        if row and row["encrypted_password"] and _matches(body.password, row["encrypted_password"]):
            return session(row["id"], row["email"])
        return _refuse(400, "invalid_credentials", "Invalid login credentials")

    @app.post("/recover", response_model=None)
    def recover(body: RecoverRequest) -> Any:
        email = body.email.strip().lower()
        with pool.connection() as conn:
            # Like Supabase: one email per user a minute. Unknown emails are never limited, so they look sent.
            row = conn.execute(
                """update auth.users set recovery_sent_at = now()
                   where email = %s
                     and (recovery_sent_at is null or recovery_sent_at <= now() - make_interval(secs => %s))
                   returning id""",
                (email, SEND_EVERY_SECONDS),
            ).fetchone()
            if not row and conn.execute("select 1 from auth.users where email = %s", (email,)).fetchone():
                return _refuse(429, "over_email_send_rate_limit", "Email rate limit exceeded")
            if row:
                code = f"{secrets.randbelow(10**6):06d}"
                conn.execute(
                    """insert into auth.dev_recovery_codes (user_id, code_hash, expires_at)
                       values (%s, %s, now() + make_interval(mins => %s))
                       on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at""",
                    (row["id"], _digest(code), CODE_MINUTES),
                )
                print(f"[dev auth] recovery code for {email}: {code}", flush=True)
                if outbox:
                    with outbox.open("a", encoding="utf-8") as f:
                        f.write(f"{email} {code}\n")
        return {}

    @app.post("/verify", response_model=None)
    def verify(body: VerifyRequest) -> Any:
        email = body.email.strip().lower()
        if body.type == "recovery":
            with pool.connection() as conn:
                row = conn.execute(
                    """with used as (
                           delete from auth.dev_recovery_codes c using auth.users u
                           where u.id = c.user_id and u.email = %s and c.code_hash = %s and c.expires_at > now()
                           returning c.user_id)
                       select id, email from auth.users where id in (select user_id from used)""",
                    (email, _digest(body.token.strip())),
                ).fetchone()
            if row:
                return session(row["id"], row["email"])
        return _refuse(403, "otp_expired", "Email link is invalid or has expired")

    @app.put("/user", response_model=None)
    def change_password(body: PasswordChange, authorization: str = Header(default="")) -> Any:
        claims = caller(authorization)
        if claims is None:
            return _refuse(401, "bad_jwt", "Invalid token")
        if not PASSWORD_MIN <= len(body.password) <= PASSWORD_MAX:
            return _refuse(
                422, "weak_password", f"Password should be between {PASSWORD_MIN} and {PASSWORD_MAX} characters"
            )
        with pool.connection() as conn:
            row = conn.execute(
                "update auth.users set encrypted_password = %s where id = %s returning id, email",
                (_hash(body.password, secrets.token_bytes(16)), claims["sub"]),
            ).fetchone()
        if not row:
            return _refuse(401, "bad_jwt", "Invalid token")
        return {"id": str(row["id"]), "email": row["email"]}

    @app.post("/logout", status_code=204, response_model=None)
    def logout(scope: str = "global", authorization: str = Header(default="")) -> Any:
        claims = caller(authorization)
        if claims is None:
            return _refuse(401, "bad_jwt", "Invalid token")
        with pool.connection() as conn:
            if scope == "others":
                conn.execute(
                    "delete from auth.dev_refresh_tokens where user_id = %s and session_id is distinct from %s::uuid",
                    (claims["sub"], claims.get("session_id")),
                )
            else:
                conn.execute("delete from auth.dev_refresh_tokens where user_id = %s", (claims["sub"],))
        return Response(status_code=204)

    return app


def app_from_env() -> FastAPI:
    outbox = os.environ.get("IZIP_DEV_OUTBOX")
    return create_auth_app(
        os.environ["IZIP_DEV_ADMIN_DSN"],
        os.environ["IZIP_AUTH_JWT_SECRET"],
        os.environ["IZIP_AUTH_ISSUER"],
        Path(outbox) if outbox else None,
    )
