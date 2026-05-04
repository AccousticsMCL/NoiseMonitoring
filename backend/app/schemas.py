"""Pydantic models for API input/output."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class LocationCreate(BaseModel):
    index: int = Field(..., ge=1, le=10)
    label: str


class LocationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    index: int
    label: str
    noise_storage_path: str | None = None


class ProjectCreate(BaseModel):
    name: str
    date_recorded: date
    num_locations: int = Field(..., ge=1, le=10)


class ProjectSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    date_recorded: date
    num_locations: int
    created_at: datetime


class ProjectOut(ProjectSummary):
    locations: list[LocationOut] = []
    weather_storage_path: str | None = None


class NoiseReadingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    ts: datetime
    db_level: float  # LAeq for the 15-min interval
    lmax: float | None = None  # LAFmax
    lmin: float | None = None  # LAFmin
    la10: float | None = None
    la90: float | None = None
    excluded: bool


class WeatherReadingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ts: datetime
    wind_speed: float | None
    rainfall: float | None


class AcousticStats(BaseModel):
    count_included: int
    count_excluded: int
    laeq: float | None
    la10: float | None
    la90: float | None
    lmax: float | None
    lmin: float | None


class PeriodStatsOut(BaseModel):
    """Daytime / night-time aggregated stats for a single calendar day."""

    period: str  # "day" | "night"
    date: date
    start: datetime
    end: datetime
    count: int
    laeq: float | None
    lmax: float | None
    lmin: float | None
    la10: float | None
    la90: float | None


class LocationData(BaseModel):
    location: LocationOut
    noise: list[NoiseReadingOut]
    weather_aligned: list[WeatherReadingOut]
    stats: AcousticStats
    daily_summary: list[PeriodStatsOut] = []


class ExclusionUpdate(BaseModel):
    excluded: bool
