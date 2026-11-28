# personal-health

FastAPI server that connects to Garmin Connect using a Personal API key.

## Setup

Add your key to `.env`:

    GARMIN_PERSONAL_API_KEY=your-key-here

Install dependencies and run from `backend/`:

    uv sync
    uv run uvicorn main:app --reload

Open http://127.0.0.1:8000/docs.

## Endpoints

- `GET /health` — connection status
- `POST /health/reconnect` — retry authentication with the configured key
- `GET /activity-types` — Garmin activity types
- `GET /activities?start_date=&end_date=&limit=`
- `GET /sleep?start_date=&end_date=`
- `GET /steps?start_date=&end_date=`

Date ranges default to the last 27 days.
