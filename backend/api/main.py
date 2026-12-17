"""The HTTP API. Start with: uvicorn --factory api.main:app_from_env"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from izip_engine.db import Database

from .core import ApiError, TokenVerifier
from .routes import router
from .settings import Settings

log = logging.getLogger("izip.api")
MAX_BODY_BYTES = 1_000_000


def problem(status: int, code: str, message: str, details: Any = None) -> JSONResponse:
    error: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        error["details"] = details
    return JSONResponse({"error": error}, status_code=status)


def create_app(settings: Settings, db: Database) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield

    public_docs = settings.environment == "development"
    app = FastAPI(
        title="Izip Marketing Agent API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if public_docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if public_docs else None,
    )
    app.state.settings, app.state.db, app.state.verifier = settings, db, TokenVerifier(settings)

    @app.middleware("http")
    async def guard(request: Request, call_next: Any) -> Any:
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            length = request.headers.get("content-length")
            if length is None and "transfer-encoding" in request.headers:
                return problem(411, "length_required", "Send a Content-Length header.")
            if length and (not length.isdigit() or int(length) > MAX_BODY_BYTES):
                return problem(413, "too_large", "That is too large to send.")
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError) -> JSONResponse:
        return problem(e.status, e.code, e.message)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, e: RequestValidationError) -> JSONResponse:
        details = [{"field": ".".join(str(p) for p in x["loc"][1:]) or "body", "message": x["msg"]} for x in e.errors()]
        first = details[0]
        return problem(422, "validation_error", f"{first['field']}: {first['message']}", details)

    @app.exception_handler(HTTPException)
    async def _http(_: Request, e: HTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(e.status_code, "http_error")
        return problem(e.status_code, code, str(e.detail))

    @app.exception_handler(Exception)
    async def _crash(request: Request, e: Exception) -> JSONResponse:
        log.error("unhandled error on %s %s", request.method, request.url.path, exc_info=e)
        return problem(500, "internal_error", "Something went wrong on our side.")

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready() -> dict[str, str]:
        with db.system() as tx:
            tx.execute("select 1")
        return {"status": "ready"}

    app.include_router(router, prefix="/v1")
    return app


def app_from_env() -> FastAPI:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = Settings()
    return create_app(settings, Database(settings.database_url.get_secret_value()))
