"""Supabase Storage helpers for persisting the raw uploaded files."""

from __future__ import annotations

import uuid

from app.core.config import get_settings
from app.supabase_client import get_supabase


def _bucket() -> str:
    return get_settings().supabase_storage_bucket


def noise_path(project_id: uuid.UUID, location_id: uuid.UUID, filename: str) -> str:
    return f"projects/{project_id}/locations/{location_id}/{filename}"


def weather_path(project_id: uuid.UUID, filename: str) -> str:
    return f"projects/{project_id}/weather/{filename}"


def upload_bytes(path: str, data: bytes, content_type: str = "application/octet-stream") -> str:
    """Upload raw bytes to the configured bucket and return the storage path.

    Uses upsert=true so re-uploading the same project overwrites rather than
    erroring on conflict.
    """
    client = get_supabase()
    client.storage.from_(_bucket()).upload(
        path=path,
        file=data,
        file_options={"content-type": content_type, "upsert": "true"},
    )
    return path


def download_bytes(path: str) -> bytes:
    client = get_supabase()
    return client.storage.from_(_bucket()).download(path)
