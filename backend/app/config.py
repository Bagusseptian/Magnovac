from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    database_url: str = "sqlite:///./data/magma_bridge.db"
    default_volcano_id: str = "merapi"
    live_poll_seconds: int = 60
    event_expires_minutes: int = 15

    magma_base_url: str = "https://magma.esdm.go.id"
    magma_timeout_seconds: float = 8.0

    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    mqtt_server_user: str = "magma_server"
    mqtt_server_pass: str = "dev_server_pass_change_me"

    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def data_dir(self) -> Path:
        return Path(__file__).resolve().parent.parent / "data"


@lru_cache
def get_settings() -> Settings:
    return Settings()
