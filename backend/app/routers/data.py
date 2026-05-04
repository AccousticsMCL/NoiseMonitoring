"""Per-location data retrieval: readings + aligned weather + stats."""

from __future__ import annotations

import uuid

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Location, NoiseReading, WeatherReading
from app.schemas import (
    AcousticStats,
    LocationData,
    LocationOut,
    NoiseReadingOut,
    PeriodStatsOut,
    WeatherReadingOut,
)
from app.services.align import align_weather_to_noise
from app.services.analysis import (
    compute_stats,
    daily_period_stats,
    readings_to_dataframe,
)

router = APIRouter(prefix="/api/locations", tags=["data"])


@router.get("/{location_id}/data", response_model=LocationData)
def get_location_data(location_id: uuid.UUID, db: Session = Depends(get_db)) -> LocationData:
    location = db.get(Location, location_id)
    if location is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Location not found")

    noise_rows = list(
        db.scalars(
            select(NoiseReading)
            .where(NoiseReading.location_id == location_id)
            .order_by(NoiseReading.ts)
        ).all()
    )

    weather_rows = list(
        db.scalars(
            select(WeatherReading)
            .where(WeatherReading.project_id == location.project_id)
            .order_by(WeatherReading.ts)
        ).all()
    )

    if noise_rows:
        noise_ts = pd.to_datetime([r.ts for r in noise_rows])
    else:
        noise_ts = pd.DatetimeIndex([])

    weather_df = pd.DataFrame(
        {
            "ts": pd.to_datetime([r.ts for r in weather_rows]),
            "wind_speed": [r.wind_speed for r in weather_rows],
            "rainfall": [r.rainfall for r in weather_rows],
        }
    )
    aligned = align_weather_to_noise(weather_df, pd.Series(noise_ts))

    noise_df = readings_to_dataframe(noise_rows)
    if not noise_df.empty and len(aligned) == len(noise_df):
        noise_df = noise_df.copy()
        noise_df["wind_speed"] = aligned["wind_speed"].to_numpy()
        noise_df["rainfall"] = aligned["rainfall"].to_numpy()

    stats = compute_stats(
        db_levels=[r.db_level for r in noise_rows],
        excluded=[r.excluded for r in noise_rows],
    )

    daily = daily_period_stats(noise_df)

    return LocationData(
        location=LocationOut.model_validate(location),
        noise=[NoiseReadingOut.model_validate(r) for r in noise_rows],
        weather_aligned=[
            WeatherReadingOut(
                ts=row.ts.to_pydatetime() if hasattr(row.ts, "to_pydatetime") else row.ts,
                wind_speed=None if pd.isna(row.wind_speed) else float(row.wind_speed),
                rainfall=None if pd.isna(row.rainfall) else float(row.rainfall),
            )
            for row in aligned.itertuples(index=False)
        ],
        stats=AcousticStats(
            count_included=stats.count_included,
            count_excluded=stats.count_excluded,
            laeq=stats.laeq,
            la10=stats.la10,
            la90=stats.la90,
            lmax=stats.lmax,
            lmin=stats.lmin,
        ),
        daily_summary=[
            PeriodStatsOut(
                period=p.period,
                date=p.date,
                start=p.start,
                end=p.end,
                count=p.count,
                laeq=p.laeq,
                lmax=p.lmax,
                lmin=p.lmin,
                la10=p.la10,
                la90=p.la90,
            )
            for p in daily
        ],
    )
