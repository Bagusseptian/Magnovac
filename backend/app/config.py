from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parent.parent.parent / ".env"
_BACKEND_ENV = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(_ROOT_ENV), str(_BACKEND_ENV), ".env"],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    database_url: str = "sqlite:///./data/magnovac.db"
    default_volcano_id: str = "merapi"
    live_poll_seconds: int = 60
    event_expires_minutes: int = 15

    # MAGMA Portal & Open API v2 PVMBG (kredensial wajib server-only di .env)
    magma_base_url: str = "https://magma.esdm.go.id"
    magma_api_base_url: str = "https://vsi.esdm.go.id/data"
    magma_app_id: str = ""
    magma_secret_key: str = ""
    magma_timeout_seconds: float = 8.0
    magma_cache_ttl_seconds: int = 120

    # Autentikasi petugas/admin posko (wajib untuk semua aksi admin)
    admin_username: str = "petugas"
    admin_password: str = "magnovac-posko-2026"
    officer_accounts: str = ""  # Format: user:pass:SCOPE;user2:pass2:SCOPE (SCOPE=NASIONAL atau kode gunung mis. MER)
    session_secret: str = "magnovac-local-dev-session-secret-change-in-prod"

    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    mqtt_server_user: str = "magma_server"
    mqtt_server_pass: str = "dev_server_pass_change_me"
    # Awalan topik, mis. "tukangrongsok-magnovac" -> tukangrongsok-magnovac/gunung/merapi/notif.
    # Wajib diisi saat memakai broker publik (mis. broker.hivemq.com untuk demo Wokwi) agar tidak
    # bertabrakan dengan pengguna lain. Kosong = topik asli gunung/... (Mosquitto sendiri).
    mqtt_topic_prefix: str = ""

    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> List[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def data_dir(self) -> Path:
        return Path(__file__).resolve().parent.parent / "data"

    @property
    def resolved_database_url(self) -> str:
        raw = self.database_url.strip()
        if raw in ("sqlite:///./data/magnovac.db", "sqlite:///./data/magma_bridge.db"):
            new_db = self.data_dir / "magnovac.db"
            legacy_db = self.data_dir / "magma_bridge.db"  # nama lama (MAGMA-Bridge) tetap dipakai bila sudah berisi data
            chosen = legacy_db if (legacy_db.exists() and not new_db.exists()) else new_db
            return f"sqlite:///{chosen.resolve().as_posix()}"
        return raw


@lru_cache
def get_settings() -> Settings:
    return Settings()
