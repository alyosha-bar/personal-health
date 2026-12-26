"""Copy data from the local Postgres (DATABASE_URL) to production (PROD_DATABASE_URL).

    uv run python transfer_to_prod.py            # add rows missing in prod, keep existing ones
    uv run python transfer_to_prod.py --replace  # wipe prod tables first, then copy everything
    uv run python transfer_to_prod.py --dry-run  # show counts only, change nothing
"""
from __future__ import annotations

import argparse
import os
import sys

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

import food
import steps_cache

load_dotenv()

# Parents before children so foreign keys resolve.
TABLES = ("foods", "diary_entries", "step_days")


def host(url: str) -> str:
    return psycopg.conninfo.conninfo_to_dict(url).get("host", "?")


def counts(conn: psycopg.Connection) -> dict[str, int]:
    return {
        t: conn.execute(f"SELECT COUNT(*) AS n FROM {t}").fetchone()["n"] for t in TABLES
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--replace", action="store_true", help="wipe prod tables first")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    local_url = os.environ.get("DATABASE_URL")
    prod_url = os.environ.get("PROD_DATABASE_URL")
    if not local_url or not prod_url:
        print("Both DATABASE_URL and PROD_DATABASE_URL must be set in .env")
        return 1
    if local_url == prod_url:
        print("DATABASE_URL and PROD_DATABASE_URL are identical; refusing to run.")
        return 1

    with psycopg.connect(local_url, row_factory=dict_row) as src, psycopg.connect(
        prod_url, row_factory=dict_row
    ) as dst:
        # Make sure the prod schema exists.
        dst.execute(food.SCHEMA)
        dst.execute(steps_cache.SCHEMA)
        dst.commit()

        print(f"source: {host(local_url)}  {counts(src)}")
        print(f"target: {host(prod_url)}  {counts(dst)}")
        if args.dry_run:
            return 0

        if args.replace:
            dst.execute("TRUNCATE diary_entries, foods, step_days")

        for row in src.execute("SELECT * FROM foods ORDER BY id"):
            dst.execute(
                "INSERT INTO foods (id, name, calories, protein, category, created_at) "
                "OVERRIDING SYSTEM VALUE VALUES (%(id)s, %(name)s, %(calories)s, "
                "%(protein)s, %(category)s, %(created_at)s) ON CONFLICT (id) DO NOTHING",
                row,
            )
        for row in src.execute("SELECT * FROM diary_entries ORDER BY id"):
            dst.execute(
                "INSERT INTO diary_entries (id, entry_date, name, calories, protein, "
                "food_id, created_at) OVERRIDING SYSTEM VALUE VALUES (%(id)s, "
                "%(entry_date)s, %(name)s, %(calories)s, %(protein)s, %(food_id)s, "
                "%(created_at)s) ON CONFLICT (id) DO NOTHING",
                row,
            )
        for row in src.execute("SELECT * FROM step_days"):
            dst.execute(
                "INSERT INTO step_days (calendar_date, payload) VALUES (%s, %s) "
                "ON CONFLICT (calendar_date) DO NOTHING",
                (row["calendar_date"], Jsonb(row["payload"])),
            )

        # Identity sequences don't advance on explicit ids; move them past the max.
        for t in ("foods", "diary_entries"):
            dst.execute(
                f"SELECT setval(pg_get_serial_sequence('{t}', 'id'), "
                f"COALESCE((SELECT MAX(id) FROM {t}), 1), (SELECT COUNT(*) > 0 FROM {t}))"
            )
        dst.commit()
        print(f"done:   {host(prod_url)}  {counts(dst)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
