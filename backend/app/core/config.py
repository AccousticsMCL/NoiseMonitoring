"""Runtime configuration loaded from environment variables."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _is_usable_supabase_api_key(value: str) -> bool:
    """Supabase accepts legacy JWT keys (eyJ...) or newer ``sb_secret_...`` keys."""
    v = value.strip()
    if not v:
        return False
    if v.startswith("sb_secret_"):
        return True
    return v.startswith("eyJ") and v.count(".") >= 2


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    supabase_db_url: str = Field(
        ...,
        description="SQLAlchemy URL pointing at the Supabase Postgres pooler.",
    )
    supabase_url: str = Field(..., description="Supabase project URL.")
    supabase_service_role_key: str = Field(
        default="",
        description="Legacy service_role JWT (backend-only).",
    )
    supabase_api_key: str = Field(
        default="",
        description="New-format secret API key (sb_secret_...), if used instead of JWT.",
    )
    supabase_storage_bucket: str = Field(
        default="raw-uploads",
        description="Bucket for raw uploaded noise/weather files.",
    )

    app_host: str = Field(default="127.0.0.1")
    app_port: int = Field(default=8765)
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173",
        description="Comma-separated list of allowed CORS origins.",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def supabase_auth_key(self) -> str:
        """Key passed to ``create_client`` for Storage (and any other Supabase APIs)."""
        sr = self.supabase_service_role_key.strip()
        api = self.supabase_api_key.strip()
        if _is_usable_supabase_api_key(sr):
            return sr
        if _is_usable_supabase_api_key(api):
            return api
        raise ValueError(
            "Set SUPABASE_SERVICE_ROLE_KEY (service_role JWT starting with eyJ) "
            "or SUPABASE_API_KEY (secret key starting with sb_secret_). "
            "Find them under Project Settings > API in the Supabase dashboard."
        )

    @model_validator(mode="after")
    def _validate_supabase_auth(self) -> Settings:
        _ = self.supabase_auth_key
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
