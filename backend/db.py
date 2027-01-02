from __future__ import annotations

import os
import threading
from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg_pool import ConnectionPool
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

DEFAULT_URL = "postgresql://health:health@localhost:5432/health"


def database_url() -> str:
    return os.environ.get("DATABASE_URL", DEFAULT_URL)


_pool: ConnectionPool | None = None
_pool_lock = threading.Lock()


def _get_pool() -> ConnectionPool:
    # Opening a fresh Postgres connection (TCP + TLS + auth) on every request is
    # the slow part against a remote database, so connections are reused.
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = ConnectionPool(
                database_url(),
                min_size=1,
                max_size=8,
                kwargs={"row_factory": dict_row},
                check=ConnectionPool.check_connection,
                open=True,
            )
            _pool.wait(timeout=30)
        return _pool


def close_pool() -> None:
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.close()
            _pool = None


@contextmanager
def connect() -> Iterator[psycopg.Connection]:
    """Borrow a pooled connection; commits on success, rolls back on error."""
    with _get_pool().connection() as connection:
        yield connection
