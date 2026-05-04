"""Thin wrapper around the supabase-py client.

Used ONLY for Storage (uploading raw files). All relational data goes through
SQLAlchemy -> the Supabase Postgres pooler.
"""

from __future__ import annotations

from functools import lru_cache

from supabase import Client, create_client

from app.core.config import get_settings


@lru_cache(maxsize=1)
def get_supabase() -> Client:
    settings = get_settings()
    return create_client(settings.supabase_url, settings.supabase_auth_key)
