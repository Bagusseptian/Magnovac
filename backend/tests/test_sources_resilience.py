from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

import app.main as main_mod  # noqa: E402
from app.models import DataMode  # noqa: E402
from app.sources.magma import MagmaSource  # noqa: E402
from app.sources.replay import ReplaySource  # noqa: E402


SAMPLE_MAGMA_HTML = """
<html><body>
<div class="timeline-item">
  <div class="timeline-time"><small>Periode 12:00 - 18:00 WIB</small></div>
  <div class="timeline-body">
    <p class="timeline-title"><a href="#">Merapi</a>
      <span class="badge bg-orange tx-white">Level III (Siaga)</span>
    </p>
    <p class="timeline-author">Dibuat oleh <span>Pengamat</span></p>
    <div class="card"><p>Teramati guguran lava dan angin ke arah tenggara.</p>
      <a href="https://magma.esdm.go.id/v1/gunung-api/laporan/332604?signature=abc" class="card-link">Detail</a>
    </div>
  </div>
</div>
</body></html>
"""


def test_magma_source_handles_timeout_and_parses_html(monkeypatch):
    source = MagmaSource(base_url="https://magma.esdm.go.id", timeout_seconds=1.0)

    class TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *args, **kwargs):
            raise httpx.ReadTimeout("Timed out")

    monkeypatch.setattr(httpx, "AsyncClient", TimeoutClient)
    fail_res = asyncio.run(source.fetch_latest("merapi"))
    assert fail_res.ok is False
    assert fail_res.error_message is not None

    parsed = source._parse_laporan_html(SAMPLE_MAGMA_HTML, "merapi", "merapi")
    assert parsed is not None
    assert parsed.level == 3
    assert parsed.report_id == "MAGMA-332604"
    assert parsed.parameter_set.wind_direction_label == "Tenggara"


def test_replay_source_loads_all_scenarios():
    replay = ReplaySource(scenarios_dir=BACKEND_ROOT / "data" / "scenarios")
    scenarios = {s["scenario_id"] for s in replay.list_scenarios()}
    assert {"normal", "eskalasi_bertahap", "darurat"}.issubset(scenarios)

    replay.load_scenario("eskalasi_bertahap")
    assert replay.get_status().total_steps == 7
    res = asyncio.run(replay.fetch_latest("merapi"))
    assert res.ok is True
    assert res.observation is not None
    assert res.observation.mode == DataMode.SIMULATION


def test_api_replay_and_live_test_confirmation():
    with TestClient(main_mod.app) as client:
        assert client.get("/api/health").status_code == 200

        # Uji notifikasi LIVE tanpa konfirmasi harus ditolak (HTTP 400)
        res_block = client.post("/api/iot/test", json={"mode": "LIVE", "level": 3, "confirmed_live": False})
        assert res_block.status_code == 400

        # Uji notifikasi SIMULATION berhasil
        res_sim = client.post("/api/iot/test", json={"mode": "SIMULATION", "level": 3})
        assert res_sim.status_code == 200
        assert res_sim.json()["event"]["mode"] == "SIMULATION"
        assert res_sim.json()["event"]["pattern"].startswith("SIM_")

        # Muat dan majukan skenario eskalasi_bertahap
        r1 = client.post("/api/replay/control", json={"action": "load", "scenario": "eskalasi_bertahap"})
        assert r1.status_code == 200
        assert r1.json()["current_state"]["confirmed_level"] == 1

        # Step 2 (siklus 1 Level II) + Step 3 (siklus 2 Level II -> terkonfirmasi)
        client.post("/api/replay/control", json={"action": "step"})
        r3 = client.post("/api/replay/control", json={"action": "step"})
        assert r3.status_code == 200
        assert r3.json()["current_state"]["confirmed_level"] == 2
