from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

DEFAULT_URL = "postgresql://health:health@localhost:5432/health"


def database_url() -> str:
    return os.environ.get("DATABASE_URL", DEFAULT_URL)


@contextmanager
def connect() -> Iterator[psycopg.Connection]:
    """Open a connection; commits on success, rolls back on error."""
    with psycopg.connect(database_url(), row_factory=dict_row) as connection:
        yield connection
