from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from typing import Iterator

DB_PATH = Path(__file__).resolve().parent / "data" / "steps.db"

# Only days Garmin actually returned are stored. An empty reply can be transient
# (or just mean the range reached into the future), so absence is never cached.
SCHEMA = """
CREATE TABLE IF NOT EXISTS step_days (
    calendar_date TEXT PRIMARY KEY,
    payload TEXT
);
"""


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()


def init_db() -> None:
    with connect() as connection:
        connection.executescript(SCHEMA)
        # Earlier versions cached "no data" markers; drop them.
        connection.execute("DELETE FROM step_days WHERE payload IS NULL")


def load(start: date, end: date) -> dict[str, dict]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT calendar_date, payload FROM step_days "
            "WHERE calendar_date BETWEEN ? AND ? AND payload IS NOT NULL",
            (start.isoformat(), end.isoformat()),
        ).fetchall()
    return {day: json.loads(payload) for day, payload in rows}


def store(days: dict[str, dict]) -> None:
    if not days:
        return
    with connect() as connection:
        connection.executemany(
            "INSERT OR REPLACE INTO step_days (calendar_date, payload) VALUES (?, ?)",
            [(day, json.dumps(entry)) for day, entry in days.items()],
        )
