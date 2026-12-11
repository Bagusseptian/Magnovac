"""Uji Smart Alert berbasis lokasi, akun petugas per wilayah, dan laporan korban/pengungsi."""
from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path

os.environ.setdefault("APP_ENV", "test")

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

import app.main as main_mod  # noqa: E402

MERAPI = (-7.542, 110.442)


def _login(client: TestClient, username: str, password: str) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def test_location_targeted_alert_ack_and_officer_scope(monkeypatch):
    monkeypatch.setattr(main_mod.settings, "officer_accounts", "posko-uji-mer:sandi-uji-mer-2026:MER")
    tag = uuid.uuid4().hex[:6]
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)

        created = client.post(
            "/api/alerts",
            json={
                "volcano_id": "merapi",
                "volcano_code": "MER",
                "volcano_name": "Gunung Merapi",
                "level": 3,
                "title": f"Uji radius {tag}",
                "summary": "Uji penargetan lokasi.",
                "official_recommendation": "Teks rekomendasi resmi PVMBG ditampilkan utuh.",
                "target_area": "Radius 10 km dari puncak Merapi",
                "target_recipients": 0,
                "target_lat": MERAPI[0],
                "target_lon": MERAPI[1],
                "target_radius_km": 10,
                "mode": "SIMULATION",
            },
            headers=national,
        )
        assert created.status_code == 200, created.text
        alert_id = created.json()["id"]

        # Warga di Kaliadem (±6,6 km) menerima alert; warga Jakarta tidak
        near = client.get("/api/alerts", params={"lat": -7.601, "lng": 110.448}).json()["alerts"]
        mine = next(a for a in near if a["id"] == alert_id)
        assert mine["is_targeted_to_you"] is True
        assert 5.0 < mine["distance_km"] < 8.0
        assert mine["recent_acks"] == []  # data warga lain tidak bocor ke publik

        far = client.get("/api/alerts", params={"lat": -6.2088, "lng": 106.8456}).json()["alerts"]
        assert next(a for a in far if a["id"] == alert_id)["is_targeted_to_you"] is False

        # Konfirmasi idempoten + lokasi dibulatkan 3 desimal
        body = {
            "client_token": f"hp-{tag}",
            "recipient_name": f"Warga {tag}",
            "area_label": "Kaliadem",
            "condition_status": "BUTUH_BANTUAN",
            "notes": "Lansia perlu dijemput",
            "lat": -7.601234,
            "lon": 110.448765,
        }
        assert client.post(f"/api/alerts/{alert_id}/ack", json=body).json()["ack_count"] == 1
        again = client.post(f"/api/alerts/{alert_id}/ack", json=body).json()
        assert again["ack_count"] == 1 and again["already_acknowledged"] is True

        overview = client.get("/api/admin/overview", headers=national).json()
        row = next(r for r in overview["need_help"] if r["recipient_name"] == f"Warga {tag}")
        assert row["lat"] == -7.601 and row["lon"] == 110.449
        assert row["distance_to_volcano_km"] is not None

        # Petugas wilayah MER hanya boleh mengurus Merapi
        regional = _login(client, "posko-uji-mer", "sandi-uji-mer-2026")
        assert client.get("/api/auth/me", headers=regional).status_code == 200
        blocked = client.post(
            "/api/alerts",
            json={
                "volcano_id": "semeru",
                "volcano_code": "SMR",
                "volcano_name": "Gunung Semeru",
                "level": 3,
                "title": "Tidak boleh",
                "summary": "Di luar wilayah.",
                "official_recommendation": "Rekomendasi.",
                "target_lat": -8.108,
                "target_lon": 112.922,
                "mode": "SIMULATION",
            },
            headers=regional,
        )
        assert blocked.status_code == 403
        scoped = client.get("/api/admin/alerts", headers=regional).json()
        assert scoped["scope"] == "MER"
        assert all((a.get("volcano_code") or "") == "MER" for a in scoped["alerts"])


def test_incident_reports_scope_and_verification(monkeypatch):
    monkeypatch.setattr(main_mod.settings, "officer_accounts", "posko-uji-mer:sandi-uji-mer-2026:MER")
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        regional = _login(client, "posko-uji-mer", "sandi-uji-mer-2026")

        # Publik tidak bisa membaca data korban
        assert client.get("/api/admin/incident-reports").status_code == 401

        payload = {
            "volcano_code": "MER",
            "area_label": "Dsn. Uji",
            "deaths": 0,
            "missing": 1,
            "injured": 2,
            "evacuated": 40,
            "safe_count": 120,
            "shelter_name": "Balai Desa Uji",
            "notes": "",
            "source_note": "Relawan posko (uji)",
        }
        created = client.post("/api/admin/incident-reports", json=payload, headers=regional)
        assert created.status_code == 200, created.text
        rep_id = created.json()["id"]
        assert created.json()["verification"] == "BELUM_TERVERIFIKASI"

        assert (
            client.post("/api/admin/incident-reports", json={**payload, "volcano_code": "SMR"}, headers=regional).status_code
            == 403
        )
        # Hanya admin nasional yang boleh memverifikasi
        assert (
            client.patch(f"/api/admin/incident-reports/{rep_id}", json={"verification": "TERVERIFIKASI"}, headers=regional).status_code
            == 403
        )
        before = client.get("/api/admin/incident-reports", headers=national).json()
        ok = client.patch(f"/api/admin/incident-reports/{rep_id}", json={"verification": "TERVERIFIKASI"}, headers=national)
        assert ok.status_code == 200
        after = client.get("/api/admin/incident-reports", headers=national).json()
        assert after["totals_verified"]["evacuated"] == before["totals_verified"]["evacuated"] + 40
        assert after["totals_all"]["evacuated"] == before["totals_all"]["evacuated"]

        assert client.delete(f"/api/admin/incident-reports/{rep_id}", headers=regional).status_code == 200


def test_officer_accounts_managed_from_dashboard():
    tag = uuid.uuid4().hex[:6]
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        uname = f"posko-smr-{tag}"
        created = client.post(
            "/api/admin/officers",
            json={"username": uname, "display_name": "Posko Semeru", "password": "sandi-semeru-2026", "scope": "SMR"},
            headers=national,
        )
        assert created.status_code == 200, created.text
        listed = client.get("/api/admin/officers", headers=national).json()["officers"]
        assert any(o["username"] == uname and o["source"] == "DASBOR" for o in listed)
        assert all("password" not in o and "password_hash" not in o for o in listed)

        # Duplikat ditolak, cakupan asing ditolak
        assert client.post("/api/admin/officers", json={"username": uname, "password": "sandi-semeru-2026", "scope": "SMR"}, headers=national).status_code == 409
        assert client.post("/api/admin/officers", json={"username": f"x{tag}", "password": "sandi-semeru-2026", "scope": "ZZZ"}, headers=national).status_code == 422

        officer = _login(client, uname, "sandi-semeru-2026")
        assert client.get("/api/auth/me", headers=officer).json()["scope"] == "SMR"
        # Petugas wilayah tidak boleh mengelola akun
        assert client.get("/api/admin/officers", headers=officer).status_code == 403

        # Setelah dinonaktifkan, token lama langsung tidak berlaku
        assert client.patch(f"/api/admin/officers/{uname}", json={"active": False}, headers=national).status_code == 200
        assert client.get("/api/admin/alerts", headers=officer).status_code == 401
        assert client.post("/api/auth/login", json={"username": uname, "password": "sandi-semeru-2026"}).status_code == 401
        assert client.delete(f"/api/admin/officers/{uname}", headers=national).status_code == 200


def test_public_alert_list_reports_own_acknowledgement():
    tag = uuid.uuid4().hex[:6]
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        long_rec = "Rekomendasi resmi PVMBG yang panjang. " * 80  # > 2000 karakter tetap diterima utuh
        created = client.post(
            "/api/alerts",
            json={
                "volcano_id": "merapi", "volcano_code": "MER", "volcano_name": "Gunung Merapi", "level": 3,
                "title": f"Uji ack {tag}", "summary": "Uji.", "official_recommendation": long_rec,
                "target_recipients": 0, "target_lat": MERAPI[0], "target_lon": MERAPI[1], "target_radius_km": 10,
                "mode": "SIMULATION",
            },
            headers=national,
        )
        assert created.status_code == 200, created.text
        alert_id = created.json()["id"]
        tok = f"hp-{tag}"
        params = {"lat": -7.601, "lng": 110.448, "client_token": tok}
        before = next(a for a in client.get("/api/alerts", params=params).json()["alerts"] if a["id"] == alert_id)
        assert before["you_acknowledged"] is False
        client.post(f"/api/alerts/{alert_id}/ack", json={"client_token": tok, "recipient_name": "Warga", "area_label": "Kaliadem", "condition_status": "SIAGA_EVAKUASI"})
        after = next(a for a in client.get("/api/alerts", params=params).json()["alerts"] if a["id"] == alert_id)
        assert after["you_acknowledged"] is True and after["your_condition"] == "SIAGA_EVAKUASI"
        assert client.get("/api/health").json()["api_version"] == main_mod.API_VERSION


def test_neighbours_with_default_name_do_not_overwrite_each_other():
    """Dua HP berbeda, nama & area sama (nama bawaan): dua jawaban terpisah, 'Butuh Bantuan' tidak hilang."""
    tag = uuid.uuid4().hex[:6]
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        created = client.post(
            "/api/alerts",
            json={
                "volcano_id": "merapi", "volcano_code": "MER", "volcano_name": "Gunung Merapi", "level": 3,
                "title": f"Uji tetangga {tag}", "summary": "Uji.", "official_recommendation": "Rekomendasi.",
                "target_recipients": 0, "target_lat": MERAPI[0], "target_lon": MERAPI[1], "target_radius_km": 10,
                "mode": "SIMULATION",
            },
            headers=national,
        )
        assert created.status_code == 200, created.text
        alert_id = created.json()["id"]

        same = {"recipient_name": "Warga Sekitar", "area_label": "Kaliadem"}
        client.post(f"/api/alerts/{alert_id}/ack", json={**same, "client_token": f"hp-a-{tag}", "condition_status": "BUTUH_BANTUAN"})
        res = client.post(f"/api/alerts/{alert_id}/ack", json={**same, "client_token": f"hp-b-{tag}", "condition_status": "AMAN"}).json()
        assert res["ack_count"] == 2
        assert res["already_acknowledged"] is False
        assert res["ack_need_help"] == 1 and res["ack_safe"] == 1

        # Tanpa token pun tidak menimpa jawaban lain
        res = client.post(f"/api/alerts/{alert_id}/ack", json={**same, "condition_status": "AMAN"}).json()
        assert res["ack_count"] == 3 and res["ack_need_help"] == 1


def test_regional_officer_cannot_change_global_mode_or_other_volcano_data(monkeypatch):
    """Posko MER tidak boleh mengganti mode seluruh aplikasi, dan hanya boleh mengurus tugas/perangkat Merapi."""
    monkeypatch.setattr(main_mod.settings, "officer_accounts", "posko-uji-mer:sandi-uji-mer-2026:MER")
    tag = uuid.uuid4().hex[:6]
    with TestClient(main_mod.app) as client:
        national = _login(client, main_mod.settings.admin_username, main_mod.settings.admin_password)
        regional = _login(client, "posko-uji-mer", "sandi-uji-mer-2026")

        # Mode, live poll, dan skenario berlaku global: hanya Admin Pusat
        assert client.post("/api/mode", json={"mode": "SIMULATION"}, headers=regional).status_code == 403
        assert client.post("/api/live/poll", headers=regional).status_code == 403
        assert client.post("/api/replay/control", json={"action": "pause"}, headers=regional).status_code == 403
        assert client.post("/api/mode", json={"mode": "SIMULATION"}, headers=national).status_code == 200

        task = {"title": f"Tugas uji {tag}", "assignee": "Relawan", "target_area": "Desa uji"}
        smr_task = client.post("/api/mitigation/tasks", json={**task, "volcano_id": "semeru"}, headers=national).json()["id"]
        assert client.post("/api/mitigation/tasks", json={**task, "volcano_id": "semeru"}, headers=regional).status_code == 403
        assert client.patch(f"/api/mitigation/tasks/{smr_task}", json={"status": "SELESAI"}, headers=regional).status_code == 403
        assert client.delete(f"/api/mitigation/tasks/{smr_task}", headers=regional).status_code == 403

        mer = client.post("/api/mitigation/tasks", json={**task, "volcano_id": "merapi"}, headers=regional)
        assert mer.status_code == 200, mer.text
        assert client.delete(f"/api/mitigation/tasks/{mer.json()['id']}", headers=regional).status_code == 200
        assert client.delete(f"/api/mitigation/tasks/{smr_task}", headers=national).status_code == 200

        dev = {"device_id": f"uji-smr-{tag}", "location_label": "Dusun uji", "volcano_id": "semeru"}
        assert client.post("/api/devices", json=dev, headers=regional).status_code == 403
        assert client.post("/api/devices", json=dev, headers=national).status_code == 200
        assert client.delete(f"/api/devices/{dev['device_id']}", headers=regional).status_code == 403
        assert client.delete(f"/api/devices/{dev['device_id']}", headers=national).status_code == 200
        assert client.post("/api/iot/test", json={"volcano_id": "semeru"}, headers=regional).status_code == 403
