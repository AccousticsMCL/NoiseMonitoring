# Acoustics backend

FastAPI service that ingests noise + weather files, persists to **Supabase Postgres**, stores raw uploads in **Supabase Storage**, and serves data + acoustic statistics to the React frontend.

## Prerequisites

- Python 3.11+
- A Supabase project (see `SUPABASE_SETUP.md` for the one-time provisioning).

## Install

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
```

## Configure

Copy the env template and fill in your Supabase details:

```powershell
Copy-Item .env.example .env
notepad .env
```

You need:

- `SUPABASE_DB_URL` - pooled Postgres URI in SQLAlchemy/psycopg form
- `SUPABASE_URL` - your project's API URL
- `SUPABASE_SERVICE_ROLE_KEY` - service-role key (secret; backend only)
- `SUPABASE_STORAGE_BUCKET` - defaults to `raw-uploads`

## Apply migrations

```powershell
alembic upgrade head
```

## Run

```powershell
uvicorn app.main:app --reload --port 8765
```

- API root: <http://127.0.0.1:8765/api/health>
- OpenAPI docs: <http://127.0.0.1:8765/docs>
- If a built frontend exists at `../frontend/dist`, it is served from `/`.

## Tests

```powershell
pytest
```

The unit tests cover the CSV ingest parsers, weather-to-noise alignment, and acoustic statistics - they don't need a live Supabase connection.

## Layout

```
app/
  main.py               # FastAPI app, CORS, router includes, static frontend mount
  database.py           # SQLAlchemy engine/session (Supabase Postgres pooler)
  supabase_client.py    # supabase-py client (Storage only)
  core/config.py        # env-driven settings
  models.py             # Project, Location, NoiseReading, WeatherReading
  schemas.py            # Pydantic request/response models
  routers/
    projects.py         # POST/GET/DELETE /api/projects
    data.py             # GET /api/locations/{id}/data (readings + stats)
    exclusions.py       # PATCH /api/noise-readings/{id}
  services/
    ingest.py           # CSV/Excel -> normalised DataFrames (cadence-checked)
    align.py            # 10-min weather -> 15-min noise grid
    analysis.py         # LAeq, L10, L90, Lmax, Lmin (excluded-aware)
    storage.py          # Supabase Storage upload/download helpers
alembic/                # Migrations (first one creates all four tables)
tests/                  # Unit tests for ingest/align/analysis
```
