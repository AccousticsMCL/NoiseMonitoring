"""ORM models for projects, locations, and readings."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _uuid() -> uuid.UUID:
    return uuid.uuid4()


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    date_recorded: Mapped[date] = mapped_column(Date, nullable=False)
    num_locations: Mapped[int] = mapped_column(Integer, nullable=False)
    weather_storage_path: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    locations: Mapped[list["Location"]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="Location.index",
    )
    weather_readings: Mapped[list["WeatherReading"]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="WeatherReading.ts",
    )


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (
        UniqueConstraint("project_id", "index", name="uq_locations_project_index"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    index: Mapped[int] = mapped_column(Integer, nullable=False)
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    noise_storage_path: Mapped[str | None] = mapped_column(String(1024), nullable=True)

    project: Mapped[Project] = relationship(back_populates="locations")
    noise_readings: Mapped[list["NoiseReading"]] = relationship(
        back_populates="location",
        cascade="all, delete-orphan",
        order_by="NoiseReading.ts",
    )


class NoiseReading(Base):
    __tablename__ = "noise_readings"
    __table_args__ = (
        UniqueConstraint("location_id", "ts", name="uq_noise_location_ts"),
        Index("ix_noise_readings_location_ts", "location_id", "ts"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=_uuid)
    location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("locations.id", ondelete="CASCADE"),
        nullable=False,
    )
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # ``db_level`` is the LAeq (energy-averaged) reading for the 15-min interval.
    # Kept as the canonical column for backwards-compat with single-column uploads.
    db_level: Mapped[float] = mapped_column(Float, nullable=False)
    # Optional companion indices reported by class-1 sound level meters per interval.
    lmax: Mapped[float | None] = mapped_column(Float, nullable=True)  # LAFmax
    lmin: Mapped[float | None] = mapped_column(Float, nullable=True)  # LAFmin
    la10: Mapped[float | None] = mapped_column(Float, nullable=True)  # LA10
    la90: Mapped[float | None] = mapped_column(Float, nullable=True)  # LAF90
    excluded: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    location: Mapped[Location] = relationship(back_populates="noise_readings")


class WeatherReading(Base):
    __tablename__ = "weather_readings"
    __table_args__ = (
        UniqueConstraint("project_id", "ts", name="uq_weather_project_ts"),
        Index("ix_weather_readings_project_ts", "project_id", "ts"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
    )
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    wind_speed: Mapped[float | None] = mapped_column(Float, nullable=True)
    rainfall: Mapped[float | None] = mapped_column(Float, nullable=True)

    project: Mapped[Project] = relationship(back_populates="weather_readings")
