"""Skenario simulasi: alert latihan otomatis hanya saat naik ke Level IV (Awas)."""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

import app.main as main_mod  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import AlertRow  # noqa: E402


def _result(level: int, delta: int, event_type: str = "LEVEL_CONFIRMED") -> SimpleNamespace:
    return SimpleNamespace(
        emitted_event=SimpleNamespace(event_type=event_type, level=level),
        state=SimpleNamespace(level_delta=delta),
    )


def _fetch(level_four_rec: str = "Evakuasi penuh ke Lapangan Wukirsari (contoh data).") -> SimpleNamespace:
    zones = [
        SimpleNamespace(level=3, recommendation="Siapkan tas siaga."),
        SimpleNamespace(level=4, recommendation=level_four_rec),
    ]
    obs = SimpleNamespace(volcano_id="merapi", volcano_name="Gunung Merapi", parameter_set=SimpleNamespace(hazard_zones=zones))
    return SimpleNamespace(observation=obs)


def test_drill_alert_only_when_rising_to_awas():
    with TestClient(main_mod.app):
        with SessionLocal() as db:
            before = db.query(AlertRow).count()

            # Naik ke Level III, Level IV tanpa kenaikan, dan anomali tunggal: tidak ada alert otomatis
            assert main_mod._create_drill_alert_on_awas(db, _result(3, 1), _fetch()) is None
            assert main_mod._create_drill_alert_on_awas(db, _result(4, 0), _fetch()) is None
            assert main_mod._create_drill_alert_on_awas(db, _result(4, 1, "ANOMALY_SINGLE_SPIKE"), _fetch()) is None
            assert db.query(AlertRow).count() == before

            row = main_mod._create_drill_alert_on_awas(db, _result(4, 1), _fetch())
            assert row is not None
            assert row.level == 4
            assert row.mode == "SIMULATION"
            assert row.title.startswith("[LATIHAN]")
            assert row.official_recommendation.startswith("Latihan Level IV (Awas): Evakuasi penuh")
            assert (row.target_lat, row.target_lon, row.target_radius_km) == (-7.542, 110.442, 20.0)
            assert db.query(AlertRow).count() == before + 1


def test_drill_awas_alert_reaches_resident_within_radius():
    with TestClient(main_mod.app) as client:
        with SessionLocal() as db:
            row = main_mod._create_drill_alert_on_awas(db, _result(4, 2), _fetch())
            alert_id = row.id
        # Pakem, Sleman: ±16 km dari puncak, di dalam radius latihan 20 km
        res = client.get("/api/alerts", params={"lat": -7.685, "lng": 110.415, "client_token": "uji-drill-awas"})
        assert res.status_code == 200
        mine = [a for a in res.json()["alerts"] if a["id"] == alert_id]
        assert mine and mine[0]["is_targeted_to_you"] is True
        assert mine[0]["mode"] == "SIMULATION"


def test_play_after_scenario_finished_restarts_from_first_step():
    with TestClient(main_mod.app) as client:
        res = client.post(
            "/api/auth/login",
            json={"username": main_mod.settings.admin_username, "password": main_mod.settings.admin_password},
        )
        headers = {"Authorization": f"Bearer {res.json()['token']}"}
        client.post("/api/mode", json={"mode": "SIMULATION"}, headers=headers)
        client.post("/api/replay/control", json={"action": "load", "scenario": "darurat"}, headers=headers)
        src = main_mod.replay_source
        while src.advance_step():
            pass
        assert src.step_index == len(src.steps) - 1

        played = client.post("/api/replay/control", json={"action": "play"}, headers=headers)
        assert played.status_code == 200, played.text
        replay = played.json()["replay"]
        assert replay["playing"] is True
        assert replay["current_step"] == 1
        client.post("/api/replay/control", json={"action": "pause"}, headers=headers)
