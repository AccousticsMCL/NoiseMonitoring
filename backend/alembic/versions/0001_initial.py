"""initial schema

Revision ID: 0001_initial
Revises:
Create Date: 2026-05-04 11:35:00

"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "0001_initial"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute('CREATE EXTENSION IF NOT EXISTS "pgcrypto"')

    op.create_table(
        "projects",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("date_recorded", sa.Date(), nullable=False),
        sa.Column("num_locations", sa.Integer(), nullable=False),
        sa.Column("weather_storage_path", sa.String(length=1024), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    op.create_table(
        "locations",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "project_id",
            UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("index", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(length=255), nullable=False),
        sa.Column("noise_storage_path", sa.String(length=1024), nullable=True),
        sa.UniqueConstraint("project_id", "index", name="uq_locations_project_index"),
    )
    op.create_index("ix_locations_project_id", "locations", ["project_id"])

    op.create_table(
        "noise_readings",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "location_id",
            UUID(as_uuid=True),
            sa.ForeignKey("locations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("db_level", sa.Float(), nullable=False),
        sa.Column("excluded", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.UniqueConstraint("location_id", "ts", name="uq_noise_location_ts"),
    )
    op.create_index(
        "ix_noise_readings_location_ts",
        "noise_readings",
        ["location_id", "ts"],
    )

    op.create_table(
        "weather_readings",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "project_id",
            UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("wind_speed", sa.Float(), nullable=True),
        sa.Column("rainfall", sa.Float(), nullable=True),
        sa.UniqueConstraint("project_id", "ts", name="uq_weather_project_ts"),
    )
    op.create_index(
        "ix_weather_readings_project_ts",
        "weather_readings",
        ["project_id", "ts"],
    )


def downgrade() -> None:
    op.drop_index("ix_weather_readings_project_ts", table_name="weather_readings")
    op.drop_table("weather_readings")
    op.drop_index("ix_noise_readings_location_ts", table_name="noise_readings")
    op.drop_table("noise_readings")
    op.drop_index("ix_locations_project_id", table_name="locations")
    op.drop_table("locations")
    op.drop_table("projects")
