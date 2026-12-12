"""Uji perbaikan audit v2.5: perangkat MQTT tak terdaftar, pos evakuasi, token setelah ganti sandi, batas login."""
from __future__ import annotations

import asyncio
import os
import sys
import uuid
from pathlib import Path

os.environ.setdefault("APP_ENV", "test")

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

import app.main as main_mod  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import DeviceRow  # noqa: E402


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def test_unregistered_mqtt_device_is_ignored():
    with TestClient(main_mod.app):
        fake_id = f"iseng-{uuid.uuid4().hex[:6]}"
        asyncio.run(main_mod.handle_mqtt_status("merapi", fake_id, "ONLINE"))
        asyncio.run(main_mod.handle_mqtt_ack("merapi", fake_id, {"event_id": "x", "level": 4}))
        with SessionLocal() as db:
            assert db.query(DeviceRow).filter(DeviceRow.device_id == fake_id).first() is None
            # Perangkat terdaftar (contoh Wokwi) tetap diperbarui
            asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "ONLINE"))
            db.expire_all()
            dev = db.query(DeviceRow).filter(DeviceRow.device_id == "esp32-dusun-01").first()
            assert dev is not None and dev.status == "ONLINE"


def test_regional_officer_cannot_change_shared_evacuation_posts(monkeypatch):
    monkeypatch.setattr(main_mod.settings, "officer_accounts", "posko-uji-kld:sandi-uji-kld-2026:KLD")
    name = f"Pos Uji {uuid.uuid4().hex[:4]}"
    post = {"name": name, "distance_km": 9, "route": "Jalur uji", "capacity": 50, "lat": -7.6, "lon": 110.4}
    zone = {"name": f"Zona {name}", "sector": "Barat", "min_distance_km": 12, "notes": "uji"}
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        regional = _login(client, "posko-uji-kld", "sandi-uji-kld-2026")

        assert client.post("/api/evacuation-posts", json=post, headers=regional).status_code == 403
        assert client.post("/api/shelter-zones", json=zone, headers=regional).status_code == 403

        assert client.post("/api/evacuation-posts", json=post, headers=national).status_code == 200
        res = client.delete("/api/evacuation-posts", params={"name": name}, headers=regional)
        assert res.status_code == 403 and "Admin Pusat" in res.json()["detail"]
        assert client.delete("/api/evacuation-posts", params={"name": name}, headers=national).status_code == 200


def test_old_token_rejected_after_password_change():
    tag = uuid.uuid4().hex[:6]
    uname = f"posko{tag}"
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        created = client.post(
            "/api/admin/officers",
            json={"username": uname, "password": "sandi-lama-2026", "scope": "MER"},
            headers=national,
        )
        assert created.status_code == 200, created.text
        old = _login(client, uname, "sandi-lama-2026")
        assert client.get("/api/admin/alerts", headers=old).status_code == 200

        assert client.patch(f"/api/admin/officers/{uname}", json={"password": "sandi-baru-2026"}, headers=national).status_code == 200
        res = client.get("/api/admin/alerts", headers=old)
        assert res.status_code == 401 and "kata sandi diganti" in res.json()["detail"]

        new = _login(client, uname, "sandi-baru-2026")
        assert client.get("/api/admin/alerts", headers=new).status_code == 200
        # Akun utama dari .env tetap bisa dipakai
        assert client.get("/api/admin/alerts", headers=national).status_code == 200
        client.delete(f"/api/admin/officers/{uname}", headers=national)


def test_login_locked_after_five_wrong_passwords():
    uname = f"tebak{uuid.uuid4().hex[:6]}"
    with TestClient(main_mod.app) as client:
        for _ in range(main_mod.LOGIN_MAX_FAILS):
            assert client.post("/api/auth/login", json={"username": uname, "password": "salah-salah"}).status_code == 401
        res = client.post("/api/auth/login", json={"username": uname, "password": "salah-salah"})
        assert res.status_code == 429
        # Akun lain tidak ikut terkunci
        ok = client.post(
            "/api/auth/login",
            json={"username": main_mod.settings.admin_username, "password": main_mod.settings.admin_password},
        )
        assert ok.status_code == 200
    main_mod._login_fails.pop(uname, None)
