# Build a personal Garmin running and health dashboard

This ExecPlan is a living document. Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and `Outcomes & Retrospective` up to date as implementation proceeds.


## Purpose / Big Picture

Create a local web application for exploring Garmin running activities, sleep, and daily steps.

The dashboard should answer: How much am I running? Am I consistent? How much am I sleeping? How active am I outside recorded runs?

Open the application in a browser, synchronize Garmin data manually, and explore charts and calculated summaries. Saved data remains available offline.


## Progress

- [x] (2026-11-20) Confirmed local application, running focus, and simple dashboard.
- [x] (2026-11-20) Reviewed Garmin Personal API documentation and official Python client.
- [x] (2026-11-20) Extended the plan to include sleep and steps.
- [x] (2026-11-20) Saved the implementation plan in the working directory.
- [ ] Confirm API-key access and inspect live activity, sleep, and steps responses.
- [ ] Build the dashboard and synthetic demonstration data.
- [ ] Implement local storage and synchronization.
- [ ] Implement running and health calculations.
- [ ] Verify calculations, failure handling, and browser workflows.


## Context and Orientation

Use Python 3.12, uv for dependency management, Streamlit for the interface, pandas for calculations, Plotly for charts, and Python's built-in SQLite database support. SQLite stores the application's records in a local database file.

Use Garmin's official `garmin-connect-personal-api-python` package, imported as `garmin_personal_api`, for authentication and data access.

Proposed files:

    garmin-insights/
        pyproject.toml
        uv.lock
        app.py
        src/garmin_insights/
            __init__.py
            settings.py
            models.py
            garmin.py
            storage.py
            sync.py
            analytics.py
            demo.py
        tests/
            test_normalization.py
            test_analytics.py
            test_sync.py
            test_app.py
        .env.example
        .gitignore
        README.md

Store personal data under `data/`. Exclude that directory, `.env`, and credential caches from version control.


## Decision Log

Decision: Keep the application local, single-user, and built with Streamlit.
Rationale: This matches the user's preferences and keeps operation simple.
Date: 2026-11-20.

Decision: Include running, sleep, and steps in the first release.
Rationale: Sleep and daily movement provide useful context alongside training.
Date: 2026-11-20.

Decision: Use activity summaries and daily health summaries.
Rationale: These support the initial charts without processing detailed activity files or overnight sensor streams.
Date: 2026-11-20.

Decision: Use factual calculations rather than an AI service.
Rationale: Simple summaries are reproducible and require no additional service. A standalone dashboard can call Garmin directly without the MCP adapter discussed in the source article.
Date: 2026-11-20.

Decision: Initially request 90 days for each dataset.
Rationale: This gives useful trends while keeping the first synchronization modest. Actual history availability must be checked separately for activities, sleep, and steps.
Date: 2026-11-20.


## Plan of Work


### Milestone 1: Verify Garmin access and response fields

Have the user check the Garmin Connect Personal API Key page and create a key if available. Read it locally through `GARMIN_PERSONAL_API_KEY` in a `.env` file using pydantic-settings. The user has not yet checked whether key creation is available. Keep the key on their computer rather than asking them to paste it into the development conversation.

In `src/garmin_insights/garmin.py`, use `PersonalApiAuthenticator.obtain_token()` and `GarminPersonalApiClient`.

Inspect small responses from these official client methods:

    get_activity_types()
    search_activities(...)
    get_daily_steps(start_date, end_date)
    get_daily_sleep_summaries(start_date, end_date)

Use `get_daily_sleep(calendar_date)` only if the range response lacks fields needed for the planned sleep display.

Verify response structures, units, dates, running subtypes, sleep-duration definitions, sleep-score availability, and whether a steps target is supplied. Do not assume these fields exist. Confirm which running duration field is appropriate for pace.

Confirm which calendar date Garmin assigns to a night's sleep, and use that date consistently.

Acceptance: Each dataset can be normalized independently, meaning Garmin's fields are converted into the application's consistent record format, with unavailable optional fields preserved as missing. If key access is unavailable, continue with clearly labelled demo data; live synchronization remains blocked.


### Milestone 2: Build the interface with demo data

Create one Streamlit application in `app.py` with Overview, Running, and Health tabs.

The sidebar contains the date range, metric/imperial units, live/demo mode, and Sync now. Default to the last 12 weeks and metric units. Running subtype filters apply only to running content.

Overview shows distance, run count, average sleep duration, and average daily steps. Every health average includes its reporting coverage, such as "Sleep recorded on 10 of 14 nights."

Running contains total duration, aggregate pace, weekly distance and run counts, activity-level pace observations, and a recent-runs table. Selecting a run reveals available summary details: date, name, subtype, distance, duration, pace, elevation gain, and average/maximum heart rate.

Health contains nightly sleep-duration and daily-steps charts, weekly summaries, and a daily table. Display sleep scores and step targets only when supplied. For a supplied steps target, show progress for that day.

Mark today as incomplete for steps. Clearly distinguish missing records from recorded zero values.

Synthetic demo data must include an ordinary sleep record, missing sleep, missing steps, recorded zero steps, absent sleep scores, and a week without runs. Include running examples with missing heart rate and different running subtypes. Keep demo data separate from live storage.

Acceptance: Without credentials, the browser displays useful charts and clearly labelled synthetic data.


### Milestone 3: Store and synchronize all three datasets

In `src/garmin_insights/models.py`, define typed `Activity`, `DailySleep`, `DailySteps`, and `SyncResult` records.

Activities contain Garmin ID, name, subtype, timestamps/local date, distance in metres, duration in seconds, and optional elevation and heart-rate fields. Preserve the source payload and fetch timestamp.

DailySleep contains Garmin's sleep date, total sleep duration in seconds, optional score, optional start/end timestamps, fetch timestamp, and source payload.

DailySteps contains calendar date, step count, optional target, fetch timestamp, and source payload.

Store timestamps in UTC when supplied. Group records by their appropriate local calendar date. Configure a display timezone if the source does not provide enough information.

In `src/garmin_insights/storage.py`, create separate tables for `activities`, `daily_sleep`, `daily_steps`, and `sync_runs`. Insert or update activities by Garmin ID and daily health summaries by date.

Initially request 90 days. Paginate activities, retrieving consecutive pages until the result ends, and split health requests into date windows supported by the API. Check boundaries so records are neither skipped nor counted twice. Guard against repeated activity pages.

Subsequent synchronization revisits the last 14 days, including today, to capture edited activities, revised sleep summaries, and changing daily steps. Allow resynchronization of the selected historical range.

Track success and available coverage separately for running, sleep, and steps. A sleep failure must not prevent successful activity or steps updates. Commit each completed request window atomically, so either all its database changes succeed or none do.

Obtain a suitable token before synchronization. On an authentication rejection, force token renewal once. Use bounded retries for temporary failures and respect rate-limit guidance when available.

Acceptance: Repeating synchronization creates no duplicates. Updated daily records replace previous values. A failed dataset retains its saved data and displays its own failure status. Restarting the application retains saved data.


### Milestone 4: Implement transparent calculations

Keep calculations in `src/garmin_insights/analytics.py`, separate from the interface.

For running, calculate total distance, duration, run count, longest run, weekly totals, and aggregate pace. Aggregate pace is eligible total duration divided by eligible total distance, not the average of individual paces. Exclude zero-distance records from pace calculations. Include zero-run weeks within the selected range.

For sleep, calculate mean nightly duration and weekly mean duration using recorded nights only. Include the number of contributing nights. Calculate an average sleep score only from records with a supplied score.

For steps, calculate daily values, weekly totals, and average steps per recorded day. Label incomplete weeks and partial coverage. Exclude today from completed-day averages and comparisons by default.

For daily health charts, preserve gaps where records are missing. Do not replace missing sleep or steps with zero.

Generate short factual insights about running volume, consistency, sleep duration, and daily steps. State the comparison periods and available coverage. Suppress health comparisons with fewer than three observed days or nights in either seven-day period, and label uneven coverage.

Compare the current running week with the same elapsed portion of the previous week. When a comparison baseline is zero, report absolute values rather than an undefined percentage. Mark incomplete weeks explicitly.

Present sleep and running side by side without claiming that one caused the other. Present pace and heart-rate differences as observations with sample counts, rather than proof of improved fitness across different routes and sessions.

Acceptance: Two runs of 5 km in 30 minutes and 10 km in 50 minutes produce 5:20/km aggregate pace. Sleep records of seven and eight hours produce 7 h 30 min, regardless of missing nights. Steps of 4,000 and 6,000 plus one missing day produce a 5,000-step recorded-day average with coverage of two out of three days.


## Concrete Steps

After creating the project files, run these commands from:

    C:\Users\ayo\Python\code\personal\garmin-insights

    uv sync
    uv run pytest
    uv run ruff check .
    uv run ruff format --check .
    uv run streamlit run app.py --server.address 127.0.0.1

Open http://127.0.0.1:8501.

Declare Python >=3.12 and dependencies `streamlit`, `pandas`, `plotly`, `pydantic-settings`, and `garmin-connect-personal-api-python` in `pyproject.toml`. Add pytest and Ruff as development dependencies, configure `src/` package discovery, and record resolved versions in `uv.lock`.

Document installation, local key configuration, demo mode, synchronization, and missing-data behavior in `README.md`. The committed `.env.example` contains placeholders only.

Successful checks should report passing tests and no lint or formatting failures. Starting Streamlit should print a local URL, and opening it should display the demo dashboard before credentials are configured.


## Validation and Acceptance

Automated tests must cover normalization of all three datasets, missing optional fields, pace arithmetic, units, health coverage, missing versus zero steps, sleep-date assignment, local-date week boundaries, and incomplete-day/week calculations.

Use fake Garmin responses to verify pagination, repeated-page protection, date-window boundaries, duplicate prevention, revised health records, token renewal, and independent failure handling. Automated tests require no credentials.

Use Streamlit's application testing support to verify demo startup, empty datasets, and rendering when only one dataset is available.

Manually verify that live data appears after synchronization, date filters update all relevant charts, saved data survives restart, and network failure leaves the cached dashboard usable. Show actual imported date ranges and last successful synchronization for each dataset.

Completion requires passing checks and a browser demonstration using the user's available Garmin running, sleep, and steps records.


## Idempotence and Recovery

Synchronization can be repeated safely because records are updated by stable activity IDs or calendar dates.

Failed requests do not erase saved records or mark their date windows as successfully synchronized. Retry incomplete windows on the next attempt.

An expired or revoked key produces a message explaining how to replace the local key. Previously synchronized data remains readable. The official client's bearer-token cache contains credentials and must remain outside version control.

The first release does not automatically remove cached records deleted in Garmin.


## Interfaces and Dependencies

`src/garmin_insights/settings.py` loads validated configuration and local paths.

`src/garmin_insights/garmin.py` authenticates, retrieves Garmin records, and normalizes response fields.

`src/garmin_insights/storage.py` initializes SQLite tables, updates records, reads filtered data, and records dataset-specific synchronization status.

`src/garmin_insights/sync.py` coordinates activity pagination and health date windows.

`src/garmin_insights/analytics.py` exposes `summarize_running()`, `weekly_running_totals()`, `summarize_sleep()`, `summarize_steps()`, and `generate_insights()`. Accept explicit date boundaries so results can be reproduced in tests.

`app.py` handles presentation and user actions. Changing filters reads local data rather than triggering Garmin requests.


## Surprises & Discoveries

Garmin's official client provides date-range methods for both daily steps and sleep summaries, supporting the expanded scope without another integration.

Access tokens last up to 24 hours. The official client caches them, but an early rejection requires explicit renewal. Personal API keys themselves also expire and must be replaced when necessary.

Available health history, payload fields, sleep-date conventions, and incomplete-day behavior still require live verification. The reviewed documentation does not establish a guaranteed Personal API history window or published request limit.

Internal documentation lookup was unavailable during initial planning. Garmin integration decisions were checked against Garmin's own documentation and official client.


## Outcomes & Retrospective

Planning is complete and saved; application implementation has not started.

The revised first release covers running trends, nightly sleep, daily movement, and reliable local synchronization.

Detailed sleep stages, HRV, Body Battery, maps, best-effort curves, and AI summaries remain potential later additions.


## Artifacts and Notes

The planning research used the following sources. Required implementation behavior is described in this plan; these links provide provenance and a place to verify API changes.

- Supplied guide: https://www.athletedata.health/guides/garmin-personal-api-claude-chatgpt
- Garmin Personal API setup: https://developer.garmin.com/gc-developer-program/personal/personal-api/
- Garmin Personal API FAQ: https://developer.garmin.com/gc-developer-program/personal/personal-faq/
- Garmin API key settings: https://connect.garmin.com/app/settings/personalApiToken
- Official Python client: https://github.com/garmin/connect-personal-api-python


## Revision Note

Updated on 2026-11-20 at the user's request to include basic health data. Added sleep and steps throughout the interface, storage, synchronization, calculations, and acceptance checks. Missing-data coverage is explicit so health averages remain understandable.

Saved on 2026-11-20 as `garmin-insights-plan.md` in the working directory at the user's request. The saved plan consolidates the agreed running, sleep, and steps scope and preserves the live API checks required before implementation.
