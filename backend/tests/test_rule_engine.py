from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parent.parent
TEST_DB = BACKEND_ROOT / "tests" / "test_phase1.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

sys.path.insert(0, str(BACKEND_ROOT))

from app.database import SessionLocal, default_parameter_set, init_db  # noqa: E402
from app.models import Base, CurrentStateRow, DataMode, EventRow  # noqa: E402
from app.database import engine  # noqa: E402
from app.rule_engine import RuleEngine  # noqa: E402
from app.sources.base import FetchResult, SourceObservation  # noqa: E402


@pytest.fixture(autouse=True)
def clean_db():
    Base.metadata.drop_all(bind=engine)
    init_db()
    yield
    Base.metadata.drop_all(bind=engine)


def make_obs(level: int, mode: DataMode = DataMode.LIVE, report_id: str = "R-1") -> SourceObservation:
    param = default_parameter_set("merapi").model_copy(update={"level": level})
    return SourceObservation(
        volcano_id="merapi",
        volcano_name="Gunung Merapi",
        mode=mode,
        report_id=report_id,
        observed_at=datetime.now(timezone.utc),
        level=level,
        activity_summary=f"Aktivitas level {level}",
        wind_status="Angin ke tenggara",
        ash_impact_status="Abu minimal",
        agri_warning_active=level >= 3,
        parameter_set=param,
    )


def test_escalation_requires_two_consecutive_cycles():
    engine_rule = RuleEngine(required_streak=2)
    with SessionLocal() as db:
        engine_rule.apply_fetch_result(  # data resmi pertama: Level I menjadi titik awal
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(1, DataMode.LIVE, "R-1"))
        )
        # Siklus 1: terbaca naik ke Level 3 -> belum boleh konfirmasi atau memicu IoT
        res1 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(3, DataMode.LIVE, "R-3A"))
        )
        assert res1.state.confirmed_level == 1
        assert res1.state.pending_level == 3
        assert res1.state.pending_streak == 1
        assert res1.notify_iot is False
        assert res1.emitted_event is None

        # Siklus 2: konsisten terbaca Level 3 -> terkonfirmasi dan memicu IoT pola LIVE
        res2 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(3, DataMode.LIVE, "R-3B"))
        )
        assert res2.state.confirmed_level == 3
        assert res2.state.previous_level == 1
        assert res2.state.level_delta == 2
        assert res2.notify_iot is True
        assert res2.emitted_event is not None
        assert res2.emitted_event.pattern == "LIVE_SIREN_ONCE_L3"


def test_single_spike_logged_as_anomaly_without_alarm():
    engine_rule = RuleEngine(required_streak=2)
    with SessionLocal() as db:
        engine_rule.apply_fetch_result(  # data resmi pertama: Level I menjadi titik awal
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(1, DataMode.LIVE, "R-1"))
        )
        # Lonjakan tunggal Level 4
        res1 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(4, DataMode.LIVE, "R-SPIKE"))
        )
        assert res1.state.confirmed_level == 1
        assert res1.notify_iot is False

        # Siklus berikutnya kembali Level 1 -> dicatat sebagai ANOMALY_SINGLE_SPIKE, tanpa alarm
        res2 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(1, DataMode.LIVE, "R-BACK"))
        )
        assert res2.state.confirmed_level == 1
        assert res2.state.anomaly_flag is True
        assert res2.notify_iot is False
        assert res2.emitted_event is not None
        assert res2.emitted_event.event_type == "ANOMALY_SINGLE_SPIKE"


def test_deescalation_uses_hysteresis():
    engine_rule = RuleEngine(required_streak=2)
    with SessionLocal() as db:
        # Naikkan dulu ke Level 3 secara valid (2 siklus)
        engine_rule.apply_fetch_result(db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(3, DataMode.LIVE, "A")))
        engine_rule.apply_fetch_result(db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(3, DataMode.LIVE, "B")))

        # Penurunan siklus 1 ke Level 2 -> ditahan di Level 3 oleh histeresis
        res_down1 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(2, DataMode.LIVE, "C"))
        )
        assert res_down1.state.confirmed_level == 3
        assert res_down1.state.pending_level == 2
        assert res_down1.notify_iot is False

        # Penurunan siklus 2 stabil di Level 2 -> turun terkonfirmasi
        res_down2 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(2, DataMode.LIVE, "D"))
        )
        assert res_down2.state.confirmed_level == 2
        assert res_down2.state.level_delta == -1
        assert res_down2.notify_iot is True


def test_fetch_failure_preserves_state_and_marks_stale_without_alarm():
    engine_rule = RuleEngine(required_streak=2)
    t0 = datetime(2026, 12, 8, 10, 0, tzinfo=timezone.utc)
    with SessionLocal() as db:
        engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(2, DataMode.LIVE, "OK-1")), now=t0
        )
        engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(2, DataMode.LIVE, "OK-2")), now=t0
        )

        t_later = t0 + timedelta(minutes=12)
        res_fail = engine_rule.apply_fetch_result(
            db,
            "merapi",
            DataMode.LIVE,
            FetchResult(ok=False, error_message="Timeout ke server MAGMA PVMBG."),
            now=t_later,
        )
        assert res_fail.state.confirmed_level == 2
        assert res_fail.state.is_stale is True
        assert res_fail.state.stale_minutes == 12
        assert res_fail.notify_iot is False
        assert res_fail.emitted_event is not None
        assert res_fail.emitted_event.event_type == "FETCH_FAILED"


def test_simulation_and_live_are_isolated_at_data_level():
    engine_rule = RuleEngine(required_streak=2)
    with SessionLocal() as db:
        # Eskalasi ke Level 4 di mode SIMULATION
        engine_rule.apply_fetch_result(
            db, "merapi", DataMode.SIMULATION, FetchResult(ok=True, observation=make_obs(4, DataMode.SIMULATION, "S1"))
        )
        res_sim = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.SIMULATION, FetchResult(ok=True, observation=make_obs(4, DataMode.SIMULATION, "S2"))
        )
        assert res_sim.state.confirmed_level == 4
        assert res_sim.emitted_event is not None
        assert res_sim.emitted_event.pattern.startswith("SIM_")

        # Pastikan data mode LIVE tidak tersentuh sama sekali
        live_row = (
            db.query(CurrentStateRow)
            .filter(CurrentStateRow.volcano_id == "merapi", CurrentStateRow.mode == DataMode.LIVE.value)
            .first()
        )
        assert live_row is not None
        assert live_row.confirmed_level == 1
        assert db.query(EventRow).filter(EventRow.mode == DataMode.LIVE.value).count() == 0


def test_first_official_level_after_start_is_adopted_directly():
    # Setelah deploy baris awal berisi Level I bawaan; level resmi pertama tidak boleh menunggu 2 siklus.
    engine_rule = RuleEngine(required_streak=2)
    with SessionLocal() as db:
        res = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(3, DataMode.LIVE, "R-3"))
        )
        assert res.state.confirmed_level == 3
        assert res.state.pending_level is None
        assert res.emitted_event is None and res.notify_iot is False
        res2 = engine_rule.apply_fetch_result(
            db, "merapi", DataMode.LIVE, FetchResult(ok=True, observation=make_obs(4, DataMode.LIVE, "R-4"))
        )
        assert res2.state.confirmed_level == 3 and res2.state.pending_level == 4
