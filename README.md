# Acoustics Analysis

Local web application for environmental acoustics analysis. Engineers upload noise monitoring data (one 15-minute file per location, 1-10 locations) plus a shared 10-minute weather series, and get per-location interactive charts and acoustic statistics that recompute live as they exclude suspect readings. Projects persist in Supabase.

## Architecture at a glance

- **Backend**: Python 3.11 + FastAPI + pandas. SQLAlchemy / psycopg against **Supabase Postgres** (pooled connection). `supabase-py` used only for **Supabase Storage** uploads of the raw files. Alembic manages the schema.
- **Frontend**: Vite + React + TypeScript, Mantine, TanStack Query, react-plotly.js. Talks **only** to the FastAPI backend - no Supabase credentials ever reach the browser.
- **Persistence**:
  - Postgres tables: `projects`, `locations`, `noise_readings`, `weather_readings` (with the `excluded` flag on each noise reading).
  - Storage bucket `raw-uploads` keeps a copy of every uploaded file under `projects/<id>/...`.

```
Browser  ->  FastAPI  --(SQLAlchemy)-->  Supabase Postgres
                      \--(supabase-py)-> Supabase Storage
```

## One-time setup

1. **Supabase** - follow [`backend/SUPABASE_SETUP.md`](backend/SUPABASE_SETUP.md) to create the `raw-uploads` bucket, fill `backend/.env`, and run `alembic upgrade head`.
2. **Backend deps** - see [`backend/README.md`](backend/README.md).
3. **Frontend deps** - see [`frontend/README.md`](frontend/README.md).

### Cursor: Supabase MCP (optional)

This repo includes [`.cursor/mcp.json`](.cursor/mcp.json), which registers the hosted **Supabase MCP** scoped to project ref `bxidvejgkvfbasfpkrqi` with `read_only=true` and `features=database,docs` (see [Supabase MCP docs](https://supabase.com/docs/guides/getting-started/mcp)). Restart Cursor, open **Settings → Tools & MCP**, complete the browser OAuth when prompted, then you can ask the agent to run tools such as `list_tables` or `execute_sql` against that project. The app runtime still uses `backend/.env`; MCP is only for IDE-assisted database work.

## Running in development

Two terminals:

```powershell
# Terminal 1 - backend on :8765
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8765
```

```powershell
# Terminal 2 - frontend on :5173 (proxies /api to backend)
cd frontend
npm run dev
```

Then open <http://localhost:5173>.

## Running as a single bundled app

```powershell
cd frontend
npm install
npm run build

cd ..\backend
.\.venv\Scripts\Activate.ps1

cd ..
python launcher.py
```

The launcher starts the FastAPI server (which serves the built React bundle at `/`) and opens your default browser at `http://127.0.0.1:8765`.

## Acoustic statistics

All computed over non-excluded readings only:

- **LAeq** - energy-averaged sound level: `10 * log10(mean(10 ** (dB/10)))`
- **LA10** - level exceeded 10% of the time (90th percentile)
- **LA90** - level exceeded 90% of the time (10th percentile)
- **Lmax / Lmin** - highest and lowest included readings

## Editing data

On the Analysis page every noise point is interactive:

- Click a point on either chart -> toggles `excluded`
- Or tick the box in the Readings table
- Excluded points render as grey 'x' markers in a separate Plotly trace, and stats + LAeq recompute server-side.

## Phase 2 - real data

The plan (see `.cursor/plans/acoustics-analysis-app_*.plan.md`) flags one remaining to-do: once you share an example input file and the two reference graphs, the CSV/Excel ingest schema in [`backend/app/services/ingest.py`](backend/app/services/ingest.py) will be locked down to exactly match your instrument's column layout, and chart styling will be nudged to match your existing reports.
