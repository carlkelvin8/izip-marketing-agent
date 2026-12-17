"""Database access with the tenant context built in.

There is no way to get a connection without saying who it is for:
  as_user(user_id)  - a signed in person; RLS applies their memberships and role
  as_agent(org_id)  - the worker acting for exactly one organization
  system()          - queue plumbing only; can call a few functions, can read no tenant table
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from uuid import UUID

from psycopg import Connection
from psycopg.rows import DictRow, dict_row
from psycopg_pool import ConnectionPool

Tx = Connection[DictRow]


class Database:
    def __init__(self, dsn: str, max_size: int = 10) -> None:
        self._pool: ConnectionPool[Any] = ConnectionPool(
            dsn,
            min_size=1,
            max_size=max_size,
            open=True,
            timeout=10,
            # Transaction poolers such as Supavisor cannot keep prepared statements.
            kwargs={"row_factory": dict_row, "prepare_threshold": None},
        )

    def close(self) -> None:
        self._pool.close()

    @contextmanager
    def _tx(self, role: str, setting: str | None = None, value: str = "") -> Iterator[Tx]:
        with self._pool.connection() as conn, conn.transaction():
            # Both are transaction local, so a pooled connection never carries a tenant over.
            conn.execute("select set_config('role', %s, true)", (role,))
            if setting:
                conn.execute("select set_config(%s, %s, true)", (setting, value))
            yield conn

    @contextmanager
    def as_user(self, user_id: UUID) -> Iterator[Tx]:
        with self._tx("izip_user", "app.user_id", str(user_id)) as tx:
            yield tx

    @contextmanager
    def as_agent(self, org_id: UUID) -> Iterator[Tx]:
        with self._tx("izip_agent", "app.org_id", str(org_id)) as tx:
            yield tx

    @contextmanager
    def system(self) -> Iterator[Tx]:
        with self._tx("izip_system") as tx:
            yield tx
