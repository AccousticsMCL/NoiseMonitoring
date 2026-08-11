"""Project creation (with file uploads) and listing."""

from __future__ import annotations

import json
import uuid
from datetime import date

import pandas as pd
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Location, NoiseReading, Project, WeatherReading
from app.schemas import ProjectOut, ProjectSummary
from app.services import ingest, storage

router = APIRouter(prefix="/api/projects", tags=["projects"])

_DUPLICATE_TS_DETAIL = (
    "Duplicate timestamps in the uploaded data (same clock value appears "
    "more than once for one location or for weather). "
    "If your file has separate Date and Time columns, upload again after "
    "refreshing the app — or combine them into one timestamp column."
)


def _raise_duplicate_timestamp(exc: IntegrityError) -> None:
    raise HTTPException(status_code=400, detail=_DUPLICATE_TS_DETAIL) from exc


def _assert_weather_overlaps_noise(
    weather_ts: pd.Series,
    noise_ts: pd.Series,
    *,
    noise_label: str,
) -> None:
    """Reject uploads where the weather file does not cover the noise period."""
    if weather_ts.empty or noise_ts.empty:
        return
    w_start = weather_ts.min()
    w_end = weather_ts.max()
    n_start = noise_ts.min()
    n_end = noise_ts.max()
    if n_end < w_start or n_start > w_end:
        raise HTTPException(
            status_code=400,
            detail=(
                f"{noise_label}: noise data runs {n_start:%Y-%m-%d %H:%M} to "
                f"{n_end:%Y-%m-%d %H:%M}, but weather runs {w_start:%Y-%m-%d %H:%M} "
                f"to {w_end:%Y-%m-%d %H:%M}. Upload a weather file for the same "
                "survey period as the noise measurements."
            ),
        )


@router.get("", response_model=list[ProjectSummary])
def list_projects(db: Session = Depends(get_db)) -> list[Project]:
    return list(
        db.scalars(select(Project).order_by(Project.created_at.desc())).all()
    )


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: uuid.UUID, db: Session = Depends(get_db)) -> Project:
    project = db.scalar(
        select(Project)
        .where(Project.id == project_id)
        .options(selectinload(Project.locations))
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: uuid.UUID, db: Session = Depends(get_db)) -> None:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    db.delete(project)
    db.commit()


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    name: str = Form(...),
    date_recorded: date = Form(...),
    locations_json: str = Form(
        ...,
        description='JSON array of {"index": int, "label": str} items.',
    ),
    noise_files: list[UploadFile] = File(...),
    weather_file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> Project:
    try:
        locations_spec = json.loads(locations_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid locations_json: {exc}") from exc

    if not isinstance(locations_spec, list) or not (1 <= len(locations_spec) <= 10):
        raise HTTPException(status_code=400, detail="locations_json must be a list of 1-10 items")

    if len(noise_files) != len(locations_spec):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Expected {len(locations_spec)} noise files "
                f"(one per location); got {len(noise_files)}"
            ),
        )

    project = Project(
        name=name,
        date_recorded=date_recorded,
        num_locations=len(locations_spec),
    )
    db.add(project)
    db.flush()  # assigns project.id

    try:
        weather_bytes = await weather_file.read()
        parsed_weather = ingest.parse_weather(
            weather_file.filename or "weather.csv", weather_bytes
        )
    except ingest.IngestError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    weather_path = storage.weather_path(project.id, weather_file.filename or "weather.csv")
    try:
        storage.upload_bytes(weather_path, weather_bytes, content_type="text/csv")
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail=f"Could not upload weather file to storage: {exc}",
        ) from exc
    project.weather_storage_path = weather_path

    for row in parsed_weather.df.itertuples(index=False):
        db.add(
            WeatherReading(
                project_id=project.id,
                ts=row.ts.to_pydatetime() if hasattr(row.ts, "to_pydatetime") else row.ts,
                wind_speed=None if pd.isna(row.wind_speed) else float(row.wind_speed),
                rainfall=None if pd.isna(row.rainfall) else float(row.rainfall),
            )
        )

    weather_ts = parsed_weather.df["ts"]

    for spec, upload in zip(locations_spec, noise_files, strict=True):
        loc = Location(
            project_id=project.id,
            index=int(spec["index"]),
            label=str(spec.get("label") or f"Location {spec['index']}"),
        )
        db.add(loc)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            _raise_duplicate_timestamp(exc)

        try:
            file_bytes = await upload.read()
            parsed = ingest.parse_noise(upload.filename or f"noise_{loc.index}.csv", file_bytes)
        except ingest.IngestError as exc:
            db.rollback()
            filename = upload.filename or f"noise_{loc.index}.csv"
            raise HTTPException(
                status_code=400, detail=f"{filename}: {exc}"
            ) from exc

        noise_label = str(spec.get("label") or f"Location {spec['index']}")
        _assert_weather_overlaps_noise(
            weather_ts,
            parsed.df["ts"],
            noise_label=noise_label,
        )

        noise_obj_path = storage.noise_path(
            project.id, loc.id, upload.filename or f"noise_{loc.index}.csv"
        )
        try:
            storage.upload_bytes(noise_obj_path, file_bytes, content_type="text/csv")
        except Exception as exc:
            db.rollback()
            fname = upload.filename or f"noise_{loc.index}.csv"
            raise HTTPException(
                status_code=503,
                detail=f"Could not upload {fname} to storage: {exc}",
            ) from exc
        loc.noise_storage_path = noise_obj_path

        def _opt_float(v: object) -> float | None:
            return None if v is None or pd.isna(v) else float(v)  # type: ignore[arg-type]

        for row in parsed.df.itertuples(index=False):
            db.add(
                NoiseReading(
                    location_id=loc.id,
                    ts=row.ts.to_pydatetime() if hasattr(row.ts, "to_pydatetime") else row.ts,
                    db_level=float(row.db_level),
                    lmax=_opt_float(getattr(row, "lmax", None)),
                    lmin=_opt_float(getattr(row, "lmin", None)),
                    la10=_opt_float(getattr(row, "la10", None)),
                    la90=_opt_float(getattr(row, "la90", None)),
                )
            )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        _raise_duplicate_timestamp(exc)
    db.refresh(project)
    return project
