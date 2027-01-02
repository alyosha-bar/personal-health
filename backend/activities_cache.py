from __future__ import annotations

from datetime import date

from psycopg.types.json import Jsonb

from db import connect

# One row per closed day, holding that day's activities (possibly an empty list).
# Unlike steps, an empty day is a real answer here, so it is cached too.
SCHEMA = """
CREATE TABLE IF NOT EXISTS activity_days (
    calendar_date DATE PRIMARY KEY,
    payload JSONB NOT NULL
);
"""


def init_db() -> None:
    with connect() as connection:
        connection.execute(SCHEMA)


def load(start: date, end: date) -> dict[str, list[dict]]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT calendar_date, payload FROM activity_days "
            "WHERE calendar_date BETWEEN %s AND %s",
            (start, end),
        ).fetchall()
    return {row["calendar_date"].isoformat(): row["payload"] for row in rows}


def store(days: dict[str, list[dict]]) -> None:
    if not days:
        return
    with connect() as connection:
        with connection.cursor() as cursor:
            cursor.executemany(
                "INSERT INTO activity_days (calendar_date, payload) VALUES (%s, %s) "
                "ON CONFLICT (calendar_date) DO UPDATE SET payload = EXCLUDED.payload",
                [(day, Jsonb(items)) for day, items in days.items()],
            )
