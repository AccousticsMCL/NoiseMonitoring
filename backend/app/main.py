"""FastAPI entry point."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import get_settings
from app.routers import data, exclusions, projects

settings = get_settings()

app = FastAPI(
    title="Acoustics Analysis API",
    version="0.1.0",
    description="Backend for the environmental acoustics analysis app.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(projects.router)
app.include_router(data.router)
app.include_router(exclusions.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    _index_path = FRONTEND_DIST / "index.html"

    @app.get("/")
    def spa_index() -> FileResponse:
        # Avoid stale bundled JS after frontend rebuilds (common on Windows).
        return FileResponse(
            _index_path,
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )

    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
