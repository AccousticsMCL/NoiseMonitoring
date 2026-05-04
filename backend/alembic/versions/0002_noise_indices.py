"""add LAFmax/LAFmin/LA10/LA90 to noise_readings

Revision ID: 0002_noise_indices
Revises: 0001_initial
Create Date: 2026-05-04 18:30:00

"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_noise_indices"
down_revision: str | Sequence[str] | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("noise_readings", sa.Column("lmax", sa.Float(), nullable=True))
    op.add_column("noise_readings", sa.Column("lmin", sa.Float(), nullable=True))
    op.add_column("noise_readings", sa.Column("la10", sa.Float(), nullable=True))
    op.add_column("noise_readings", sa.Column("la90", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("noise_readings", "la90")
    op.drop_column("noise_readings", "la10")
    op.drop_column("noise_readings", "lmin")
    op.drop_column("noise_readings", "lmax")
