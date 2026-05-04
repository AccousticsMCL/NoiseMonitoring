# Acoustics frontend

Vite + React + TypeScript UI for the acoustics analysis app. Uses **Mantine** for forms/layout, **TanStack Query** for server state, and **react-plotly.js** for the interactive graphs. The frontend never talks to Supabase directly - everything goes through the FastAPI backend.

## Install

```powershell
cd frontend
npm install
```

## Run in development

Leaves the API on a separate port and proxies `/api` -> `http://127.0.0.1:8765` (configured in `vite.config.ts`).

```powershell
npm run dev
```

Then open <http://localhost:5173>.

## Build for production

```powershell
npm run build
```

Output lands in `frontend/dist/`. When present, the FastAPI backend will serve it from `/`, so the whole app is reachable from `http://127.0.0.1:8765`.

## Pages

- `/` - Landing page: create a new project (name, survey date, N locations 1-10, per-location noise files + shared weather file).
- `/projects` - Saved projects, reopen or delete.
- `/projects/:id` - Analysis: one tab per location, each with a noise-only chart, a noise + weather dual-axis chart, a stats panel (LAeq, LA10, LA90, Lmax, Lmin), and a readings table. Click a point or tick a row to exclude it; stats and charts recompute from the backend.
