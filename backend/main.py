import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import date, timedelta

import requests
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from garmin_personal_api import (
    GarminPersonalApiClient,
    GarminPersonalApiError,
    PersonalApiAuthenticator,
    resolve_api_key,
)

import activities_cache
import steps_cache
from db import close_pool
from food import init_db, router as food_router
import challenges
import workouts

load_dotenv()

DEFAULT_RANGE_DAYS = 27
STEP_WINDOW_DAYS = 27
ACTIVITY_PAGE_LIMIT = 100
FETCH_WORKERS = 4
# Recent days can still change while the watch syncs, so only older ones are cached.
CACHE_AFTER_DAYS = 2


# The auth library only reuses a cached bearer token for this long before its
# expiry; refresh on the same schedule so live requests never use a stale one.
TOKEN_REFRESH_WINDOW_SECONDS = 60 * 60


class GarminConnection:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.authenticator: PersonalApiAuthenticator | None = None
        self.client: GarminPersonalApiClient | None = None
        self.expires_at: float | None = None
        self.error: str | None = None

    def connect(self) -> None:
        with self._lock:
            self._connect()

    def _connect(self) -> None:
        authenticator = PersonalApiAuthenticator()
        try:
            token = authenticator.obtain_token(resolve_api_key())
        except Exception as exc:
            authenticator.close()
            self.error = describe_error(exc)
            raise
        self._close()
        self.authenticator = authenticator
        self.client = GarminPersonalApiClient(token.access_token)
        self.expires_at = token.expires_at
        self.error = None

    def ensure_connected(self) -> GarminPersonalApiClient:
        with self._lock:
            if self.client is not None and self.expires_at is not None:
                if self.expires_at - time.time() > TOKEN_REFRESH_WINDOW_SECONDS:
                    return self.client
                try:
                    self._connect()
                    return self.client
                except Exception:
                    if self.expires_at > time.time():
                        return self.client
                    raise
            self._connect()
            return self.client

    def close(self) -> None:
        with self._lock:
            self._close()

    def _close(self) -> None:
        if self.client is not None:
            self.client.close()
        if self.authenticator is not None:
            self.authenticator.close()
        self.client = None
        self.authenticator = None
        self.expires_at = None


def describe_error(exc: Exception) -> str:
    return f"{type(exc).__name__}: {exc}"


garmin = GarminConnection()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    steps_cache.init_db()
    activities_cache.init_db()
    workouts.init_db()
    challenges.init_db()
    try:
        garmin.connect()
    except Exception:
        pass
    yield
    garmin.close()
    close_pool()


app = FastAPI(title="personal-health", lifespan=lifespan)
app.include_router(food_router)
app.include_router(workouts.router)
app.include_router(challenges.router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://personal-health-frontend-production.up.railway.app",
        # Comma-separated extra origins, e.g. the deployed frontend URL.
        *[o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()],
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(GarminPersonalApiError)
@app.exception_handler(requests.RequestException)
async def garmin_error(request: Request, exc: Exception) -> JSONResponse:
    garmin.error = describe_error(exc)
    return JSONResponse(
        status_code=502,
        content={"detail": f"Garmin request failed: {garmin.error}"},
    )


def get_client() -> GarminPersonalApiClient:
    try:
        return garmin.ensure_connected()
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Garmin not connected: {garmin.error or describe_error(exc)}",
        ) from exc


def default_range() -> tuple[date, date]:
    end = date.today()
    return end - timedelta(days=DEFAULT_RANGE_DAYS), end


@app.get("/")
def read_root():
    return {"message": "Hello from personal-health!"}


@app.get("/health")
def health():
    return {
        "connected": garmin.client is not None,
        "error": garmin.error,
    }


@app.post("/health/reconnect")
def reconnect():
    try:
        garmin.connect()
    except Exception as exc:
        raise HTTPException(
            status_code=503, detail=garmin.error or describe_error(exc)
        ) from exc
    return {"connected": True}


@app.get("/activity-types")
def activity_types(client: GarminPersonalApiClient = Depends(get_client)):
    return client.get_activity_types()


@app.get("/activities")
def activities(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    start: int = Query(default=0, ge=0),
    client: GarminPersonalApiClient = Depends(get_client),
):
    default_start, default_end = default_range()
    range_start = start_date or default_start
    range_end = min(end_date or default_end, date.today())
    if start != 0 or range_start > range_end:
        return client.search_activities(
            start=start, limit=limit, start_date=range_start, end_date=range_end
        )

    # Closed days come from the database; only the uncached span hits Garmin.
    cutoff = date.today() - timedelta(days=CACHE_AFTER_DAYS)
    days = [
        (range_start + timedelta(days=offset)).isoformat()
        for offset in range((range_end - range_start).days + 1)
    ]
    cached = activities_cache.load(range_start, range_end)
    missing = [day for day in days if day not in cached]
    by_day = dict(cached)

    if missing:
        # Garmin filters by its own day boundaries, so pad by a day and regroup
        # by local start time; only days we asked about are used or stored.
        fetched = client.search_activities(
            start=0,
            limit=ACTIVITY_PAGE_LIMIT,
            start_date=date.fromisoformat(missing[0]) - timedelta(days=1),
            end_date=date.fromisoformat(missing[-1]) + timedelta(days=1),
        ) or []
        grouped: dict[str, list[dict]] = {day: [] for day in missing}
        for activity in fetched:
            day = str(activity.get("startTimeLocal", ""))[:10]
            if day in grouped:
                grouped[day].append(activity)
        by_day.update(grouped)
        if len(fetched) < ACTIVITY_PAGE_LIMIT:  # a full page may be truncated
            activities_cache.store(
                {day: items for day, items in grouped.items() if date.fromisoformat(day) <= cutoff}
            )

    result = [item for day in days for item in by_day.get(day, [])]
    result.sort(key=lambda item: item.get("startTimeLocal", ""), reverse=True)
    return result[:limit]


@app.get("/sleep")
def sleep(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    client: GarminPersonalApiClient = Depends(get_client),
):
    default_start, default_end = default_range()
    return client.get_daily_sleep_summaries(
        start_date or default_start,
        end_date or default_end,
    )


@app.get("/steps")
def steps(
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    refresh: bool = Query(default=False),
    client: GarminPersonalApiClient = Depends(get_client),
):
    range_start, range_end = start_date or default_range()[0], end_date or default_range()[1]
    range_end = min(range_end, date.today())  # there is no data for future days
    cache_cutoff = date.today() - timedelta(days=CACHE_AFTER_DAYS)
    cached = {} if refresh else steps_cache.load(range_start, range_end)
    by_date = dict(cached)

    windows: list[list[date]] = []
    window_start = range_start
    while window_start <= range_end:
        window_end = min(window_start + timedelta(days=STEP_WINDOW_DAYS), range_end)
        windows.append(
            [
                window_start + timedelta(days=offset)
                for offset in range((window_end - window_start).days + 1)
            ]
        )
        window_start = window_end + timedelta(days=1)

    def fetch_window(days: list[date]) -> tuple[list[date], dict[str, dict]]:
        missing = [day for day in days if day.isoformat() not in cached]
        if not missing:
            return days, {}
        entries = client.get_daily_steps(missing[0], missing[-1]) or []
        return days, {entry["calendarDate"]: entry for entry in entries}

    with ThreadPoolExecutor(max_workers=FETCH_WORKERS) as pool:
        for days, fetched in pool.map(fetch_window, windows):
            by_date.update(fetched)
            steps_cache.store(
                {
                    day.isoformat(): fetched[day.isoformat()]
                    for day in days
                    if day <= cache_cutoff and day.isoformat() in fetched
                }
            )
    return [by_date[key] for key in sorted(by_date)]


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
