from contextlib import asynccontextmanager
from datetime import date, timedelta

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from garmin_personal_api import (
    GarminPersonalApiClient,
    PersonalApiAuthenticator,
    resolve_api_key,
)

from food import init_db, router as food_router

load_dotenv()

DEFAULT_RANGE_DAYS = 27
STEP_WINDOW_DAYS = 27


class GarminConnection:
    def __init__(self) -> None:
        self.authenticator: PersonalApiAuthenticator | None = None
        self.client: GarminPersonalApiClient | None = None
        self.error: str | None = None

    def connect(self) -> None:
        self.close()
        authenticator = PersonalApiAuthenticator()
        try:
            token = authenticator.obtain_token(resolve_api_key())
        except Exception:
            authenticator.close()
            raise
        self.authenticator = authenticator
        self.client = GarminPersonalApiClient(token.access_token)
        self.error = None

    def close(self) -> None:
        if self.client is not None:
            self.client.close()
        if self.authenticator is not None:
            self.authenticator.close()
        self.client = None
        self.authenticator = None


garmin = GarminConnection()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    try:
        garmin.connect()
    except Exception as exc:
        garmin.error = f"{type(exc).__name__}: {exc}"
    yield
    garmin.close()


app = FastAPI(title="personal-health", lifespan=lifespan)
app.include_router(food_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_client() -> GarminPersonalApiClient:
    if garmin.client is None:
        raise HTTPException(
            status_code=503,
            detail=f"Garmin not connected: {garmin.error or 'unknown error'}",
        )
    return garmin.client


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
        garmin.error = f"{type(exc).__name__}: {exc}"
        raise HTTPException(status_code=503, detail=garmin.error) from exc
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
    return client.search_activities(
        start=start,
        limit=limit,
        start_date=start_date or default_start,
        end_date=end_date or default_end,
    )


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
    client: GarminPersonalApiClient = Depends(get_client),
):
    range_start, range_end = start_date or default_range()[0], end_date or default_range()[1]
    by_date: dict[str, dict] = {}
    window_start = range_start
    while window_start <= range_end:
        window_end = min(window_start + timedelta(days=STEP_WINDOW_DAYS), range_end)
        for entry in client.get_daily_steps(window_start, window_end) or []:
            by_date[entry["calendarDate"]] = entry
        window_start = window_end + timedelta(days=1)
    return [by_date[key] for key in sorted(by_date)]


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
