"""Starts the whole backend locally with one command and no Docker: python -m dev.run

Database (kept in backend/.pgdata), local auth, API and worker. Ctrl+C stops everything."""

import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

from .localdb import start_local_postgres

BACKEND = Path(__file__).resolve().parents[1]
DATA = BACKEND / ".pgdata"
AUTH_PORT, API_PORT = 9999, 8000


def local_secret() -> str:
    """Signs local sessions only. Kept between restarts so people stay signed in."""
    path = DATA / "dev-jwt-secret"
    if not path.exists():
        path.write_text(secrets.token_urlsafe(48), encoding="utf-8")
    return path.read_text(encoding="utf-8").strip()


def main() -> None:
    DATA.mkdir(exist_ok=True)
    server = start_local_postgres(DATA / "db")
    env = {
        "IZIP_LLM_PROVIDER": "simulated",
        **os.environ,
        "IZIP_ENVIRONMENT": "development",
        "IZIP_DATABASE_URL": server.app_dsn,
        "IZIP_DEV_ADMIN_DSN": server.admin_dsn,
        "IZIP_AUTH_ISSUER": f"http://127.0.0.1:{AUTH_PORT}",
        "IZIP_AUTH_JWT_SECRET": local_secret(),
        "IZIP_DEV_OUTBOX": str(DATA / "outbox.txt"),
    }
    uvicorn = [sys.executable, "-m", "uvicorn", "--factory", "--host", "127.0.0.1", "--port"]
    children = [
        subprocess.Popen(args, cwd=BACKEND, env=env)  # noqa: S603 - fixed commands
        for args in (
            [*uvicorn, str(AUTH_PORT), "dev.auth_server:app_from_env"],
            [*uvicorn, str(API_PORT), "api.main:app_from_env"],
            [sys.executable, "-m", "worker.main"],
        )
    ]
    print(f"API http://127.0.0.1:{API_PORT}/docs  AI provider: {env['IZIP_LLM_PROVIDER']}", flush=True)
    try:
        while all(child.poll() is None for child in children):
            time.sleep(1)
        print("One of the processes stopped, shutting down.", flush=True)
    except KeyboardInterrupt:
        pass
    finally:
        for child in children:
            child.terminate()
        for child in children:
            child.wait(timeout=15)
        server.stop()


if __name__ == "__main__":
    main()
