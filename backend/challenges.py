from __future__ import annotations

import calendar
from datetime import date

from fastapi import APIRouter, HTTPException, Query, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from db import connect

MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"  # "YYYY-MM"

SCHEMA = """
CREATE TABLE IF NOT EXISTS challenges (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE challenges ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT '';
-- What is measured at the start and end of a month, e.g. "Max pull-ups".
ALTER TABLE challenges ADD COLUMN IF NOT EXISTS measure TEXT NOT NULL DEFAULT '';
ALTER TABLE challenges DROP COLUMN IF EXISTS start_date;
ALTER TABLE challenges DROP COLUMN IF EXISTS weeks;

-- A challenge assigned to a month. Title/goal/unit are copied so editing the
-- template never alters a month. `days` is sparse: {"2027-01-05": {"done": true, "note": "5 reps"}}.
CREATE TABLE IF NOT EXISTS challenge_assignments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    challenge_id BIGINT REFERENCES challenges(id) ON DELETE SET NULL,
    month DATE NOT NULL,
    title TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE challenge_assignments ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT '';
ALTER TABLE challenge_assignments ADD COLUMN IF NOT EXISTS measure TEXT NOT NULL DEFAULT '';
ALTER TABLE challenge_assignments ADD COLUMN IF NOT EXISTS start_value TEXT;
ALTER TABLE challenge_assignments ADD COLUMN IF NOT EXISTS end_value TEXT;
-- start/end began as numbers; they are free text now.
ALTER TABLE challenge_assignments ALTER COLUMN start_value TYPE TEXT USING start_value::text;
ALTER TABLE challenge_assignments ALTER COLUMN end_value TYPE TEXT USING end_value::text;
ALTER TABLE challenge_assignments ADD COLUMN IF NOT EXISTS days JSONB NOT NULL DEFAULT '{}';
ALTER TABLE challenge_assignments DROP COLUMN IF EXISTS weeks;
CREATE INDEX IF NOT EXISTS idx_challenge_assignments_month ON challenge_assignments(month);
"""


def init_db() -> None:
    with connect() as connection:
        connection.execute(SCHEMA)


class ChallengeIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    goal: str = Field(default="", max_length=1000)
    unit: str = Field(default="", max_length=30)
    measure: str = Field(default="", max_length=60)


class AssignIn(BaseModel):
    challengeId: int
    month: str = Field(pattern=MONTH_PATTERN)


class StateIn(BaseModel):
    start: str | None = Field(default=None, max_length=200)
    end: str | None = Field(default=None, max_length=200)


class DayIn(BaseModel):
    done: bool = False
    note: str = Field(default="", max_length=300)


router = APIRouter(tags=["challenges"])


def clean_title(title: str) -> str:
    title = title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Challenge title is required.")
    return title


def challenge_payload(row: dict) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "goal": row["goal"],
        "unit": row["unit"],
        "measure": row["measure"],
    }


ASSIGN_COLUMNS = (
    "id, challenge_id, month, title, goal, unit, measure, start_value, end_value, days"
)


def assignment_payload(row: dict) -> dict:
    days = row["days"]
    month = row["month"]
    return {
        "id": row["id"],
        "challengeId": row["challenge_id"],
        "month": month.strftime("%Y-%m"),
        "title": row["title"],
        "goal": row["goal"],
        "unit": row["unit"],
        "measure": row["measure"],
        "startValue": row["start_value"],
        "endValue": row["end_value"],
        "days": days,
        "progress": {
            "done": sum(1 for d in days.values() if d.get("done")),
            "total": calendar.monthrange(month.year, month.month)[1]
        },
    }


# --- assignments (declared before /challenges/{id}) ---------------------------


@router.get("/challenges/assignments")
def list_assignments(month: str = Query(pattern=MONTH_PATTERN)) -> dict:
    with connect() as connection:
        rows = connection.execute(
            f"SELECT {ASSIGN_COLUMNS} FROM challenge_assignments "
            "WHERE month = %s ORDER BY id",
            (f"{month}-01",),
        ).fetchall()
    return {"month": month, "entries": [assignment_payload(row) for row in rows]}


@router.post("/challenges/assignments", status_code=201)
def assign_challenge(body: AssignIn) -> dict:
    with connect() as connection:
        challenge = connection.execute(
            "SELECT id, title, goal, unit, measure FROM challenges WHERE id = %s", (body.challengeId,)
        ).fetchone()
        if challenge is None:
            raise HTTPException(status_code=404, detail="Challenge not found.")
        row = connection.execute(
            "INSERT INTO challenge_assignments (challenge_id, month, title, goal, unit, measure) "
            f"VALUES (%s, %s, %s, %s, %s, %s) RETURNING {ASSIGN_COLUMNS}",
            (
                challenge["id"],
                f"{body.month}-01",
                challenge["title"],
                challenge["goal"],
                challenge["unit"],
                challenge["measure"],
            ),
        ).fetchone()
    return assignment_payload(row)


@router.put("/challenges/assignments/{assignment_id}/days/{day}")
def set_day(assignment_id: int, day: date, body: DayIn) -> dict:
    """Set a day's done flag and note (an empty entry clears the day)."""
    with connect() as connection:
        row = connection.execute(
            f"SELECT {ASSIGN_COLUMNS} FROM challenge_assignments WHERE id = %s FOR UPDATE",
            (assignment_id,),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Assignment not found.")
        if (day.year, day.month) != (row["month"].year, row["month"].month):
            raise HTTPException(status_code=422, detail="Day is outside the assigned month.")
        key = day.isoformat()
        note = body.note.strip()
        if body.done or note:
            row["days"][key] = {"done": body.done, "note": note}
        else:
            row["days"].pop(key, None)
        connection.execute(
            "UPDATE challenge_assignments SET days = %s WHERE id = %s",
            (Jsonb(row["days"]), assignment_id),
        )
    return assignment_payload(row)


@router.put("/challenges/assignments/{assignment_id}/state")
def set_state(assignment_id: int, body: StateIn) -> dict:
    """Set the start/end measurement for the month (null clears one)."""
    with connect() as connection:
        row = connection.execute(
            "UPDATE challenge_assignments SET start_value = %s, end_value = %s "
            f"WHERE id = %s RETURNING {ASSIGN_COLUMNS}",
            ((body.start or "").strip() or None, (body.end or "").strip() or None, assignment_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Assignment not found.")
    return assignment_payload(row)


@router.delete("/challenges/assignments/{assignment_id}", status_code=204)
def delete_assignment(assignment_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute(
            "DELETE FROM challenge_assignments WHERE id = %s", (assignment_id,)
        )
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Assignment not found.")
    return Response(status_code=204)


# --- challenge templates ------------------------------------------------------


@router.get("/challenges")
def list_challenges() -> list[dict]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT id, title, goal, unit, measure FROM challenges ORDER BY lower(title), id"
        ).fetchall()
    return [challenge_payload(row) for row in rows]


@router.post("/challenges", status_code=201)
def create_challenge(body: ChallengeIn) -> dict:
    title = clean_title(body.title)
    with connect() as connection:
        row = connection.execute(
            "INSERT INTO challenges (title, goal, unit, measure) VALUES (%s, %s, %s, %s) "
            "RETURNING id, title, goal, unit, measure",
            (title, body.goal.strip(), body.unit.strip(), body.measure.strip()),
        ).fetchone()
    return challenge_payload(row)


@router.put("/challenges/{challenge_id}")
def update_challenge(challenge_id: int, body: ChallengeIn) -> dict:
    title = clean_title(body.title)
    with connect() as connection:
        row = connection.execute(
            "UPDATE challenges SET title = %s, goal = %s, unit = %s, measure = %s WHERE id = %s "
            "RETURNING id, title, goal, unit, measure",
            (title, body.goal.strip(), body.unit.strip(), body.measure.strip(), challenge_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Challenge not found.")
    return challenge_payload(row)


@router.delete("/challenges/{challenge_id}", status_code=204)
def delete_challenge(challenge_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM challenges WHERE id = %s", (challenge_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Challenge not found.")
    return Response(status_code=204)
