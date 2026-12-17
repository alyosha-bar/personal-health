from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field

from db import connect

Category = Literal["breakfast", "lunch", "dinner", "drink", "snack"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS foods (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    calories DOUBLE PRECISION NOT NULL,
    protein DOUBLE PRECISION NOT NULL,
    category TEXT NOT NULL DEFAULT 'snack',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS diary_entries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entry_date DATE NOT NULL,
    name TEXT NOT NULL,
    calories DOUBLE PRECISION NOT NULL,
    protein DOUBLE PRECISION NOT NULL,
    food_id BIGINT REFERENCES foods(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_diary_entries_date ON diary_entries(entry_date);
"""


def init_db() -> None:
    with connect() as connection:
        connection.execute(SCHEMA)


class FoodIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    calories: float = Field(ge=0)
    protein: float = Field(ge=0)
    category: Category = "snack"


class DiaryEntryIn(BaseModel):
    date: date
    food_id: int | None = None
    name: str | None = Field(default=None, max_length=120)
    calories: float | None = Field(default=None, ge=0)
    protein: float | None = Field(default=None, ge=0)


router = APIRouter(tags=["food"])


def food_payload(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "calories": row["calories"],
        "protein": row["protein"],
        "category": row["category"],
    }


def entry_payload(row: dict) -> dict:
    return {
        "id": row["id"],
        "date": row["entry_date"].isoformat(),
        "name": row["name"],
        "calories": row["calories"],
        "protein": row["protein"],
        "foodId": row["food_id"],
    }


@router.get("/foods")
def list_foods() -> list[dict]:
    with connect() as connection:
        rows = connection.execute(
            "SELECT id, name, calories, protein, category FROM foods "
            "ORDER BY lower(name)"
        ).fetchall()
    return [food_payload(row) for row in rows]


@router.post("/foods", status_code=201)
def create_food(payload: FoodIn) -> dict:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Food name is required.")
    with connect() as connection:
        cursor = connection.execute(
            "INSERT INTO foods (name, calories, protein, category) VALUES (%s, %s, %s, %s) RETURNING id",
            (name, payload.calories, payload.protein, payload.category),
        )
        food_id = cursor.fetchone()["id"]
    return {
        "id": food_id,
        "name": name,
        "calories": payload.calories,
        "protein": payload.protein,
        "category": payload.category,
    }


@router.delete("/foods/{food_id}", status_code=204)
def delete_food(food_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM foods WHERE id = %s", (food_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Food not found.")
    return Response(status_code=204)


@router.get("/food/diary")
def get_diary(diary_date: date | None = Query(default=None, alias="date")) -> dict:
    day = (diary_date or date.today()).isoformat()
    with connect() as connection:
        rows = connection.execute(
            "SELECT id, entry_date, name, calories, protein, food_id "
            "FROM diary_entries WHERE entry_date = %s ORDER BY id",
            (day,),
        ).fetchall()
    entries = [entry_payload(row) for row in rows]
    return {
        "date": day,
        "entries": entries,
        "totals": {
            "calories": sum(entry["calories"] for entry in entries),
            "protein": sum(entry["protein"] for entry in entries),
        },
    }


@router.post("/food/diary", status_code=201)
def add_diary_entry(payload: DiaryEntryIn) -> dict:
    food_id = payload.food_id
    if food_id is not None:
        with connect() as connection:
            food = connection.execute(
                "SELECT id, name, calories, protein FROM foods WHERE id = %s", (food_id,)
            ).fetchone()
        if food is None:
            raise HTTPException(status_code=404, detail="Food not found.")
        name, calories, protein = food["name"], food["calories"], food["protein"]
    else:
        if payload.name is None or payload.calories is None:
            raise HTTPException(
                status_code=422,
                detail="Provide food_id or a name and calories for a one-off.",
            )
        name = payload.name.strip()
        if not name:
            raise HTTPException(status_code=422, detail="Food name is required.")
        calories = payload.calories
        protein = payload.protein or 0

    with connect() as connection:
        cursor = connection.execute(
            "INSERT INTO diary_entries (entry_date, name, calories, protein, food_id) "
            "VALUES (%s, %s, %s, %s, %s) RETURNING id",
            (payload.date, name, calories, protein, food_id),
        )
        entry_id = cursor.fetchone()["id"]

    return {
        "id": entry_id,
        "date": payload.date.isoformat(),
        "name": name,
        "calories": calories,
        "protein": protein,
        "foodId": food_id,
    }


@router.delete("/food/diary/{entry_id}", status_code=204)
def delete_diary_entry(entry_id: int) -> Response:
    with connect() as connection:
        cursor = connection.execute("DELETE FROM diary_entries WHERE id = %s", (entry_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    return Response(status_code=204)
