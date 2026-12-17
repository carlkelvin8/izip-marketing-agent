"""A portable, real Postgres for development and tests (no Docker needed)."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "supabase" / "migrations"
BOOTSTRAP = Path(__file__).with_name("bootstrap.sql")


@dataclass
class LocalPostgres:
    server: Any
    admin_dsn: str
    app_dsn: str

    def stop(self) -> None:
        self.server.cleanup()


def apply_migrations(admin_dsn: str) -> list[str]:
    """Apply migrations that have not run yet, each in its own transaction."""
    applied: list[str] = []
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        conn.execute("create table if not exists public.dev_migrations (name text primary key)")
        done = {row[0] for row in conn.execute("select name from public.dev_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8").encode())
                conn.execute("insert into public.dev_migrations values (%s)", (path.name,))
            applied.append(path.name)
    return applied


def start_local_postgres(data_dir: Path, database: str = "izip") -> LocalPostgres:
    import pixeltable_pgserver as pgserver

    server = pgserver.get_server(data_dir, cleanup_mode="stop")
    root_dsn = server.get_uri()
    with psycopg.connect(root_dsn, autocommit=True) as conn:
        if not conn.execute("select 1 from pg_database where datname = %s", (database,)).fetchone():
            conn.execute(sql.SQL("create database {}").format(sql.Identifier(database)))
    admin_dsn = make_conninfo(root_dsn, dbname=database)
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        conn.execute(BOOTSTRAP.read_text(encoding="utf-8").encode())
    apply_migrations(admin_dsn)
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        conn.execute("alter role izip_app login")
    return LocalPostgres(server, admin_dsn, make_conninfo(admin_dsn, user="izip_app"))
