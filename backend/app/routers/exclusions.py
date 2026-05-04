"""Toggle ``NoiseReading.excluded`` for a single reading."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import NoiseReading
from app.schemas import ExclusionUpdate, NoiseReadingOut

router = APIRouter(prefix="/api/noise-readings", tags=["exclusions"])


@router.patch("/{reading_id}", response_model=NoiseReadingOut)
def update_excluded(
    reading_id: uuid.UUID,
    payload: ExclusionUpdate,
    db: Session = Depends(get_db),
) -> NoiseReading:
    reading = db.get(NoiseReading, reading_id)
    if reading is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reading not found")
    reading.excluded = payload.excluded
    db.commit()
    db.refresh(reading)
    return reading
