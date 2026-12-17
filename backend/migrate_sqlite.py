"""One-off: copy data from the old SQLite files in data/ into Postgres."""
import json
import sqlite3
from pathlib import Path

from psycopg.types.json import Jsonb

import food
import steps_cache
from db import connect

DATA = Path(__file__).resolve().parent / "data"


def main() -> None:
    food.init_db()
    steps_cache.init_db()
    with connect() as pg:
        if (DATA / "food.db").exists():
            src = sqlite3.connect(DATA / "food.db")
            src.row_factory = sqlite3.Row
            for r in src.execute("SELECT * FROM foods ORDER BY id"):
                pg.execute(
                    "INSERT INTO foods (id, name, calories, protein, category) "
                    "OVERRIDING SYSTEM VALUE VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                    (r["id"], r["name"], r["calories"], r["protein"], r["category"]),
                )
            for r in src.execute("SELECT * FROM diary_entries ORDER BY id"):
                pg.execute(
                    "INSERT INTO diary_entries (id, entry_date, name, calories, protein, food_id) "
                    "OVERRIDING SYSTEM VALUE VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                    (r["id"], r["entry_date"], r["name"], r["calories"], r["protein"], r["food_id"]),
                )
            for t in ("foods", "diary_entries"):
                pg.execute(
                    f"SELECT setval(pg_get_serial_sequence('{t}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {t}), 1), (SELECT COUNT(*) > 0 FROM {t}))"
                )
        if (DATA / "steps.db").exists():
            src = sqlite3.connect(DATA / "steps.db")
            for day, payload in src.execute(
                "SELECT calendar_date, payload FROM step_days WHERE payload IS NOT NULL"
            ):
                pg.execute(
                    "INSERT INTO step_days (calendar_date, payload) VALUES (%s,%s) "
                    "ON CONFLICT DO NOTHING",
                    (day, Jsonb(json.loads(payload))),
                )
    print("done")


if __name__ == "__main__":
    main()
