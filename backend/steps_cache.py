from __future__ import annotations

from datetime import date

from psycopg.types.json import Jsonb

from db import connect

# Only days Garmin actually returned are stored. An empty reply can be transient
# (or just mean the range reached into the future), so absence is never cached.
SCHEMA = """
CREATE TABLE IF NOT EXISTS step_days (
    calendar_date DATE PRIMARY KEY,
    payload JSONB NOT NULL
);
"""


def init_db() -> None:
    with connect() as connection:
        connection.execute(SCHEMA)


def load(start: date, end: date) -> dict[str, dict]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT calendar_date, payload FROM step_days "
            "WHERE calendar_date BETWEEN %s AND %s",
            (start, end),
        ).fetchall()
    return {row["calendar_date"].isoformat(): row["payload"] for row in rows}


def store(days: dict[str, dict]) -> None:
    if not days:
        return
    with connect() as connection:
        with connection.cursor() as cursor:
            cursor.executemany(
                "INSERT INTO step_days (calendar_date, payload) VALUES (%s, %s) "
                "ON CONFLICT (calendar_date) DO UPDATE SET payload = EXCLUDED.payload",
                [(day, Jsonb(entry)) for day, entry in days.items()],
            )
