# personal-health

FastAPI server that connects to Garmin Connect using a Personal API key.

## Setup

Add your key to `.env`:

    GARMIN_PERSONAL_API_KEY=your-key-here

Data lives in a local Postgres running in Docker (see `docker-compose.yml`).
Optionally override the connection with `DATABASE_URL` in `.env`
(default `postgresql://health:health@localhost:5432/health`).

Start the database, install dependencies and run from `backend/`:

    docker compose up -d --wait
    uv sync
    uv run uvicorn main:app --reload

To import data from the old SQLite files in `data/` (one-off):

    uv run python migrate_sqlite.py

Open http://127.0.0.1:8000/docs.

## Endpoints

- `GET /health` — connection status
- `POST /health/reconnect` — retry authentication with the configured key
- `GET /activity-types` — Garmin activity types
- `GET /activities?start_date=&end_date=&limit=`
- `GET /sleep?start_date=&end_date=`
- `GET /steps?start_date=&end_date=`

Date ranges default to the last 27 days.
