from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field

from db import connect

ExerciseType = Literal["warmup", "compound", "isolation"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS exercises (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'compound',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workouts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workout_exercises (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workout_id BIGINT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    exercise_id BIGINT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workout_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    log_date DATE NOT NULL,
    workout_id BIGINT REFERENCES workouts(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workout_logs_date ON workout_logs(log_date);

-- Weekdays a workout is planned for: 0 = Monday ... 6 = Sunday.
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS days SMALLINT[] NOT NULL DEFAULT '{}';
"""


def init_db() -> None:
    with connect() as connection:
        connection.execute(SCHEMA)


class ExerciseIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: ExerciseType = "compound"


class WorkoutIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    exercise_ids: list[int] = Field(default_factory=list)
    days: list[Annotated[int, Field(ge=0, le=6)]] = Field(default_factory=list)


class LogIn(BaseModel):
    date: date
    workout_id: int
    completed: bool = False


class LogPatch(BaseModel):
    completed: bool


router = APIRouter(tags=["workouts"])


def exercise_payload(row: dict) -> dict:
    return {"id": row["id"], "name": row["name"], "type": row["type"]}


def log_payload(row: dict) -> dict:
    return {
        "id": row["id"],
        "date": row["log_date"].isoformat(),
        "name": row["name"],
        "workoutId": row["workout_id"],
        "completed": row["completed"],
    }


def load_workouts(connection, workout_id: int | None = None) -> list[dict]:
    where = "WHERE w.id = %s" if workout_id is not None else ""
    params = (workout_id,) if workout_id is not None else ()
    rows = connection.execute(
        "SELECT w.id AS workout_id, w.name AS workout_name, w.days AS workout_days, "
        "e.id AS exercise_id, e.name AS exercise_name, e.type AS exercise_type "
        "FROM workouts w "
        "LEFT JOIN workout_exercises we ON we.workout_id = w.id "
        "LEFT JOIN exercises e ON e.id = we.exercise_id "
        f"{where} ORDER BY lower(w.name), w.id, we.position",
        params,
    ).fetchall()
    workouts: dict[int, dict] = {}
    for row in rows:
        workout = workouts.setdefault(
            row["workout_id"],
            {
                "id": row["workout_id"],
                "name": row["workout_name"],
                "days": sorted(row["workout_days"] or []),
                "exercises": [],
            },
        )
        if row["exercise_id"] is not None:
            workout["exercises"].append(
                {
                    "id": row["exercise_id"],
                    "name": row["exercise_name"],
                    "type": row["exercise_type"],
                }
            )
    return list(workouts.values())


def clean_name(name: str, label: str) -> str:
    name = name.strip()
    if not name:
        raise HTTPException(status_code=422, detail=f"{label} name is required.")
    return name


def replace_exercises(connection, workout_id: int, exercise_ids: list[int]) -> None:
    unique_ids = set(exercise_ids)
    if unique_ids:
        found = connection.execute(
            "SELECT id FROM exercises WHERE id = ANY(%s)", (list(unique_ids),)
        ).fetchall()
        if len(found) != len(unique_ids):
            raise HTTPException(status_code=404, detail="Exercise not found.")
    connection.execute("DELETE FROM workout_exercises WHERE workout_id = %s", (workout_id,))
    for position, exercise_id in enumerate(exercise_ids):
        connection.execute(
            "INSERT INTO workout_exercises (workout_id, exercise_id, position) "
            "VALUES (%s, %s, %s)",
            (workout_id, exercise_id, position),
        )


# --- exercise library -------------------------------------------------------


@router.get("/exercises")
def list_exercises() -> list[dict]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT id, name, type FROM exercises ORDER BY lower(name)"
        ).fetchall()
    return [exercise_payload(row) for row in rows]


@router.post("/exercises", status_code=201)
def create_exercise(payload: ExerciseIn) -> dict:
    name = clean_name(payload.name, "Exercise")
    with connect() as connection:
        exercise_id = connection.execute(
            "INSERT INTO exercises (name, type) VALUES (%s, %s) RETURNING id",
            (name, payload.type),
        ).fetchone()["id"]
    return {"id": exercise_id, "name": name, "type": payload.type}


@router.delete("/exercises/{exercise_id}", status_code=204)
def delete_exercise(exercise_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM exercises WHERE id = %s", (exercise_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Exercise not found.")
    return Response(status_code=204)


# --- diary (declared before /workouts/{id} so "diary" isn't read as an id) ---


@router.get("/workouts/diary")
def get_workout_diary(diary_date: date | None = Query(default=None, alias="date")) -> dict:
    day = (diary_date or date.today()).isoformat()
    with connect() as connection:
        rows = connection.execute(
            "SELECT id, log_date, name, workout_id, completed "
            "FROM workout_logs WHERE log_date = %s ORDER BY id",
            (day,),
        ).fetchall()
    return {"date": day, "entries": [log_payload(row) for row in rows]}


@router.post("/workouts/diary", status_code=201)
def add_workout_log(payload: LogIn) -> dict:
    with connect() as connection:
        workout = connection.execute(
            "SELECT id, name FROM workouts WHERE id = %s", (payload.workout_id,)
        ).fetchone()
        if workout is None:
            raise HTTPException(status_code=404, detail="Workout not found.")
        row = connection.execute(
            "INSERT INTO workout_logs (log_date, workout_id, name, completed) "
            "VALUES (%s, %s, %s, %s) "
            "RETURNING id, log_date, name, workout_id, completed",
            (payload.date, workout["id"], workout["name"], payload.completed),
        ).fetchone()
    return log_payload(row)


@router.patch("/workouts/diary/{log_id}")
def update_workout_log(log_id: int, payload: LogPatch) -> dict:
    with connect() as connection:
        row = connection.execute(
            "UPDATE workout_logs SET completed = %s WHERE id = %s "
            "RETURNING id, log_date, name, workout_id, completed",
            (payload.completed, log_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    return log_payload(row)


@router.delete("/workouts/diary/{log_id}", status_code=204)
def delete_workout_log(log_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM workout_logs WHERE id = %s", (log_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    return Response(status_code=204)


# --- plans -------------------------------------------------------------------


@router.get("/workouts")
def list_workouts() -> list[dict]:
    with connect() as connection:
        return load_workouts(connection)


@router.post("/workouts", status_code=201)
def create_workout(payload: WorkoutIn) -> dict:
    name = clean_name(payload.name, "Workout")
    with connect() as connection:
        workout_id = connection.execute(
            "INSERT INTO workouts (name, days) VALUES (%s, %s) RETURNING id",
            (name, sorted(set(payload.days))),
        ).fetchone()["id"]
        replace_exercises(connection, workout_id, payload.exercise_ids)
        return load_workouts(connection, workout_id)[0]


@router.put("/workouts/{workout_id}")
def update_workout(workout_id: int, payload: WorkoutIn) -> dict:
    name = clean_name(payload.name, "Workout")
    with connect() as connection:
        cursor = connection.execute(
            "UPDATE workouts SET name = %s, days = %s WHERE id = %s",
            (name, sorted(set(payload.days)), workout_id),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Workout not found.")
        replace_exercises(connection, workout_id, payload.exercise_ids)
        return load_workouts(connection, workout_id)[0]


@router.delete("/workouts/{workout_id}", status_code=204)
def delete_workout(workout_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM workouts WHERE id = %s", (workout_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Workout not found.")
    return Response(status_code=204)
