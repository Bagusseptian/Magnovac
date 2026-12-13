from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.models import (
    CurrentStateRow,
    CurrentStateSchema,
    DataMode,
    DeviceRow,
    DeviceSchema,
    EventRow,
    EventSchema,
    LEVEL_LABELS,
    ParameterSet,
    ParameterSetRow,
    SeismographReading,
    utc_now,
)
from app.sources.base import FetchResult, SourceObservation


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_device_pattern(mode: DataMode, level: int) -> str:
    """
    Pola perangkat berbeda per level dan per mode:
    - SIMULATION selalu memakai pola berkedip putus-putus tanpa sirine penuh.
    - LIVE memakai pola penuh sesuai tingkat bahaya.
    """
    if mode == DataMode.SIMULATION:
        return {
            1: "SIM_BLINK_SLOW_L1",
            2: "SIM_BLINK_DOUBLE_L2",
            3: "SIM_BLINK_CHIRP_L3",
            4: "SIM_BLINK_RAPID_CHIRP_L4",
        }.get(level, "SIM_BLINK_SLOW_L1")
    return {
        1: "LIVE_STEADY_L1",
        2: "LIVE_PULSE_L2",
        3: "LIVE_SIREN_ONCE_L3",
        4: "LIVE_SIREN_CONTINUOUS_L4",
    }.get(level, "LIVE_STEADY_L1")


def compute_urgency(level: int) -> str:
    return {
        1: "INFO",
        2: "ADVISORY",
        3: "ALERT",
        4: "CRITICAL",
    }.get(level, "INFO")


class RuleEvaluationResult:
    def __init__(
        self,
        state: CurrentStateSchema,
        emitted_event: Optional[EventSchema] = None,
        notify_iot: bool = False,
    ) -> None:
        self.state = state
        self.emitted_event = emitted_event
        self.notify_iot = notify_iot


class RuleEngine:
    """
    Rule Engine dengan validasi 2 siklus naik-level, histeresis penurunan,
    pencatatan anomali tunggal, dan isolasi penuh mode LIVE vs SIMULATION.
    """

    def __init__(self, event_expires_minutes: int = 15, required_streak: int = 2) -> None:
        self.event_expires_minutes = event_expires_minutes
        self.required_streak = required_streak

    def apply_fetch_result(
        self,
        db: Session,
        volcano_id: str,
        mode: DataMode,
        fetch_result: FetchResult,
        now: Optional[datetime] = None,
    ) -> RuleEvaluationResult:
        ts = ensure_utc(now or utc_now())
        state_row = (
            db.query(CurrentStateRow)
            .filter(CurrentStateRow.volcano_id == volcano_id, CurrentStateRow.mode == mode.value)
            .first()
        )
        if state_row is None:
            raise ValueError(f"State awal untuk ({volcano_id}, {mode.value}) tidak ditemukan.")

        if not fetch_result.ok or fetch_result.observation is None:
            return self._handle_fetch_failure(db, state_row, mode, fetch_result.error_message, ts)

        return self._handle_observation(db, state_row, fetch_result.observation, ts)

    def _handle_fetch_failure(
        self,
        db: Session,
        state_row: CurrentStateRow,
        mode: DataMode,
        error_message: Optional[str],
        ts: datetime,
    ) -> RuleEvaluationResult:
        state_row.is_stale = True
        state_row.fetch_error = error_message or "Sumber data tidak dapat diakses."
        state_row.updated_at = ts

        event_row = EventRow(
            event_id=f"evt-{uuid.uuid4().hex[:10]}",
            volcano_id=state_row.volcano_id,
            mode=mode.value,
            event_type="FETCH_FAILED",
            urgency="INFO",
            level=state_row.confirmed_level,
            pattern="NONE",
            message=state_row.fetch_error,
            issued_at=ts,
            expires_at=ts + timedelta(minutes=self.event_expires_minutes),
        )
        db.add(event_row)
        db.commit()
        db.refresh(state_row)

        return RuleEvaluationResult(
            state=self.to_state_schema(state_row, ts),
            emitted_event=self.to_event_schema(event_row),
            notify_iot=False,
        )

    def _handle_observation(
        self,
        db: Session,
        state_row: CurrentStateRow,
        obs: SourceObservation,
        ts: datetime,
    ) -> RuleEvaluationResult:
        mode = obs.mode
        # Simpan parameter_set khusus mode ini (terisolasi dari mode lain)
        param_row = (
            db.query(ParameterSetRow)
            .filter(ParameterSetRow.volcano_id == obs.volcano_id, ParameterSetRow.mode == mode.value)
            .first()
        )
        if param_row:
            param_row.payload_json = obs.parameter_set.model_dump_json()
            param_row.updated_at = ts
        else:
            db.add(
                ParameterSetRow(
                    volcano_id=obs.volcano_id,
                    mode=mode.value,
                    payload_json=obs.parameter_set.model_dump_json(),
                    updated_at=ts,
                )
            )

        # Baris awal "-INIT-" (server baru menyala) berisi Level I bawaan, bukan data resmi.
        was_initial = (state_row.report_id or "").endswith("-INIT-001")
        state_row.volcano_name = obs.volcano_name
        state_row.report_id = obs.report_id
        state_row.observed_at = ensure_utc(obs.observed_at)
        state_row.fetched_at = ts
        state_row.is_stale = False
        state_row.fetch_error = None
        state_row.activity_summary = obs.activity_summary
        state_row.wind_status = obs.wind_status
        state_row.ash_impact_status = obs.ash_impact_status
        state_row.agri_warning_active = obs.agri_warning_active
        if obs.seismograph is not None:
            state_row.seismograph_json = obs.seismograph.model_dump_json()
        else:
            # Tanpa bacaan seismik dari sumber: tandai "belum tersedia", jangan isi angka tebakan.
            state_row.seismograph_json = SeismographReading(
                amplitude_mm=0.0,
                frequency_hz=0.0,
                quake_count_6h=0,
                dominant_event="Belum tersedia",
                is_illustrative=True,
            ).model_dump_json()
        state_row.updated_at = ts

        confirmed = state_row.confirmed_level
        incoming = obs.level
        emitted_event: Optional[EventRow] = None
        notify_iot = False

        if was_initial and mode == DataMode.LIVE and incoming != confirmed:
            # Level resmi pertama adalah titik awal, bukan perubahan: langsung dipakai tanpa validasi 2 siklus.
            state_row.confirmed_level = incoming
            state_row.previous_level = incoming
            state_row.level_delta = 0
            state_row.pending_level = None
            state_row.pending_streak = 0
            state_row.iot_trigger_active = incoming >= 3
            confirmed = incoming

        if incoming == confirmed:
            # Cek apakah sebelumnya ada lonjakan tunggal naik level yang tidak berlanjut
            if state_row.pending_level is not None and state_row.pending_level > confirmed:
                spiked_lvl = state_row.pending_level
                state_row.anomaly_flag = True
                state_row.pending_level = None
                state_row.pending_streak = 0
                emitted_event = EventRow(
                    event_id=f"evt-{uuid.uuid4().hex[:10]}",
                    volcano_id=obs.volcano_id,
                    mode=mode.value,
                    event_type="ANOMALY_SINGLE_SPIKE",
                    urgency="INFO",
                    level=confirmed,
                    pattern="NONE",
                    message=(
                        f"Lonjakan tunggal ke Level {spiked_lvl} tidak berulang pada siklus berikutnya; "
                        f"dicatat sebagai anomali tanpa memicu peringatan."
                    ),
                    issued_at=ts,
                    expires_at=ts + timedelta(minutes=self.event_expires_minutes),
                )
                db.add(emitted_event)
            else:
                state_row.pending_level = None
                state_row.pending_streak = 0
                state_row.anomaly_flag = False

        elif incoming > confirmed:
            # Kenaikan level harus konsisten minimal 2 siklus berturut-turut
            if state_row.pending_level == incoming:
                state_row.pending_streak += 1
            else:
                state_row.pending_level = incoming
                state_row.pending_streak = 1

            if state_row.pending_streak >= self.required_streak:
                state_row.previous_level = confirmed
                state_row.confirmed_level = incoming
                state_row.level_delta = incoming - confirmed
                state_row.pending_level = None
                state_row.pending_streak = 0
                state_row.anomaly_flag = False
                state_row.iot_trigger_active = incoming >= 3

                pattern = compute_device_pattern(mode, incoming)
                notify_iot = incoming >= 2
                prefix = "[Simulasi] " if mode == DataMode.SIMULATION else ""
                emitted_event = EventRow(
                    event_id=f"evt-{uuid.uuid4().hex[:10]}",
                    volcano_id=obs.volcano_id,
                    mode=mode.value,
                    event_type="LEVEL_CONFIRMED",
                    urgency=compute_urgency(incoming),
                    level=incoming,
                    pattern=pattern,
                    message=(
                        f"{prefix}{obs.volcano_name} naik ke {LEVEL_LABELS[incoming]} "
                        f"(Level {incoming}) tervalidasi 2 siklus berturut-turut."
                    ),
                    issued_at=ts,
                    expires_at=ts + timedelta(minutes=self.event_expires_minutes),
                )
                db.add(emitted_event)

        else:
            # Penurunan level memakai histeresis (wajib bertahan stabil 2 siklus lebih rendah)
            if state_row.pending_level == incoming:
                state_row.pending_streak += 1
            else:
                state_row.pending_level = incoming
                state_row.pending_streak = 1

            if state_row.pending_streak >= self.required_streak:
                state_row.previous_level = confirmed
                state_row.confirmed_level = incoming
                state_row.level_delta = incoming - confirmed
                state_row.pending_level = None
                state_row.pending_streak = 0
                state_row.anomaly_flag = False
                state_row.iot_trigger_active = incoming >= 3

                pattern = compute_device_pattern(mode, incoming)
                notify_iot = True
                prefix = "[Simulasi] " if mode == DataMode.SIMULATION else ""
                emitted_event = EventRow(
                    event_id=f"evt-{uuid.uuid4().hex[:10]}",
                    volcano_id=obs.volcano_id,
                    mode=mode.value,
                    event_type="LEVEL_CONFIRMED",
                    urgency=compute_urgency(incoming),
                    level=incoming,
                    pattern=pattern,
                    message=(
                        f"{prefix}{obs.volcano_name} turun ke {LEVEL_LABELS[incoming]} "
                        f"(Level {incoming}) setelah stabil melewati histeresis."
                    ),
                    issued_at=ts,
                    expires_at=ts + timedelta(minutes=self.event_expires_minutes),
                )
                db.add(emitted_event)

        db.commit()
        db.refresh(state_row)
        if emitted_event:
            db.refresh(emitted_event)

        return RuleEvaluationResult(
            state=self.to_state_schema(state_row, ts),
            emitted_event=self.to_event_schema(emitted_event) if emitted_event else None,
            notify_iot=notify_iot,
        )

    def create_manual_test_event(
        self,
        db: Session,
        volcano_id: str,
        mode: DataMode,
        level: int,
        now: Optional[datetime] = None,
        event_type: str = "IOT_TEST",
        message: Optional[str] = None,
    ) -> EventSchema:
        ts = ensure_utc(now or utc_now())
        pattern = compute_device_pattern(mode, level)
        label = LEVEL_LABELS[level]
        prefix = "[Simulasi] " if mode == DataMode.SIMULATION else "[Peringatan Nyata] "
        row = EventRow(
            event_id=f"evt-{uuid.uuid4().hex[:10]}",
            volcano_id=volcano_id,
            mode=mode.value,
            event_type=event_type,
            urgency=compute_urgency(level),
            level=level,
            pattern=pattern,
            message=prefix + (message or f"Uji notifikasi perangkat IoT untuk {label} (Level {level})."),
            issued_at=ts,
            expires_at=ts + timedelta(minutes=self.event_expires_minutes),
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        return self.to_event_schema(row)

    @staticmethod
    def to_state_schema(row: CurrentStateRow, now: Optional[datetime] = None) -> CurrentStateSchema:
        ref = ensure_utc(now or utc_now())
        fetched = ensure_utc(row.fetched_at)
        stale_minutes = max(0, int((ref - fetched).total_seconds() // 60)) if row.is_stale else 0
        if row.seismograph_json:
            try:
                seis = SeismographReading.model_validate_json(row.seismograph_json)
            except Exception:
                seis = SeismographReading()
        else:
            seis = SeismographReading()

        return CurrentStateSchema(
            volcano_id=row.volcano_id,
            volcano_name=row.volcano_name,
            mode=DataMode(row.mode),
            report_id=row.report_id,
            confirmed_level=row.confirmed_level,
            level_label=LEVEL_LABELS.get(row.confirmed_level, "Normal"),
            pending_level=row.pending_level,
            pending_streak=row.pending_streak,
            previous_level=row.previous_level,
            level_delta=row.level_delta,
            observed_at=ensure_utc(row.observed_at),
            fetched_at=fetched,
            stale_minutes=stale_minutes,
            is_stale=row.is_stale,
            fetch_error=row.fetch_error,
            activity_summary=row.activity_summary,
            wind_status=row.wind_status,
            ash_impact_status=row.ash_impact_status,
            iot_trigger_active=row.iot_trigger_active,
            agri_warning_active=row.agri_warning_active,
            anomaly_flag=row.anomaly_flag,
            seismograph=seis,
            updated_at=ensure_utc(row.updated_at),
        )

    @staticmethod
    def to_event_schema(row: EventRow) -> EventSchema:
        return EventSchema(
            event_id=row.event_id,
            volcano_id=row.volcano_id,
            mode=DataMode(row.mode),
            event_type=row.event_type,
            urgency=row.urgency,
            level=row.level,
            pattern=row.pattern,
            message=row.message,
            issued_at=ensure_utc(row.issued_at),
            expires_at=ensure_utc(row.expires_at),
        )

    @staticmethod
    def to_device_schema(row: DeviceRow) -> DeviceSchema:
        return DeviceSchema(
            device_id=row.device_id,
            volcano_id=row.volcano_id,
            location_label=row.location_label,
            status="ONLINE" if row.status == "ONLINE" else "OFFLINE",
            last_ack_at=ensure_utc(row.last_ack_at) if row.last_ack_at else None,
            last_ack_event_id=row.last_ack_event_id,
            last_mode=DataMode(row.last_mode) if row.last_mode in ("LIVE", "SIMULATION") else DataMode.SIMULATION,
            last_level=row.last_level,
            rssi=row.rssi,
            last_seen_at=ensure_utc(row.last_seen_at) if row.last_seen_at else None,
        )
