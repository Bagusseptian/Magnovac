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


def test_device_online_receives_current_level(monkeypatch):
    """Perangkat yang baru tersambung langsung menerima level yang sedang berlaku (bukan diam di Level I)."""
    from app.models import CurrentStateRow
    get_active_mode = main_mod.get_active_mode

    sent = []
    monkeypatch.setattr(main_mod.mqtt_dispatcher, "publish_notification", lambda ev: sent.append(ev) or True)
    with TestClient(main_mod.app):
        with SessionLocal() as db:
            mode = get_active_mode(db)
            state = (
                db.query(CurrentStateRow)
                .filter(CurrentStateRow.volcano_id == "merapi", CurrentStateRow.mode == mode.value)
                .first()
            )
            assert state is not None
            old, old_report = state.confirmed_level, state.report_id
            state.confirmed_level = 3
            state.report_id = f"{mode.value}-INIT-001"
            db.commit()
        try:
            # Belum ada data asli: perangkat tidak diberi Level karangan, tetap menunggu
            asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "ONLINE"))
            assert sent == []
            with SessionLocal() as db:
                db.query(CurrentStateRow).filter(
                    CurrentStateRow.volcano_id == "merapi", CurrentStateRow.mode == mode.value
                ).update({"report_id": "MAGMA-V2-MER-UJI"})
                db.commit()
            asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "ONLINE"))
            assert len(sent) == 1
            ev = sent[0]
            assert ev.event_id.startswith("sync-") and ev.level == 3
            assert ev.pattern == main_mod.compute_device_pattern(mode, 3)
            sent.clear()
            asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "OFFLINE"))
            assert sent == []
        finally:
            with SessionLocal() as db:
                row = (
                    db.query(CurrentStateRow)
                    .filter(CurrentStateRow.volcano_id == "merapi", CurrentStateRow.mode == mode.value)
                    .first()
                )
                row.confirmed_level = old
                row.report_id = old_report
                db.commit()


def test_heartbeat_restores_online_after_stale_offline(monkeypatch):
    """OFFLINE basi dari sesi lama tidak boleh membuat perangkat yang masih berdetak tampil terputus."""
    from app.models import DeviceRow

    sent = []
    monkeypatch.setattr(main_mod.mqtt_dispatcher, "publish_notification", lambda ev: sent.append(ev) or True)
    with TestClient(main_mod.app):
        asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "ONLINE"))
        asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "OFFLINE"))
        sent.clear()
        asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "HEARTBEAT"))
        with SessionLocal() as db:
            assert db.query(DeviceRow).filter(DeviceRow.device_id == "esp32-dusun-01").one().status == "ONLINE"
        asyncio.run(main_mod.handle_mqtt_status("merapi", "esp32-dusun-01", "HEARTBEAT"))
        assert sent == []  # detak tidak memicu notifikasi ulang ke sirene


def test_mode_switch_syncs_devices_to_new_mode(monkeypatch):
    """Ganti mode: sirene menerima level mode yang baru aktif, bukan sisa pola mode lama."""
    sent = []
    monkeypatch.setattr(main_mod.mqtt_dispatcher, "publish_notification", lambda ev: sent.append(ev) or True)
    with TestClient(main_mod.app) as client:
        h = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        with SessionLocal() as db:
            start = main_mod.get_active_mode(db)
        other = "SIMULATION" if start.value == "LIVE" else "LIVE"
        from app.models import CurrentStateRow

        with SessionLocal() as db:
            rows = db.query(CurrentStateRow).filter(CurrentStateRow.volcano_id == main_mod.settings.default_volcano_id).all()
            saved = {r.id: r.report_id for r in rows}
            for r in rows:
                r.report_id = f"{r.mode}-UJI-NYATA"
            db.commit()
        try:
            assert client.post("/api/mode", json={"mode": other}, headers=h).status_code == 200
            syncs = [e for e in sent if e.event_id.startswith("sync-")]
            assert syncs and syncs[-1].mode.value == other
            assert syncs[-1].pattern == main_mod.compute_device_pattern(syncs[-1].mode, syncs[-1].level)
        finally:
            client.post("/api/mode", json={"mode": start.value}, headers=h)
            with SessionLocal() as db:
                for r in db.query(CurrentStateRow).filter(CurrentStateRow.id.in_(list(saved))).all():
                    r.report_id = saved[r.id]
                db.commit()


def test_first_real_data_without_level_change_reaches_waiting_devices(monkeypatch):
    """Data asli pertama yang tidak mengubah level tetap dikirim ke sirene yang masih menunggu."""
    from types import SimpleNamespace

    sent = []
    monkeypatch.setattr(main_mod.mqtt_dispatcher, "publish_notification", lambda ev: sent.append(ev) or True)
    with TestClient(main_mod.app):
        with SessionLocal() as db:
            mode = main_mod.get_active_mode(db)
            no_change = SimpleNamespace(notify_iot=False, emitted_event=None)
            main_mod._sync_after_first_data(db, "merapi", mode, False, no_change)
            assert sent == []  # bukan data pertama: tidak dikirim ulang
            from app.models import CurrentStateRow

            row = db.query(CurrentStateRow).filter(
                CurrentStateRow.volcano_id == "merapi", CurrentStateRow.mode == mode.value
            ).one()
            old_report, row.report_id = row.report_id, "MAGMA-V2-MER-UJI"
            db.commit()
            try:
                main_mod._sync_after_first_data(db, "merapi", mode, True, no_change)
                assert len(sent) == 1 and sent[0].event_id.startswith("sync-")
            finally:
                row.report_id = old_report
                db.commit()
