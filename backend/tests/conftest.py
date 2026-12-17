"""Shared fixtures. Every test runs against a real Postgres server, as the same
unprivileged role the application uses, so row level security is really exercised."""

import uuid
from collections.abc import Iterator

import psycopg
import pytest

from dev.localdb import start_local_postgres
from izip_engine.db import Database


@pytest.fixture(scope="session")
def pg(tmp_path_factory: pytest.TempPathFactory) -> Iterator[dict[str, str]]:
    server = start_local_postgres(tmp_path_factory.mktemp("pgdata"), database="izip_test")
    yield {"admin": server.admin_dsn, "app": server.app_dsn}
    server.stop()


@pytest.fixture(scope="session")
def admin(pg: dict[str, str]) -> Iterator[psycopg.Connection]:
    """Superuser connection: only for arranging data and checking what is really stored."""
    with psycopg.connect(pg["admin"], autocommit=True, row_factory=psycopg.rows.dict_row) as conn:
        yield conn


@pytest.fixture(scope="session")
def db(pg: dict[str, str]) -> Iterator[Database]:
    database = Database(pg["app"], max_size=8)
    yield database
    database.close()


@pytest.fixture
def make_user(admin: psycopg.Connection):
    def _make(email: str | None = None) -> uuid.UUID:
        uid = uuid.uuid4()
        admin.execute("insert into auth.users (id, email) values (%s, %s)", (uid, email or f"{uid}@example.test"))
        return uid

    return _make


@pytest.fixture
def make_org(db: Database, make_user):
    def _make(owner: uuid.UUID | None = None, name: str = "Test Cafe") -> tuple[uuid.UUID, uuid.UUID]:
        owner = owner or make_user()
        with db.as_user(owner) as tx:
            org = tx.execute("select app.create_organization(%s, 'Asia/Manila') as id", (name,)).fetchone()["id"]
        return org, owner

    return _make


@pytest.fixture
def add_member(admin: psycopg.Connection, make_user):
    def _add(org: uuid.UUID, role: str) -> uuid.UUID:
        uid = make_user()
        admin.execute("insert into app.memberships (org_id, user_id, role) values (%s, %s, %s)", (org, uid, role))
        return uid

    return _add


@pytest.fixture(autouse=True)
def _empty_queue(request: pytest.FixtureRequest):
    """Queue claims are global, so leftovers from one test must not reach the next."""
    uses_db = {"admin", "db"} & set(request.fixturenames)
    conn = request.getfixturevalue("admin") if uses_db else None
    yield
    if conn:
        conn.execute("delete from app.jobs")
        conn.execute("update app.schedules set enabled = false")
        conn.execute("update app.platform_settings set halted = false")
