from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import math
import os
import re
import threading
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import httpx
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.content_loader import ContentLoader
from app.database import SessionLocal, default_parameter_set, get_db, init_db
from app.danger_zones import parse_danger_zones
from app.models import (
    EventSchema,
    AdminLoginRequest,
    AdminSessionSchema,
    AlertAckRequest,
    AlertAckRow,
    AlertAckSchema,
    AlertRow,
    CreateAlertRequest,
    CreateDeviceRequest,
    CreateEvacuationPostRequest,
    CreateIncidentReportRequest,
    CreateMitigationTaskRequest,
    CreateOfficerRequest,
    CreateShelterZoneRequest,
    CurrentStateRow,
    DashboardPayload,
    DataMode,
    DeviceRow,
    EvacuationPost,
    EventRow,
    IncidentReportRow,
    IncidentReportSchema,
    IotTestRequest,
    MitigationTaskRow,
    MitigationTaskSchema,
    ModeRequest,
    OfficerAccountRow,
    ParameterSet,
    ParameterSetRow,
    ReplayControlRequest,
    ShelterSuggestion,
    SmartAlertSchema,
    SystemSettingRow,
    UpdateIncidentReportRequest,
    UpdateMitigationTaskRequest,
    utc_now,
)
from app.mqtt_dispatcher import MqttDispatcher
from app.rule_engine import RuleEngine, compute_device_pattern, ensure_utc
from app.sources.magma import MagmaSource
from app.sources.magma_v2 import magma_v2_client
from app.sources.replay import ReplaySource

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
# httpx mencatat URL lengkap setiap request pada level INFO, termasuk app_id & secret_key MAGMA di query
# login. Kredensial wajib server-only dan tidak boleh muncul di log/konsol (mis. saat rekam layar demo).
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
logger = logging.getLogger("magnovac.api")

settings = get_settings()
rule_engine = RuleEngine(event_expires_minutes=settings.event_expires_minutes, required_streak=2)
magma_source = MagmaSource(base_url=settings.magma_base_url, timeout_seconds=settings.magma_timeout_seconds)
replay_source = ReplaySource(scenarios_dir=settings.data_dir / "scenarios")
content_loader = ContentLoader(content_dir=settings.data_dir / "content")
mqtt_dispatcher = MqttDispatcher(settings=settings)

_sse_subscribers: set[asyncio.Queue[str]] = set()
_ws_clients: set[WebSocket] = set()
_last_replay_tick: float = 0.0
_scheduler: Optional[AsyncIOScheduler] = None
_volcano_report_cache: dict[str, tuple[float, dict[str, Any]]] = {}

REPLAY_INTERVAL_BY_SPEED = {
    1: 12.0,
    10: 1.8,
    60: 0.4,
}


def get_active_mode(db: Session) -> DataMode:
    row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "active_mode").first()
    if row and row.value in (DataMode.LIVE.value, DataMode.SIMULATION.value):
        return DataMode(row.value)
    return DataMode.SIMULATION


def set_active_mode(db: Session, mode: DataMode) -> DataMode:
    now = utc_now()
    row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "active_mode").first()
    if row:
        row.value = mode.value
        row.updated_at = now
    else:
        db.add(SystemSettingRow(key="active_mode", value=mode.value, updated_at=now))
    db.commit()
    return mode


def build_dashboard_payload(db: Session, mode: Optional[DataMode] = None) -> DashboardPayload:
    resolved_mode = mode or get_active_mode(db)
    volcano_id = settings.default_volcano_id

    param_row = (
        db.query(ParameterSetRow)
        .filter(ParameterSetRow.volcano_id == volcano_id, ParameterSetRow.mode == resolved_mode.value)
        .first()
    )
    param_set = (
        ParameterSet.model_validate_json(param_row.payload_json)
        if param_row
        else default_parameter_set(volcano_id)
    )
    custom_posts_row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_evacuation_posts").first()
    if custom_posts_row and custom_posts_row.value:
        try:
            raw_posts = json.loads(custom_posts_row.value)
            param_set = param_set.model_copy(
                update={"evacuation_posts": [EvacuationPost.model_validate(item) for item in raw_posts]}
            )
        except Exception:
            pass
    custom_shelter_row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_shelter_zones").first()
    if custom_shelter_row and custom_shelter_row.value:
        try:
            raw_shelters = json.loads(custom_shelter_row.value)
            param_set = param_set.model_copy(
                update={"shelter_zones": [ShelterSuggestion.model_validate(item) for item in raw_shelters]}
            )
        except Exception:
            pass
    elif not param_set.shelter_zones:
        param_set = param_set.model_copy(
            update={"shelter_zones": default_parameter_set(volcano_id).shelter_zones}
        )

    state_row = (
        db.query(CurrentStateRow)
        .filter(CurrentStateRow.volcano_id == volcano_id, CurrentStateRow.mode == resolved_mode.value)
        .first()
    )
    if state_row is None:
        init_db()
        state_row = (
            db.query(CurrentStateRow)
            .filter(CurrentStateRow.volcano_id == volcano_id, CurrentStateRow.mode == resolved_mode.value)
            .first()
        )

    devices = db.query(DeviceRow).order_by(DeviceRow.device_id.asc()).all()
    events = (
        db.query(EventRow)
        .filter(EventRow.mode == resolved_mode.value)
        .order_by(EventRow.issued_at.desc())
        .limit(25)
        .all()
    )

    return DashboardPayload(
        active_mode=resolved_mode,
        parameter_set=param_set,
        current_state=rule_engine.to_state_schema(state_row),
        devices=[rule_engine.to_device_schema(d) for d in devices],
        events=[rule_engine.to_event_schema(e) for e in events],
        replay=replay_source.get_status(),
        mqtt_connected=mqtt_dispatcher.connected,
    )


async def broadcast_dashboard_update() -> None:
    with SessionLocal() as db:
        payload = build_dashboard_payload(db)
    serialized = payload.model_dump_json()

    for queue in list(_sse_subscribers):
        try:
            queue.put_nowait(serialized)
        except asyncio.QueueFull:
            pass

    for ws in list(_ws_clients):
        try:
            await ws.send_text(serialized)
        except Exception:
            _ws_clients.discard(ws)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * (2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a))))


def _normalize_volcano_name(name: str) -> str:
    clean = re.sub(r"^\s*gunung\s+", "", (name or "").strip().lower())
    aliases = {"sindoro": "sundoro", "tangkuban": "tangkuban parahu", "tangkuban-parahu": "tangkuban parahu"}
    return aliases.get(clean, clean)


def _get_officer_accounts() -> list[tuple[str, str, str]]:
    """Daftar akun petugas: [(username, password, scope)]. Akun utama dari .env bertipe NASIONAL."""
    accounts: list[tuple[str, str, str]] = [
        (settings.admin_username, settings.admin_password, "NASIONAL")
    ]
    raw = (settings.officer_accounts or "").strip()
    if raw:
        for entry in raw.split(";"):
            parts = [p.strip() for p in entry.split(":")]
            if len(parts) >= 3 and parts[0] and parts[1]:
                accounts.append((parts[0], parts[1], parts[2].upper()))
    return accounts


API_VERSION = "2.4"
_PBKDF2_ROUNDS = 210_000


def _hash_password(password: str, salt_hex: Optional[str] = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else uuid.uuid4().bytes + uuid.uuid4().bytes
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _PBKDF2_ROUNDS)
    return digest.hex(), salt.hex()


def _env_usernames() -> set[str]:
    return {u for u, _, _ in _get_officer_accounts()}


def _find_db_officer(username: str) -> Optional[OfficerAccountRow]:
    with SessionLocal() as db:
        row = db.query(OfficerAccountRow).filter(OfficerAccountRow.username == username).first()
        if row is not None:
            db.expunge(row)
        return row


def _role_label(scope: str, display_name: str = "") -> str:
    base = "Admin Pusat Nasional" if scope == "NASIONAL" else f"Petugas Posko Wilayah ({scope})"
    return f"{base} — {display_name}" if display_name else base


def _scope_allows(user: dict[str, Any], volcano_code: Optional[str]) -> bool:
    scope = str(user.get("scope") or "NASIONAL").upper()
    if scope == "NASIONAL":
        return True
    if not volcano_code:
        return False
    return scope == volcano_code.strip().upper()


def _password_version(username: str) -> str:
    """Penanda sandi saat ini. Berubah saat sandi diganti, sehingga token lama otomatis tidak berlaku."""
    for uname, upass, _scope in _get_officer_accounts():
        if uname == username:
            return hashlib.sha256(f"{uname}:{upass}".encode("utf-8")).hexdigest()[:12]
    row = _find_db_officer(username)
    return row.password_salt[:12] if row is not None else ""


def _sign_admin_token(username: str, scope: str = "NASIONAL") -> tuple[str, datetime]:
    exp_dt = utc_now() + timedelta(hours=12)
    db_officer = _find_db_officer(username) if username not in _env_usernames() else None
    role_label = _role_label(scope, db_officer.display_name if db_officer else "")
    payload_bytes = json.dumps(
        {
            "sub": username,
            "role": role_label,
            "scope": scope,
            "pv": _password_version(username),
            "exp": int(exp_dt.timestamp()),
        },
        separators=(",", ":"),
    ).encode("utf-8")
    b64_payload = base64.urlsafe_b64encode(payload_bytes).decode("ascii").rstrip("=")
    sig = hmac.new(settings.session_secret.encode("utf-8"), b64_payload.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64_payload}.{sig}", exp_dt


def _verify_admin_token(token: str) -> Optional[dict[str, Any]]:
    try:
        b64_payload, sig = token.split(".", 1)
        expected_sig = hmac.new(
            settings.session_secret.encode("utf-8"),
            b64_payload.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = b64_payload + "=" * (-len(b64_payload) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if int(data.get("exp", 0)) < int(utc_now().timestamp()):
            return None
        return data
    except Exception:
        return None


def _extract_bearer_user(request: Request) -> Optional[dict[str, Any]]:
    auth = request.headers.get("authorization") or ""
    if not auth.lower().startswith("bearer "):
        return None
    token = auth[7:].strip()
    return _verify_admin_token(token)


def require_admin(request: Request) -> dict[str, Any]:
    user = _extract_bearer_user(request)
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Akses petugas membutuhkan login terlebih dahulu.",
        )
    uname = str(user.get("sub") or "")
    if uname not in _env_usernames():
        row = _find_db_officer(uname)
        if row is None or not row.active or row.scope.upper() != str(user.get("scope") or "").upper():
            raise HTTPException(status_code=401, detail="Akun petugas sudah dinonaktifkan. Silakan masuk kembali.")
    if not hmac.compare_digest(str(user.get("pv") or ""), _password_version(uname)):
        raise HTTPException(status_code=401, detail="Sesi berakhir karena kata sandi diganti. Silakan masuk kembali.")
    return user


def require_national_admin(request: Request) -> dict[str, Any]:
    user = require_admin(request)
    if str(user.get("scope") or "NASIONAL").upper() != "NASIONAL":
        raise HTTPException(status_code=403, detail="Hanya Admin Pusat Nasional yang dapat mengelola akun petugas.")
    return user


def require_national_operator(request: Request) -> dict[str, Any]:
    """Tindakan yang berlaku untuk seluruh aplikasi (mode Live/Simulasi, skenario) hanya oleh Admin Pusat."""
    user = require_admin(request)
    if str(user.get("scope") or "NASIONAL").upper() != "NASIONAL":
        raise HTTPException(
            status_code=403,
            detail="Mode data dan skenario simulasi berlaku untuk seluruh aplikasi; hanya Admin Pusat Nasional yang dapat mengubahnya.",
        )
    return user


def require_national_shared_data(request: Request) -> dict[str, Any]:
    """Pos evakuasi dan saran zona aman disimpan dalam satu daftar untuk semua gunung."""
    user = require_admin(request)
    if str(user.get("scope") or "NASIONAL").upper() != "NASIONAL":
        raise HTTPException(
            status_code=403,
            detail="Pos evakuasi dan zona aman dipakai semua wilayah; hanya Admin Pusat Nasional yang dapat mengubahnya.",
        )
    return user


def _volcano_code_for(volcano_id: str) -> str:
    """Kode MAGMA (mis. MER) dari volcano_id aplikasi (mis. 'merapi', 'tangkuban-parahu')."""
    from app.sources.magma import MAGMA_VOLCANO_CODES

    norm = _normalize_volcano_name((volcano_id or "").replace("-", " "))
    return (MAGMA_VOLCANO_CODES.get(norm) or (volcano_id or "")[:3]).strip().upper()


def _require_volcano_scope(admin: dict[str, Any], volcano_id: str) -> None:
    code = _volcano_code_for(volcano_id)
    if not _scope_allows(admin, code):
        raise HTTPException(status_code=403, detail=f"Akun petugas wilayah Anda tidak berwenang untuk gunung {code}.")


async def run_live_poll_cycle() -> DashboardPayload:
    fetch_res = (
        await magma_v2_client.fetch_volcano_observation(settings.default_volcano_id)
        if magma_v2_client.has_credentials()
        else None
    )
    if fetch_res is None or not fetch_res.ok:
        fetch_res = await magma_source.fetch_latest(settings.default_volcano_id)
    with SessionLocal() as db:
        was_initial = _initial_state(db, settings.default_volcano_id, DataMode.LIVE)
        result = rule_engine.apply_fetch_result(
            db=db,
            volcano_id=settings.default_volcano_id,
            mode=DataMode.LIVE,
            fetch_result=fetch_res,
        )
        _sync_after_first_data(db, settings.default_volcano_id, DataMode.LIVE, was_initial, result)
        if result.notify_iot and result.emitted_event:
            mqtt_dispatcher.publish_notification(result.emitted_event)
            if fetch_res.observation is not None:
                obs = fetch_res.observation
                rek = ""
                for hz in obs.parameter_set.hazard_zones:
                    if hz.level == obs.level:
                        rek = hz.recommendation
                        break
                db.add(
                    AlertRow(
                        id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
                        volcano_id=obs.volcano_id,
                        volcano_name=obs.parameter_set.volcano_name,
                        level=obs.level,
                        source_type="STATUS_CHANGE",
                        title=f"Pembaruan Status {obs.parameter_set.volcano_name} — Level {obs.level}",
                        summary=obs.activity_summary[:360],
                        official_recommendation=rek or obs.activity_summary,
                        target_area="Kawasan Rawan Bencana Sekitar",
                        target_recipients=45,
                        mode=DataMode.LIVE.value,
                        issued_at=utc_now(),
                    )
                )
                db.commit()
        payload = build_dashboard_payload(db, mode=DataMode.LIVE)
    await broadcast_dashboard_update()
    return payload


async def apply_current_replay_step() -> DashboardPayload:
    fetch_res = await replay_source.fetch_latest(settings.default_volcano_id)
    with SessionLocal() as db:
        was_initial = _initial_state(db, settings.default_volcano_id, DataMode.SIMULATION)
        result = rule_engine.apply_fetch_result(
            db=db,
            volcano_id=settings.default_volcano_id,
            mode=DataMode.SIMULATION,
            fetch_result=fetch_res,
        )
        _sync_after_first_data(db, settings.default_volcano_id, DataMode.SIMULATION, was_initial, result)
        if result.notify_iot and result.emitted_event:
            mqtt_dispatcher.publish_notification(result.emitted_event)
            _create_drill_alert_on_awas(db, result, fetch_res)
        payload = build_dashboard_payload(db, mode=DataMode.SIMULATION)
    await broadcast_dashboard_update()
    return payload


DRILL_AWAS_RADIUS_KM = 20.0
_DRILL_VOLCANO_CENTER = {"merapi": (-7.542, 110.442)}


def _create_drill_alert_on_awas(db: Session, result: Any, fetch_res: Any) -> Optional[AlertRow]:
    """Skenario simulasi yang naik ke Level IV (Awas) otomatis mengirim alert latihan ke HP warga.

    Hanya saat kenaikan ke Level IV sudah terkonfirmasi rule engine (2 siklus), jadi satu kali per eskalasi.
    Level di bawah IV tidak memicu alert otomatis; petugas tetap bisa mengirim Smart Alert manual.
    """
    ev = result.emitted_event
    if ev is None or ev.event_type != "LEVEL_CONFIRMED" or ev.level != 4 or result.state.level_delta <= 0:
        return None
    obs = getattr(fetch_res, "observation", None)
    volcano_id = (obs.volcano_id if obs else settings.default_volcano_id).lower()
    volcano_name = obs.volcano_name if obs else "Gunung Merapi"
    rek = ""
    if obs is not None:
        rek = next((hz.recommendation for hz in obs.parameter_set.hazard_zones if hz.level == 4), "")
    rek = rek or "Segera menuju titik kumpul aman resmi BPBD dengan masker dan kacamata pelindung."
    lat, lon = _DRILL_VOLCANO_CENTER.get(volcano_id, (None, None))
    row = AlertRow(
        id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
        volcano_id=volcano_id,
        volcano_code="MER" if volcano_id == "merapi" else None,
        volcano_name=volcano_name,
        level=4,
        source_type="STATUS_CHANGE",
        title=f"[LATIHAN] {volcano_name} naik ke Level IV (Awas)",
        summary=f"Skenario latihan: {volcano_name} mencapai Level IV (Awas) setelah tervalidasi 2 siklus.",
        official_recommendation=f"Latihan Level IV (Awas): {rek}",
        target_area=f"Radius {int(DRILL_AWAS_RADIUS_KM)} km sekitar {volcano_name} (latihan)",
        target_recipients=0,
        target_lat=lat,
        target_lon=lon,
        target_radius_km=DRILL_AWAS_RADIUS_KM,
        mode=DataMode.SIMULATION.value,
        issued_at=utc_now(),
    )
    db.add(row)
    db.commit()
    return row


def _notify_devices_simulation_normal() -> None:
    """Setelah simulasi di-reset, kembalikan node sirene ke Level I. Tanpa ini perangkat tetap
    memegang level terakhir (mis. Level IV) karena level tidak 'turun' lewat rule engine."""
    with SessionLocal() as db:
        event = rule_engine.create_manual_test_event(
            db=db,
            volcano_id=settings.default_volcano_id,
            mode=DataMode.SIMULATION,
            level=1,
            event_type="SIMULATION_RESET",
            message="Simulasi diulang: node sirene dikembalikan ke Level I (Normal).",
        )
    mqtt_dispatcher.publish_notification(event)


async def reset_simulation_state() -> None:
    now = utc_now()
    with SessionLocal() as db:
        state_row = (
            db.query(CurrentStateRow)
            .filter(
                CurrentStateRow.volcano_id == settings.default_volcano_id,
                CurrentStateRow.mode == DataMode.SIMULATION.value,
            )
            .first()
        )
        if state_row:
            state_row.confirmed_level = 1
            state_row.pending_level = None
            state_row.pending_streak = 0
            state_row.previous_level = None
            state_row.level_delta = 0
            state_row.anomaly_flag = False
            state_row.iot_trigger_active = False
            state_row.agri_warning_active = False
            state_row.is_stale = False
            state_row.fetch_error = None
            state_row.updated_at = now
        db.query(EventRow).filter(EventRow.mode == DataMode.SIMULATION.value).delete()
        # Latihan selesai: alert simulasi yang masih terbuka ditutup (riwayat & jawaban warga tetap tersimpan).
        db.query(AlertRow).filter(AlertRow.mode == DataMode.SIMULATION.value, AlertRow.closed_at.is_(None)).update(
            {AlertRow.closed_at: now}, synchronize_session=False
        )
        db.commit()
    _notify_devices_simulation_normal()


async def replay_scheduler_tick() -> None:
    global _last_replay_tick
    if not replay_source.playing:
        return
    now_mono = time.monotonic()
    interval = REPLAY_INTERVAL_BY_SPEED.get(replay_source.speed, 1.8)
    if now_mono - _last_replay_tick < interval:
        return
    _last_replay_tick = now_mono
    moved = replay_source.advance_step()
    if moved:
        await apply_current_replay_step()
    else:
        await broadcast_dashboard_update()


# --- MQTT Callbacks ---


def _state_is_initial(state: CurrentStateRow) -> bool:
    return state.report_id.endswith("-INIT-001")


def _initial_state(db: Session, volcano_id: str, mode: DataMode) -> bool:
    state = (
        db.query(CurrentStateRow)
        .filter(CurrentStateRow.volcano_id == volcano_id, CurrentStateRow.mode == mode.value)
        .first()
    )
    return state is not None and _state_is_initial(state)


def _sync_after_first_data(db: Session, volcano_id: str, mode: DataMode, was_initial: bool, result: Any) -> None:
    """Data asli pertama tanpa perubahan level tetap dikirim, agar sirene yang menunggu tahu level sebenarnya."""
    if not was_initial or (result.notify_iot and result.emitted_event):
        return
    sync_event = _level_sync_event(db, volcano_id, mode)
    if sync_event is not None:
        mqtt_dispatcher.publish_notification(sync_event)


def _level_sync_event(db: Session, volcano_id: str, mode: DataMode) -> Optional[EventSchema]:
    """Notif berisi level yang sedang berlaku (bukan perubahan), untuk perangkat yang perlu menyamakan keadaan."""
    state = (
        db.query(CurrentStateRow)
        .filter(CurrentStateRow.volcano_id == volcano_id, CurrentStateRow.mode == mode.value)
        .first()
    )
    # Belum ada data asli sejak server menyala (baris awal "-INIT-"): jangan kirim Level I karangan.
    if state is None or _state_is_initial(state):
        return None
    now = utc_now()
    return EventSchema(
        event_id=f"sync-{uuid.uuid4().hex[:10]}",
        volcano_id=volcano_id,
        mode=mode,
        event_type="DEVICE_SYNC",
        urgency="INFO",
        level=state.confirmed_level,
        pattern=compute_device_pattern(mode, state.confirmed_level),
        message="Sinkronisasi level perangkat.",
        issued_at=now,
        expires_at=now + timedelta(minutes=settings.event_expires_minutes),
    )


async def handle_mqtt_status(volcano_id: str, device_id: str, status_val: str) -> None:
    now = utc_now()
    with SessionLocal() as db:
        mode = get_active_mode(db)
        dev = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
        if dev is None:
            # Broker bisa publik (demo Wokwi): perangkat wajib didaftarkan admin dulu, pesan lain diabaikan.
            logger.info("Status MQTT dari perangkat tak terdaftar '%s' diabaikan.", device_id[:64])
            return
        if status_val == "HEARTBEAT":
            # Detak hanya dikirim sambungan yang hidup. Ia memulihkan ONLINE yang tertimpa
            # OFFLINE basi (LWT sesi lama yang baru kedaluwarsa setelah perangkat menyambung ulang).
            if dev.status == "ONLINE":
                seen = ensure_utc(dev.last_seen_at) if dev.last_seen_at else None
                if seen is None or now - seen > timedelta(seconds=30):
                    dev.last_seen_at = now
                    db.commit()
                return
            status_val = "ONLINE"
            dev.status = status_val
            dev.last_seen_at = now
            db.commit()
            await broadcast_dashboard_update()
            return
        dev.status = status_val
        sync_event: Optional[EventSchema] = None
        if status_val == "ONLINE":
            dev.last_seen_at = now
            # Level hanya dikirim saat berubah; perangkat yang baru menyala/menyambung ulang perlu tahu level saat ini.
            sync_event = _level_sync_event(db, volcano_id, mode)
            if sync_event is not None:
                dev.last_level = sync_event.level

        db.add(
            EventRow(
                event_id=f"evt-{uuid.uuid4().hex[:10]}",
                volcano_id=volcano_id,
                mode=mode.value,
                event_type="DEVICE_STATUS",
                urgency="INFO",
                level=dev.last_level,
                pattern="NONE",
                message=(
                    f"Perangkat peringatan {dev.location_label} ({device_id}) terhubung."
                    if status_val == "ONLINE"
                    else f"Perangkat peringatan {dev.location_label} ({device_id}) terputus."
                ),
                issued_at=now,
                expires_at=now + timedelta(minutes=settings.event_expires_minutes),
            )
        )
        db.commit()
    if sync_event is not None:
        mqtt_dispatcher.publish_notification(sync_event)
    await broadcast_dashboard_update()


async def handle_mqtt_ack(volcano_id: str, device_id: str, data: dict[str, Any]) -> None:
    now = utc_now()
    with SessionLocal() as db:
        raw_mode = str(data.get("mode") or get_active_mode(db).value)
        mode = DataMode(raw_mode) if raw_mode in ("LIVE", "SIMULATION") else get_active_mode(db)
        dev = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
        if dev is None:
            logger.info("ACK MQTT dari perangkat tak terdaftar '%s' diabaikan.", device_id[:64])
            return

        dev.status = "ONLINE"
        dev.last_ack_at = now
        dev.last_ack_event_id = str(data.get("event_id") or "")
        dev.last_mode = mode.value
        dev.last_seen_at = now
        if "level" in data:
            try:
                dev.last_level = max(1, min(4, int(data["level"])))
            except (TypeError, ValueError):
                pass
        if "rssi" in data and data["rssi"] is not None:
            try:
                dev.rssi = int(data["rssi"])
            except (TypeError, ValueError):
                pass

        db.add(
            EventRow(
                event_id=f"evt-{uuid.uuid4().hex[:10]}",
                volcano_id=volcano_id,
                mode=mode.value,
                event_type="DEVICE_ACK",
                urgency="INFO",
                level=dev.last_level,
                pattern="NONE",
                message=f"Konfirmasi diterima dari {dev.location_label} ({device_id}).",
                issued_at=now,
                expires_at=now + timedelta(minutes=settings.event_expires_minutes),
            )
        )
        db.commit()
    await broadcast_dashboard_update()


async def handle_mqtt_conn(_connected: bool) -> None:
    await broadcast_dashboard_update()


DEV_DEFAULT_ADMIN_PASSWORD = "magnovac-posko-2026"
DEV_DEFAULT_SESSION_SECRET = "magnovac-local-dev-session-secret-change-in-prod"


def _guard_default_secrets() -> None:
    """Repo ini publik: sandi & secret bawaan hanya boleh dipakai saat pengembangan lokal."""
    using_defaults = (
        settings.admin_password == DEV_DEFAULT_ADMIN_PASSWORD
        or settings.session_secret == DEV_DEFAULT_SESSION_SECRET
    )
    if not using_defaults:
        return
    if settings.app_env.lower() in ("production", "prod"):
        raise RuntimeError(
            "ADMIN_PASSWORD / SESSION_SECRET masih memakai nilai bawaan dari repositori publik. "
            "Isi nilai baru di backend/.env sebelum menjalankan APP_ENV=production."
        )
    logger.warning("Memakai ADMIN_PASSWORD/SESSION_SECRET bawaan (hanya aman untuk pengembangan lokal).")


async def keep_awake_ping() -> None:
    """Render Free menidurkan layanan setelah 15 menit tanpa permintaan masuk. Memanggil alamat publik
    sendiri dihitung sebagai kunjungan, jadi layanan (dan token MAGMA di basis datanya) tetap hidup."""
    url = os.getenv("RENDER_EXTERNAL_URL", "").rstrip("/")
    if not url:
        return
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            await client.get(f"{url}/api/health")
    except httpx.HTTPError as exc:
        logger.info("Ping jaga-bangun gagal: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _scheduler
    _guard_default_secrets()
    init_db()
    loop = asyncio.get_running_loop()

    mqtt_dispatcher.configure(
        loop=loop,
        on_status=handle_mqtt_status,
        on_ack=handle_mqtt_ack,
        on_conn=handle_mqtt_conn,
    )
    mqtt_dispatcher.start()

    _scheduler = AsyncIOScheduler()
    _scheduler.add_job(run_live_poll_cycle, "interval", seconds=settings.live_poll_seconds, id="live_magma_poll")
    _scheduler.add_job(sync_official_alerts, "interval", seconds=300, id="official_alerts_sync")
    _scheduler.add_job(replay_scheduler_tick, "interval", seconds=0.3, id="replay_tick")
    if os.getenv("RENDER_EXTERNAL_URL"):
        _scheduler.add_job(keep_awake_ping, "interval", seconds=600, id="keep_awake")
    _scheduler.start()
    startup_poll_task: Optional[asyncio.Task[Any]] = None
    startup_alert_task: Optional[asyncio.Task[Any]] = None
    if magma_v2_client.has_credentials() and settings.app_env != "test":
        startup_poll_task = asyncio.create_task(run_live_poll_cycle())
        startup_alert_task = asyncio.create_task(sync_official_alerts())
    try:
        yield
    finally:
        for t in (startup_poll_task, startup_alert_task):
            if t and not t.done():
                t.cancel()
        if _scheduler:
            _scheduler.shutdown(wait=False)
        mqtt_dispatcher.stop()


app = FastAPI(
    title="Magnovac / Edukasi, Koordinasi Mitigasi & Peringatan Dini Erupsi",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def get_health(db: Session = Depends(get_db)) -> dict[str, Any]:
    online_count = db.query(DeviceRow).filter(DeviceRow.status == "ONLINE").count()
    return {
        "status": "ok",
        "active_mode": get_active_mode(db).value,
        "mqtt_connected": mqtt_dispatcher.connected,
        "devices_online": online_count,
        "api_version": API_VERSION,
    }


@app.get("/api/dashboard", response_model=DashboardPayload)
async def get_dashboard(
    mode: Optional[DataMode] = Query(default=None),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    return build_dashboard_payload(db, mode=mode)


LOGIN_MAX_FAILS = 5
LOGIN_WINDOW_SEC = 60.0
_login_fails: dict[str, list[float]] = {}
_login_fails_lock = threading.Lock()


def _login_blocked(key: str) -> bool:
    now_m = time.monotonic()
    with _login_fails_lock:
        recent = [t for t in _login_fails.get(key, []) if now_m - t < LOGIN_WINDOW_SEC]
        if recent:
            _login_fails[key] = recent
        else:
            _login_fails.pop(key, None)
        return len(recent) >= LOGIN_MAX_FAILS


def _record_login_fail(key: str) -> None:
    with _login_fails_lock:
        _login_fails.setdefault(key, []).append(time.monotonic())


# `def` (bukan async): PBKDF2 210 ribu putaran dijalankan FastAPI di thread lain, tidak menahan server.
@app.post("/api/auth/login")
def admin_login(req: AdminLoginRequest) -> dict[str, Any]:
    # Dihitung per nama pengguna, bukan per IP: di balik nginx semua warga tampak dari satu IP.
    fail_key = req.username.strip().lower()
    if _login_blocked(fail_key):
        raise HTTPException(
            status_code=429,
            detail="Terlalu banyak percobaan masuk untuk akun ini. Tunggu 1 menit lalu coba lagi.",
        )
    matched_user: Optional[tuple[str, str]] = None
    for uname, upass, uscope in _get_officer_accounts():
        u_ok = hmac.compare_digest(req.username.strip(), uname)
        p_ok = hmac.compare_digest(req.password, upass)
        if u_ok and p_ok:
            matched_user = (uname, uscope)
            break
    if not matched_user:
        row = _find_db_officer(req.username.strip().lower())
        if row is not None and row.active:
            digest, _ = _hash_password(req.password, row.password_salt)
            if hmac.compare_digest(digest, row.password_hash):
                matched_user = (row.username, row.scope.upper())
    if not matched_user:
        _record_login_fail(fail_key)
        raise HTTPException(status_code=401, detail="Nama pengguna atau kata sandi petugas tidak sesuai.")
    with _login_fails_lock:
        _login_fails.pop(fail_key, None)
    uname, uscope = matched_user
    token, exp_dt = _sign_admin_token(uname, uscope)
    db_row = _find_db_officer(uname) if uname not in _env_usernames() else None
    role_label = _role_label(uscope, db_row.display_name if db_row else "")
    return {
        "authenticated": True,
        "username": uname,
        "role": role_label,
        "scope": uscope,
        "token": token,
        "expires_at": exp_dt.isoformat(),
    }


@app.get("/api/auth/me", response_model=AdminSessionSchema)
async def admin_me(request: Request) -> AdminSessionSchema:
    user = _extract_bearer_user(request)
    if not user:
        return AdminSessionSchema(authenticated=False)
    return AdminSessionSchema(
        authenticated=True,
        username=str(user.get("sub")),
        role=str(user.get("role")),
        scope=str(user.get("scope") or "NASIONAL"),
        expires_at=datetime.fromtimestamp(int(user["exp"]), tz=timezone.utc),
    )


@app.post("/api/auth/logout")
async def admin_logout() -> dict[str, bool]:
    return {"ok": True}


@app.post("/api/mode", response_model=DashboardPayload)
async def switch_mode(
    req: ModeRequest,
    _admin: dict[str, Any] = Depends(require_national_operator),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    previous_mode = get_active_mode(db)
    set_active_mode(db, req.mode)
    if req.mode == DataMode.LIVE and previous_mode == DataMode.SIMULATION:
        # Keluar dari latihan: hentikan skenario (penjadwal replay tidak melihat mode), tutup alert
        # latihan yang masih terbuka, dan kembalikan node sirene ke keadaan normal.
        replay_source.playing = False
        replay_source.reset()
        await reset_simulation_state()
    if req.mode != previous_mode:
        # Sirene mengikuti mode yang baru aktif (mis. Live Level III), bukan sisa pola mode sebelumnya.
        sync_event = _level_sync_event(db, settings.default_volcano_id, req.mode)
        if sync_event is not None:
            mqtt_dispatcher.publish_notification(sync_event)
    payload = build_dashboard_payload(db, mode=req.mode)
    await broadcast_dashboard_update()
    return payload


@app.post("/api/live/poll", response_model=DashboardPayload)
async def manual_live_poll(_admin: dict[str, Any] = Depends(require_national_operator)) -> DashboardPayload:
    return await run_live_poll_cycle()


@app.get("/api/replay/scenarios")
async def list_replay_scenarios() -> list[dict[str, str]]:
    return replay_source.list_scenarios()


@app.post("/api/replay/control", response_model=DashboardPayload)
async def control_replay(
    req: ReplayControlRequest,
    _admin: dict[str, Any] = Depends(require_national_operator),
) -> DashboardPayload:
    global _last_replay_tick
    if req.speed is not None:
        replay_source.speed = req.speed

    if req.action == "load":
        if not req.scenario:
            raise HTTPException(status_code=400, detail="Pilih nama skenario yang akan dimuat.")
        try:
            replay_source.load_scenario(req.scenario)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        await reset_simulation_state()
        return await apply_current_replay_step()

    if req.action == "reset":
        replay_source.reset()
        await reset_simulation_state()
        return await apply_current_replay_step()

    if req.action == "play":
        if req.scenario and req.scenario != replay_source.scenario_id:
            replay_source.load_scenario(req.scenario)
            await reset_simulation_state()
        elif replay_source.steps and replay_source.step_index >= len(replay_source.steps) - 1:
            # Skenario sudah selesai: "Putar" lagi berarti mulai ulang dari langkah 1, bukan diam di langkah terakhir.
            replay_source.reset()
            await reset_simulation_state()
        replay_source.playing = True
        _last_replay_tick = time.monotonic()
        return await apply_current_replay_step()

    if req.action == "pause":
        replay_source.playing = False
        await broadcast_dashboard_update()
        with SessionLocal() as db:
            return build_dashboard_payload(db, mode=DataMode.SIMULATION)

    if req.action == "step":
        replay_source.playing = False
        replay_source.advance_step()
        return await apply_current_replay_step()

    raise HTTPException(status_code=400, detail="Aksi kontrol skenario tidak dikenali.")


@app.post("/api/devices")
async def create_device(
    req: CreateDeviceRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    _require_volcano_scope(admin, req.volcano_id)
    clean_id = req.device_id.strip()
    existing = db.query(DeviceRow).filter(DeviceRow.device_id == clean_id).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Perangkat '{clean_id}' sudah terdaftar.")

    now = utc_now()
    active_mode = get_active_mode(db)
    new_dev = DeviceRow(
        device_id=clean_id,
        volcano_id=req.volcano_id,
        location_label=req.location_label.strip(),
        # Status hanya berubah dari pesan MQTT perangkat itu sendiri, bukan diisi admin.
        status="OFFLINE",
        last_mode=active_mode.value,
        last_level=1,
        last_seen_at=None,
    )
    db.add(new_dev)
    db.add(
        EventRow(
            event_id=f"evt-{uuid.uuid4().hex[:10]}",
            volcano_id=req.volcano_id,
            mode=active_mode.value,
            event_type="DEVICE_REGISTERED",
            urgency="INFO",
            level=1,
            pattern="NONE",
            message=f"Admin menambahkan node perangkat baru {clean_id} ({new_dev.location_label}).",
            issued_at=now,
            expires_at=now + timedelta(minutes=settings.event_expires_minutes),
        )
    )
    db.commit()
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


@app.delete("/api/devices/{device_id}")
async def delete_device(
    device_id: str,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    row = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Perangkat '{device_id}' tidak ditemukan.")
    _require_volcano_scope(admin, row.volcano_id)
    now = utc_now()
    active_mode = get_active_mode(db)
    db.delete(row)
    db.add(
        EventRow(
            event_id=f"evt-{uuid.uuid4().hex[:10]}",
            volcano_id=row.volcano_id,
            mode=active_mode.value,
            event_type="DEVICE_REMOVED",
            urgency="INFO",
            level=1,
            pattern="NONE",
            message=f"Admin menghapus node perangkat {device_id}.",
            issued_at=now,
            expires_at=now + timedelta(minutes=settings.event_expires_minutes),
        )
    )
    db.commit()
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


def _get_current_posts_list(db: Session) -> list[EvacuationPost]:
    setting_row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_evacuation_posts").first()
    if setting_row and setting_row.value:
        return [EvacuationPost.model_validate(item) for item in json.loads(setting_row.value)]
    return build_dashboard_payload(db).parameter_set.evacuation_posts


def _save_posts_list(db: Session, posts: list[EvacuationPost]) -> None:
    now = utc_now()
    serialized = json.dumps([p.model_dump() for p in posts], ensure_ascii=False)
    row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_evacuation_posts").first()
    if row:
        row.value = serialized
        row.updated_at = now
    else:
        db.add(SystemSettingRow(key="admin_evacuation_posts", value=serialized, updated_at=now))
    db.commit()


@app.post("/api/evacuation-posts")
async def add_evacuation_post(
    req: CreateEvacuationPostRequest,
    _admin: dict[str, Any] = Depends(require_national_shared_data),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    posts = _get_current_posts_list(db)
    clean_name = req.name.strip()
    if any(p.name.lower() == clean_name.lower() for p in posts):
        raise HTTPException(status_code=409, detail=f"Pos evakuasi '{clean_name}' sudah ada.")
    posts.append(
        EvacuationPost(
            name=clean_name,
            distance_km=req.distance_km,
            route=req.route.strip(),
            capacity=req.capacity,
            lat=req.lat,
            lon=req.lon,
        )
    )
    _save_posts_list(db, posts)
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


@app.delete("/api/evacuation-posts")
async def delete_evacuation_post(
    name: str = Query(..., min_length=1),
    _admin: dict[str, Any] = Depends(require_national_shared_data),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    posts = _get_current_posts_list(db)
    remaining = [p for p in posts if p.name != name]
    if len(remaining) == len(posts):
        raise HTTPException(status_code=404, detail=f"Pos evakuasi '{name}' tidak ditemukan.")
    _save_posts_list(db, remaining)
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


def _get_current_shelters_list(db: Session) -> list[ShelterSuggestion]:
    setting_row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_shelter_zones").first()
    if setting_row and setting_row.value:
        return [ShelterSuggestion.model_validate(item) for item in json.loads(setting_row.value)]
    return build_dashboard_payload(db).parameter_set.shelter_zones


def _save_shelters_list(db: Session, shelters: list[ShelterSuggestion]) -> None:
    now = utc_now()
    serialized = json.dumps([s.model_dump() for s in shelters], ensure_ascii=False)
    row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "admin_shelter_zones").first()
    if row:
        row.value = serialized
        row.updated_at = now
    else:
        db.add(SystemSettingRow(key="admin_shelter_zones", value=serialized, updated_at=now))
    db.commit()


@app.post("/api/shelter-zones")
async def add_shelter_zone(
    req: CreateShelterZoneRequest,
    _admin: dict[str, Any] = Depends(require_national_shared_data),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    shelters = _get_current_shelters_list(db)
    clean_name = req.name.strip()
    if any(s.name.lower() == clean_name.lower() for s in shelters):
        raise HTTPException(status_code=409, detail=f"Saran zona '{clean_name}' sudah ada.")
    shelters.append(
        ShelterSuggestion(
            name=clean_name,
            sector=req.sector.strip(),
            min_distance_km=req.min_distance_km,
            notes=req.notes.strip(),
        )
    )
    _save_shelters_list(db, shelters)
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


@app.delete("/api/shelter-zones")
async def delete_shelter_zone(
    name: str = Query(..., min_length=1),
    _admin: dict[str, Any] = Depends(require_national_shared_data),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    shelters = _get_current_shelters_list(db)
    remaining = [s for s in shelters if s.name != name]
    if len(remaining) == len(shelters):
        raise HTTPException(status_code=404, detail=f"Saran zona '{name}' tidak ditemukan.")
    _save_shelters_list(db, remaining)
    await broadcast_dashboard_update()
    with SessionLocal() as fresh_db:
        return build_dashboard_payload(fresh_db)


VOLCANO_QUERY_ALIASES = {
    "tangkuban": "tangkuban parahu",
    "sindoro": "sundoro",
    "dieng": "dieng",
}


@app.get("/api/volcano/{volcano_id}/report")
async def get_volcano_live_report(volcano_id: str) -> dict[str, Any]:
    key = volcano_id.strip().lower()
    now_ts = time.monotonic()
    cached = _volcano_report_cache.get(key)
    if cached and (now_ts - cached[0]) < 300.0:
        return cached[1]

    query_name = VOLCANO_QUERY_ALIASES.get(key, key)
    result = (
        await magma_v2_client.fetch_volcano_observation(query_name)
        if magma_v2_client.has_credentials()
        else None
    )
    if result is None or not result.ok:
        result = await magma_source.fetch_latest(query_name)
    if result.ok and result.observation is not None:
        obs = result.observation
        official_rec = obs.activity_summary
        for hz in obs.parameter_set.hazard_zones:
            if hz.level == obs.level and hz.recommendation:
                official_rec = hz.recommendation
                break
        # Sama dengan dasbor: hanya teks dari laporan yang diambil (activity_summary), bukan data contoh bawaan.
        if official_rec.strip() != (obs.activity_summary or "").strip():
            official_rec = ""
        from app.sources.magma import MAGMA_VOLCANO_CODES
        from app.sources.magma_v2 import _tz_from_lon

        code = MAGMA_VOLCANO_CODES.get(query_name) or MAGMA_VOLCANO_CODES.get(key) or key[:3].upper()
        period_lbl = (obs.seismograph.climatology.period_label if obs.seismograph and obs.seismograph.climatology else "")
        tz_lbl = "WITA" if "WITA" in period_lbl else ("WIT" if "WIT" in period_lbl else _tz_from_lon(None)[0])
        payload: dict[str, Any] = {
            "ok": True,
            "volcano_id": key,
            "volcano_code": code,
            "report_id": obs.report_id,
            "volcano_name": obs.parameter_set.volcano_name,
            "level": obs.level,
            "level_label": obs.parameter_set.level_label,
            "observed_at": obs.observed_at.isoformat(),
            "fetched_at": utc_now().isoformat(),
            "period_label": period_lbl,
            "report_timezone": tz_lbl,
            "wind_direction_deg": obs.parameter_set.wind_direction_deg,
            "wind_direction_label": obs.parameter_set.wind_direction_label,
            "official_recommendation": official_rec,
            "danger_zones": dz.model_dump() if (dz := parse_danger_zones(official_rec)) else None,
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "seismograph": obs.seismograph.model_dump() if obs.seismograph else None,
        }
        _volcano_report_cache[key] = (now_ts, payload)
        return payload

    return {
        "ok": False,
        "volcano_id": key,
        "error": result.error_message or "Laporan langsung belum tersedia saat ini.",
    }


@app.post("/api/iot/test")
async def trigger_iot_test(
    req: IotTestRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_volcano_scope(admin, req.volcano_id)
    if req.mode == DataMode.LIVE and not req.confirmed_live:
        raise HTTPException(
            status_code=400,
            detail="Uji notifikasi pada mode LIVE membutuhkan konfirmasi eksplisit karena akan membunyikan perangkat di lapangan.",
        )

    event = rule_engine.create_manual_test_event(
        db=db,
        volcano_id=req.volcano_id,
        mode=req.mode,
        level=req.level,
    )
    delivered = mqtt_dispatcher.publish_notification(event)
    await broadcast_dashboard_update()
    return {
        "event": event.model_dump(),
        "mqtt_delivered": delivered,
    }


@app.get("/api/content")
async def get_content() -> dict[str, Any]:
    return content_loader.get_bundle()


@app.get("/api/geohazard/my-location")
async def get_geohazard_my_location(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
) -> dict[str, Any]:
    return await magma_v2_client.get_my_location_geohazard(lat, lng)


@app.get("/api/earthquakes")
async def get_earthquakes(
    start_date: str = Query(default="", max_length=20),
    end_date: str = Query(default="", max_length=20),
    search: str = Query(default="", max_length=80),
    include_bmkg: bool = Query(default=True),
) -> dict[str, Any]:
    return await magma_v2_client.get_earthquakes(
        start_date=start_date.strip(),
        end_date=end_date.strip(),
        search=search.strip(),
        include_bmkg=include_bmkg,
    )


@app.get("/api/proxy/image")
async def proxy_official_image(url: str = Query(..., min_length=10, max_length=500)) -> Response:
    fetched = await magma_v2_client.fetch_proxied_image(url)
    if not fetched:
        raise HTTPException(status_code=404, detail="Gambar pengamatan tidak tersedia atau host tidak diizinkan.")
    ctype, raw_bytes = fetched
    return Response(
        content=raw_bytes,
        media_type=ctype,
        headers={"Cache-Control": "public, max-age=600"},
    )


@app.get("/api/photo-time")
async def get_photo_time(url: str = Query(..., min_length=10, max_length=500)) -> dict[str, Any]:
    """Jam pengambilan yang tercetak di foto pengamatan resmi (OCR); null bila tidak terbaca."""
    from app.photo_time import photo_taken_at

    fetched = await magma_v2_client.fetch_proxied_image(url)
    if not fetched:
        return {"ok": False, "taken_at": None}
    taken = await photo_taken_at(url, fetched[1])
    return {"ok": taken is not None, "taken_at": taken, "source": "cap waktu pada foto (dibaca otomatis)"}


# shortcut: koordinat bebas dalam kotak Indonesia (cache per 0,01°); sebelum dibuka publik, terima id gunung
# dan cari koordinatnya di server agar kuota Open-Meteo tidak bisa dihabiskan dengan koordinat acak.
@app.get("/api/weather/summit")
async def get_weather_summit(
    lat: float = Query(..., ge=-11.5, le=6.5),
    lon: float = Query(..., ge=94.5, le=141.5),
    elev: float = Query(default=2900.0, ge=0.0, le=6000.0),
) -> dict[str, Any]:
    """Prakiraan angin & hujan di puncak gunung (Open-Meteo); dibatasi wilayah Indonesia, cache 30 menit."""
    from app.sources.weather import get_summit_wind

    wx = await get_summit_wind(round(lat, 2), round(lon, 2), elev)
    if not wx:
        return {"ok": False, "error": "Prakiraan cuaca belum tersedia."}
    # Cadangan MET Norway hanya berisi hujan (tanpa angin puncak).
    return {"ok": True, **wx}


@app.get("/api/v2/visuals")
async def get_v2_visuals(volcano_code: str = Query(default="", max_length=12)) -> dict[str, Any]:
    return await magma_v2_client.get_volcano_visuals(volcano_code=volcano_code)


@app.get("/api/v2/helicorders")
async def get_v2_helicorders(volcano_code: str = Query(default="", max_length=12)) -> dict[str, Any]:
    return await magma_v2_client.get_volcano_helicorders(volcano_code=volcano_code)


@app.get("/api/v2/volcano/notices")
async def get_v2_volcano_notices() -> dict[str, Any]:
    return await magma_v2_client.get_volcano_notices()


@app.get("/api/v2/ground-movements")
async def get_v2_ground_movements() -> dict[str, Any]:
    return await magma_v2_client.get_ground_movements()


@app.get("/api/v2/geohazard-overview")
async def get_v2_geohazard_overview() -> dict[str, Any]:
    return await magma_v2_client.get_geohazard_overview()


@app.get("/api/cap/feed")
async def get_cap_feed() -> dict[str, Any]:
    return await magma_v2_client.get_cap_feed()


@app.get("/api/v2/volcanoes")
async def get_v2_volcanoes() -> dict[str, Any]:
    return await magma_v2_client.get_volcano_statuses()


@app.get("/api/v2/volcano/levels")
async def get_v2_volcano_levels() -> dict[str, Any]:
    status_res = await magma_v2_client.get_volcano_statuses()
    groups = ((status_res.get("data") or {}).get("latest") or []) if isinstance(status_res.get("data"), dict) else []
    items: list[dict[str, Any]] = []
    for g in groups:
        if not isinstance(g, dict):
            continue
        lvl = int(g.get("level") or 1)
        st = str(g.get("status") or "")
        for ga in g.get("daftar_gunungapi") or []:
            if not isinstance(ga, dict):
                continue
            name = str(ga.get("name") or "").strip()
            if not name:
                continue
            items.append(
                {
                    "name": name,
                    "normalized": _normalize_volcano_name(name),
                    "level": lvl,
                    "status": st,
                    "date": str(ga.get("date") or ""),
                }
            )
    return {
        "ok": bool(items),
        "fetched_at": status_res.get("fetched_at") or utc_now().isoformat(),
        "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
        "items": items,
    }


def _parse_largest_km(text: str) -> Optional[float]:
    matches = re.findall(r"(\d+(?:[.,]\d+)?)\s*km\b", text or "", flags=re.I)
    vals = []
    for m in matches:
        try:
            vals.append(float(m.replace(",", ".")))
        except ValueError:
            pass
    return max(vals) if vals else None


async def sync_official_alerts() -> int:
    """Sinkronkan VEN terbaru & kenaikan status gunung api PVMBG menjadi SmartAlert berbasis lokasi."""
    created = 0
    if not magma_v2_client.has_credentials():
        return 0

    default_radius_by_lvl = {1: 5.0, 2: 8.0, 3: 15.0, 4: 20.0}
    list_res = await magma_v2_client.get_volcano_list()
    raw_list = list_res.get("data") if isinstance(list_res.get("data"), list) else []
    by_name: dict[str, dict[str, Any]] = {}
    by_code: dict[str, dict[str, Any]] = {}
    for row in raw_list:
        if not isinstance(row, dict):
            continue
        code = str(row.get("ga_code") or "").upper()
        name = str(row.get("ga_nama_gapi") or "").strip()
        if code:
            by_code[code] = row
        if name:
            by_name[_normalize_volcano_name(name)] = row

    notices_res = await magma_v2_client.get_volcano_notices()
    notices = notices_res.get("items") or []

    with SessionLocal() as db:
        for n in notices:
            if n.get("kind") != "VEN":
                continue
            lat = n.get("lat")
            lon = n.get("lon")
            code = str(n.get("volcano_code") or "").upper()
            if (lat is None or lon is None) and code in by_code:
                lat = by_code[code].get("ga_lat_gapi")
                lon = by_code[code].get("ga_lon_gapi")
            if lat is None or lon is None:
                continue
            src_ref = str(n.get("id") or "")
            if src_ref.startswith("ven-"):
                src_ref = "VEN:" + src_ref[4:]
            if db.query(AlertRow).filter(AlertRow.source_ref == src_ref).first():
                continue
            st_txt = str(n.get("status_or_code") or "")
            lvl = 4 if "awas" in st_txt.lower() else (3 if "siaga" in st_txt.lower() else (2 if "waspada" in st_txt.lower() else 1))
            rek = str(n.get("official_recommendation") or n.get("summary") or "Ikuti rekomendasi resmi PVMBG.").strip()
            km_max = _parse_largest_km(rek)
            radius = max((km_max + 2.0) if km_max else 0.0, default_radius_by_lvl.get(lvl, 15.0))
            vname = str(n.get("volcano_name") or "Gunung Api").strip()
            vid = _normalize_volcano_name(vname).replace(" ", "-")
            db.add(
                AlertRow(
                    id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
                    volcano_id=vid,
                    volcano_code=code or None,
                    volcano_name=vname,
                    level=lvl,
                    source_type="VEN",
                    source_ref=src_ref,
                    title=f"Erupsi {vname} — {st_txt}",
                    summary=str(n.get("summary") or "")[:480] or f"Letusan tercatat pada {n.get('issued_at', '')}.",
                    official_recommendation=rek[:1900],
                    target_area=f"Radius {int(round(radius))} km sekitar {vname}",
                    target_recipients=0,
                    target_lat=float(lat),
                    target_lon=float(lon),
                    target_radius_km=float(radius),
                    mode=DataMode.LIVE.value,
                    issued_at=utc_now(),
                )
            )
            created += 1

        levels_payload = await get_v2_volcano_levels()
        items = levels_payload.get("items") or []
        snap_row = db.query(SystemSettingRow).filter(SystemSettingRow.key == "volcano_levels_snapshot").first()
        prev_snap: dict[str, int] = {}
        if snap_row and snap_row.value:
            try:
                prev_snap = json.loads(snap_row.value)
            except Exception:
                prev_snap = {}

        new_snap: dict[str, int] = {}
        for it in items:
            norm = str(it.get("normalized") or "")
            lvl = int(it.get("level") or 1)
            new_snap[norm] = lvl
            if prev_snap and lvl >= 2 and lvl > int(prev_snap.get(norm, lvl)):
                meta = by_name.get(norm)
                if not meta or not meta.get("ga_code"):
                    continue
                code = str(meta["ga_code"]).upper()
                src_ref = f"STATUS:{code}:{lvl}:{it.get('date') or ''}"
                if db.query(AlertRow).filter(AlertRow.source_ref == src_ref).first():
                    continue
                obs_res = await magma_v2_client.fetch_volcano_observation(norm)
                if not obs_res.ok or not obs_res.observation:
                    continue
                obs = obs_res.observation
                rek = obs.activity_summary
                for hz in obs.parameter_set.hazard_zones:
                    if hz.level == obs.level and hz.recommendation:
                        rek = hz.recommendation
                        break
                radius = default_radius_by_lvl.get(lvl, 15.0)
                db.add(
                    AlertRow(
                        id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
                        volcano_id=norm.replace(" ", "-"),
                        volcano_code=code,
                        volcano_name=obs.volcano_name,
                        level=lvl,
                        source_type="STATUS_CHANGE",
                        source_ref=src_ref,
                        title=f"Kenaikan Status {obs.volcano_name} ke Level {lvl}",
                        summary=obs.activity_summary[:480],
                        official_recommendation=rek[:1900],
                        target_area=f"Radius {int(radius)} km sekitar {obs.volcano_name}",
                        target_recipients=0,
                        target_lat=float(meta.get("ga_lat_gapi") or -7.542),
                        target_lon=float(meta.get("ga_lon_gapi") or 110.442),
                        target_radius_km=float(radius),
                        mode=DataMode.LIVE.value,
                        issued_at=utc_now(),
                    )
                )
                created += 1

        if new_snap:
            serialized = json.dumps(new_snap, ensure_ascii=False)
            if snap_row:
                snap_row.value = serialized
                snap_row.updated_at = utc_now()
            else:
                db.add(SystemSettingRow(key="volcano_levels_snapshot", value=serialized, updated_at=utc_now()))
        db.commit()
    return created


def _serialize_alert(
    db: Session,
    row: AlertRow,
    user_lat: Optional[float] = None,
    user_lon: Optional[float] = None,
    include_recent: bool = False,
    client_token: str = "",
) -> SmartAlertSchema:
    acks = (
        db.query(AlertAckRow)
        .filter(AlertAckRow.alert_id == row.id)
        .order_by(AlertAckRow.acknowledged_at.desc())
        .all()
    )
    ack_count = len(acks)
    ack_safe = sum(1 for a in acks if a.condition_status == "AMAN")
    ack_evacuating = sum(1 for a in acks if a.condition_status == "SIAGA_EVAKUASI")
    ack_need_help = sum(1 for a in acks if a.condition_status == "BUTUH_BANTUAN")
    ratio = round(min(100.0, (ack_count / row.target_recipients) * 100.0), 1) if row.target_recipients > 0 else 0.0
    avg_sec = int(round(sum(a.response_time_sec for a in acks) / ack_count)) if ack_count > 0 else 0

    mine = next((a for a in acks if client_token and a.client_token == client_token), None)

    dist_km: Optional[float] = None
    targeted = False
    if user_lat is not None and user_lon is not None and row.target_lat is not None and row.target_lon is not None:
        dist_km = round(_haversine_km(user_lat, user_lon, row.target_lat, row.target_lon), 1)
        targeted = dist_km <= (row.target_radius_km or 15.0)

    recent_list: list[AlertAckSchema] = []
    if include_recent:
        recent_list = [
            AlertAckSchema(
                id=a.id,
                alert_id=a.alert_id,
                recipient_name=a.recipient_name,
                area_label=a.area_label,
                condition_status=a.condition_status,  # type: ignore[arg-type]
                notes=a.notes,
                lat=a.lat,
                lon=a.lon,
                acknowledged_at=a.acknowledged_at,
                response_time_sec=a.response_time_sec,
            )
            for a in acks[:25]
        ]

    return SmartAlertSchema(
        id=row.id,
        volcano_id=row.volcano_id,
        volcano_code=row.volcano_code,
        volcano_name=row.volcano_name,
        level=row.level,
        source_type=row.source_type,
        title=row.title,
        summary=row.summary,
        official_recommendation=row.official_recommendation,
        target_area=row.target_area,
        target_recipients=row.target_recipients,
        target_lat=row.target_lat,
        target_lon=row.target_lon,
        target_radius_km=row.target_radius_km or 15.0,
        distance_km=dist_km,
        is_targeted_to_you=targeted,
        you_acknowledged=mine is not None,
        your_condition=mine.condition_status if mine is not None else None,
        mode=DataMode(row.mode) if row.mode in ("LIVE", "SIMULATION") else DataMode.LIVE,
        issued_at=row.issued_at,
        closed_at=row.closed_at,
        ack_count=ack_count,
        ack_safe=ack_safe,
        ack_evacuating=ack_evacuating,
        ack_need_help=ack_need_help,
        ack_ratio_pct=ratio,
        avg_response_sec=avg_sec,
        recent_acks=recent_list,
    )


@app.get("/api/alerts")
async def list_alerts(
    lat: Optional[float] = Query(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Query(default=None, ge=-180.0, le=180.0),
    client_token: str = Query(default="", max_length=96),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = db.query(AlertRow).order_by(AlertRow.issued_at.desc()).limit(35).all()
    tok = client_token.strip()
    alerts = [
        _serialize_alert(db, r, user_lat=lat, user_lon=lng, include_recent=False, client_token=tok) for r in rows
    ]
    alerts.sort(key=lambda a: (0 if a.is_targeted_to_you else 1, -a.issued_at.timestamp()))
    total_alerts = len(alerts)
    total_acks = sum(a.ack_count for a in alerts)
    targeted_only = [a for a in alerts if a.target_recipients > 0]
    total_targets = sum(a.target_recipients for a in targeted_only)
    targeted_acks = sum(a.ack_count for a in targeted_only)
    overall_ratio = round(min(100.0, (targeted_acks / max(1, total_targets)) * 100.0), 1) if targeted_only else 0.0
    avg_resp = int(round(sum(a.avg_response_sec for a in alerts if a.ack_count > 0) / max(1, sum(1 for a in alerts if a.ack_count > 0))))
    return {
        "alerts": [a.model_dump() for a in alerts],
        "metrics": {
            "total_alerts": total_alerts,
            "total_acks": total_acks,
            "overall_ack_ratio_pct": overall_ratio,
            "avg_response_sec": avg_resp,
        },
        "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
    }


@app.get("/api/admin/alerts")
async def list_admin_alerts(
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = db.query(AlertRow).order_by(AlertRow.issued_at.desc()).limit(40).all()
    scoped = [r for r in rows if _scope_allows(admin, r.volcano_code)]
    alerts = [_serialize_alert(db, r, include_recent=True) for r in scoped]
    return {
        "scope": str(admin.get("scope") or "NASIONAL"),
        "alerts": [a.model_dump() for a in alerts],
    }


@app.post("/api/alerts")
async def create_smart_alert(
    req: CreateAlertRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    from app.sources.magma import MAGMA_VOLCANO_CODES

    v_norm = _normalize_volcano_name(req.volcano_id.replace("-", " "))
    vcode = (req.volcano_code or MAGMA_VOLCANO_CODES.get(v_norm) or req.volcano_id[:3]).strip().upper()
    if not _scope_allows(admin, vcode):
        raise HTTPException(status_code=403, detail=f"Akun petugas wilayah Anda tidak berwenang mengirim alert untuk kode {vcode}.")
    now = utc_now()
    row = AlertRow(
        id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
        volcano_id=req.volcano_id.strip().lower(),
        volcano_code=vcode,
        volcano_name=req.volcano_name.strip(),
        level=req.level,
        source_type=req.source_type,
        title=req.title.strip(),
        summary=req.summary.strip(),
        official_recommendation=req.official_recommendation.strip(),
        target_area=req.target_area.strip(),
        target_recipients=req.target_recipients,
        target_lat=req.target_lat,
        target_lon=req.target_lon,
        target_radius_km=req.target_radius_km,
        mode=req.mode.value,
        issued_at=now,
    )
    db.add(row)
    db.commit()
    siren_event = None
    siren_delivered = False
    if req.sound_sirens:
        siren_event = rule_engine.create_manual_test_event(
            db=db,
            volcano_id=row.volcano_id,
            mode=req.mode,
            level=req.level,
            event_type="SMART_ALERT_SIREN",
            message=f"Sirene dusun dibunyikan bersama Smart Alert \"{row.title}\" (Level {req.level}).",
        )
        siren_delivered = mqtt_dispatcher.publish_notification(siren_event)
    await broadcast_dashboard_update()
    out = _serialize_alert(db, row, include_recent=True).model_dump()
    out["siren"] = {"requested": req.sound_sirens, "delivered": siren_delivered}
    return out


@app.post("/api/alerts/{alert_id}/ack")
async def acknowledge_alert(
    alert_id: str,
    req: AlertAckRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(AlertRow).filter(AlertRow.id == alert_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Peringatan '{alert_id}' tidak ditemukan.")

    now = utc_now()
    issued = row.issued_at
    if issued.tzinfo is None:
        issued = issued.replace(tzinfo=timezone.utc)
    resp_sec = max(1, int((now - issued).total_seconds()))
    clean_tok = req.client_token.strip() or "anon"
    clean_name = req.recipient_name.strip()
    clean_area = req.area_label.strip()
    lat_r = round(req.lat, 3) if req.lat is not None else None
    lon_r = round(req.lon, 3) if req.lon is not None else None

    # Jawaban hanya dicocokkan lewat token perangkat. Nama + area tidak dipakai, karena warga
    # satu desa sering memakai nama bawaan yang sama dan jawabannya akan saling menimpa.
    existing = None
    if clean_tok != "anon":
        existing = (
            db.query(AlertAckRow)
            .filter(AlertAckRow.alert_id == row.id, AlertAckRow.client_token == clean_tok)
            .first()
        )

    is_updated = existing is not None
    if existing is not None:
        existing.recipient_name = clean_name
        existing.area_label = clean_area
        existing.condition_status = req.condition_status
        existing.notes = req.notes.strip()
        if lat_r is not None and lon_r is not None:
            existing.lat = lat_r
            existing.lon = lon_r
        existing.acknowledged_at = now
    else:
        ack = AlertAckRow(
            id=f"ACK-{uuid.uuid4().hex[:8].upper()}",
            alert_id=row.id,
            client_token=clean_tok,
            recipient_name=clean_name,
            area_label=clean_area,
            condition_status=req.condition_status,
            notes=req.notes.strip(),
            lat=lat_r,
            lon=lon_r,
            acknowledged_at=now,
            response_time_sec=resp_sec,
        )
        db.add(ack)
    db.commit()
    await broadcast_dashboard_update()
    res = _serialize_alert(db, row, include_recent=False, client_token=clean_tok).model_dump()
    res["already_acknowledged"] = is_updated
    return res


def _serialize_incident(r: IncidentReportRow) -> IncidentReportSchema:
    return IncidentReportSchema(
        id=r.id,
        volcano_code=r.volcano_code,
        area_label=r.area_label,
        lat=r.lat,
        lon=r.lon,
        deaths=r.deaths,
        missing=r.missing,
        injured=r.injured,
        evacuated=r.evacuated,
        safe_count=r.safe_count,
        shelter_name=r.shelter_name,
        notes=r.notes,
        source_note=r.source_note,
        verification=r.verification,
        reported_by=r.reported_by,
        reported_at=r.reported_at,
        updated_at=r.updated_at,
    )


def _incident_totals(rows: list[IncidentReportRow], verified_only: bool = False) -> dict[str, int]:
    src = [r for r in rows if not verified_only or r.verification == "TERVERIFIKASI"]
    return {
        "reports": len(src),
        "deaths": sum(r.deaths for r in src),
        "missing": sum(r.missing for r in src),
        "injured": sum(r.injured for r in src),
        "evacuated": sum(r.evacuated for r in src),
        "safe_count": sum(r.safe_count for r in src),
    }


@app.get("/api/admin/incident-reports")
async def list_incident_reports(
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = db.query(IncidentReportRow).order_by(IncidentReportRow.updated_at.desc()).all()
    scoped = [r for r in rows if _scope_allows(admin, r.volcano_code)]
    return {
        "scope": str(admin.get("scope") or "NASIONAL"),
        "reports": [_serialize_incident(r).model_dump() for r in scoped],
        "totals_all": _incident_totals(scoped, verified_only=False),
        "totals_verified": _incident_totals(scoped, verified_only=True),
    }


@app.post("/api/admin/incident-reports")
async def create_incident_report(
    req: CreateIncidentReportRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    vcode = req.volcano_code.strip().upper()
    if not _scope_allows(admin, vcode):
        raise HTTPException(status_code=403, detail=f"Akun posko Anda hanya berwenang mengisi laporan untuk wilayah {admin.get('scope')}.")
    now = utc_now()
    row = IncidentReportRow(
        id=f"INC-{uuid.uuid4().hex[:8].upper()}",
        volcano_code=vcode,
        area_label=req.area_label.strip(),
        lat=req.lat,
        lon=req.lon,
        deaths=req.deaths,
        missing=req.missing,
        injured=req.injured,
        evacuated=req.evacuated,
        safe_count=req.safe_count,
        shelter_name=req.shelter_name.strip(),
        notes=req.notes.strip(),
        source_note=req.source_note.strip(),
        verification="BELUM_TERVERIFIKASI",
        reported_by=str(admin.get("sub") or "petugas"),
        reported_at=now,
        updated_at=now,
    )
    db.add(row)
    db.commit()
    return _serialize_incident(row).model_dump()


@app.patch("/api/admin/incident-reports/{report_id}")
async def update_incident_report(
    report_id: str,
    req: UpdateIncidentReportRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(IncidentReportRow).filter(IncidentReportRow.id == report_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Laporan lapangan tidak ditemukan.")
    if not _scope_allows(admin, row.volcano_code):
        raise HTTPException(status_code=403, detail="Tidak berwenang mengubah laporan wilayah lain.")
    if req.verification == "TERVERIFIKASI" and str(admin.get("scope") or "NASIONAL").upper() != "NASIONAL":
        raise HTTPException(status_code=403, detail="Hanya Admin Pusat Nasional yang dapat menetapkan status TERVERIFIKASI.")
    for field in ("area_label", "shelter_name", "notes", "source_note"):
        val = getattr(req, field)
        if val is not None:
            setattr(row, field, val.strip())
    for num_field in ("deaths", "missing", "injured", "evacuated", "safe_count"):
        val = getattr(req, num_field)
        if val is not None:
            setattr(row, num_field, val)
    if req.verification is not None:
        row.verification = req.verification
    row.updated_at = utc_now()
    db.commit()
    return _serialize_incident(row).model_dump()


@app.delete("/api/admin/incident-reports/{report_id}")
async def delete_incident_report(
    report_id: str,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(IncidentReportRow).filter(IncidentReportRow.id == report_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Laporan lapangan tidak ditemukan.")
    if not _scope_allows(admin, row.volcano_code):
        raise HTTPException(status_code=403, detail="Tidak berwenang menghapus laporan wilayah lain.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": report_id}


KNOWN_SCOPES = {"NASIONAL", "MER", "SBG", "SUN", "DIE", "SLA", "KLD", "SMR", "TPR", "AGU", "MBB", "BRO", "IJE",
                "RAU", "GAL", "GTR", "PAP", "SAL", "GED", "CER", "KRA", "SIN", "MAR", "AWU", "LOK", "SOP", "GAM", "IBU", "DUK"}


@app.get("/api/admin/officers")
async def list_officers(
    admin: dict[str, Any] = Depends(require_national_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    env_rows = [
        {"username": u, "display_name": "", "scope": sc, "source": "ENV", "active": True, "created_at": None, "created_by": ".env"}
        for u, _, sc in _get_officer_accounts()
    ]
    db_rows = [
        {
            "username": r.username,
            "display_name": r.display_name,
            "scope": r.scope,
            "source": "DASBOR",
            "active": r.active,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "created_by": r.created_by,
        }
        for r in db.query(OfficerAccountRow).order_by(OfficerAccountRow.created_at.desc()).all()
    ]
    return {"officers": env_rows + db_rows, "you": str(admin.get("sub") or "")}


@app.post("/api/admin/officers")
async def create_officer(
    req: CreateOfficerRequest,
    admin: dict[str, Any] = Depends(require_national_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    uname = req.username.strip().lower()
    scope = req.scope.strip().upper()
    if scope not in KNOWN_SCOPES:
        raise HTTPException(status_code=422, detail=f"Cakupan '{scope}' tidak dikenal. Pakai NASIONAL atau kode gunung MAGMA (mis. MER, SMR).")
    if uname in _env_usernames() or db.query(OfficerAccountRow).filter(OfficerAccountRow.username == uname).first():
        raise HTTPException(status_code=409, detail=f"Username '{uname}' sudah dipakai.")
    digest, salt = _hash_password(req.password)
    row = OfficerAccountRow(
        username=uname,
        display_name=req.display_name.strip(),
        scope=scope,
        password_hash=digest,
        password_salt=salt,
        active=True,
        created_by=str(admin.get("sub") or ""),
        created_at=utc_now(),
    )
    db.add(row)
    db.commit()
    return {"username": uname, "display_name": row.display_name, "scope": scope, "source": "DASBOR", "active": True}


@app.patch("/api/admin/officers/{username}")
async def update_officer(
    username: str,
    payload: dict[str, Any],
    admin: dict[str, Any] = Depends(require_national_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(OfficerAccountRow).filter(OfficerAccountRow.username == username.strip().lower()).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Akun petugas tidak ditemukan (akun dari .env tidak bisa diubah dari dasbor).")
    if "active" in payload:
        if row.username == str(admin.get("sub") or "") and not bool(payload["active"]):
            raise HTTPException(status_code=400, detail="Tidak bisa menonaktifkan akun yang sedang dipakai.")
        row.active = bool(payload["active"])
    if "password" in payload:
        new_pw = str(payload["password"])
        if not 8 <= len(new_pw) <= 128:
            raise HTTPException(status_code=422, detail="Kata sandi baru minimal 8 karakter.")
        row.password_hash, row.password_salt = _hash_password(new_pw)
    db.commit()
    return {"username": row.username, "active": row.active}


@app.delete("/api/admin/officers/{username}")
async def delete_officer(
    username: str,
    admin: dict[str, Any] = Depends(require_national_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    uname = username.strip().lower()
    if uname == str(admin.get("sub") or ""):
        raise HTTPException(status_code=400, detail="Tidak bisa menghapus akun yang sedang dipakai.")
    row = db.query(OfficerAccountRow).filter(OfficerAccountRow.username == uname).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Akun petugas tidak ditemukan (akun dari .env dihapus lewat file .env).")
    db.delete(row)
    db.commit()
    return {"deleted": True, "username": uname}


@app.get("/api/admin/overview")
async def get_admin_overview(
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    scope = str(admin.get("scope") or "NASIONAL").upper()
    alerts = [r for r in db.query(AlertRow).order_by(AlertRow.issued_at.desc()).all() if _scope_allows(admin, r.volcano_code)]
    alert_map = {a.id: a for a in alerts}
    acks = (
        db.query(AlertAckRow)
        .filter(AlertAckRow.alert_id.in_(list(alert_map.keys()) or ["__none__"]))
        .order_by(AlertAckRow.acknowledged_at.desc())
        .all()
    )
    ack_counts = {
        "total": len(acks),
        "aman": sum(1 for a in acks if a.condition_status == "AMAN"),
        "siaga_evakuasi": sum(1 for a in acks if a.condition_status == "SIAGA_EVAKUASI"),
        "butuh_bantuan": sum(1 for a in acks if a.condition_status == "BUTUH_BANTUAN"),
    }

    def _pack_ack(a: AlertAckRow) -> dict[str, Any]:
        al = alert_map.get(a.alert_id)
        dist = None
        if a.lat is not None and a.lon is not None and al and al.target_lat is not None and al.target_lon is not None:
            dist = round(_haversine_km(a.lat, a.lon, al.target_lat, al.target_lon), 1)
        return {
            "id": a.id,
            "alert_id": a.alert_id,
            "volcano_name": al.volcano_name if al else "",
            "volcano_code": al.volcano_code if al else "",
            "recipient_name": a.recipient_name,
            "area_label": a.area_label,
            "condition_status": a.condition_status,
            "notes": a.notes,
            "lat": a.lat,
            "lon": a.lon,
            "distance_to_volcano_km": dist,
            "acknowledged_at": a.acknowledged_at.isoformat(),
        }

    need_help = [_pack_ack(a) for a in acks if a.condition_status == "BUTUH_BANTUAN"]
    recent_acks = [_pack_ack(a) for a in acks[:40]]

    inc_rows = [r for r in db.query(IncidentReportRow).order_by(IncidentReportRow.updated_at.desc()).all() if _scope_allows(admin, r.volcano_code)]
    payload: dict[str, Any] = {
        "scope": scope,
        "ack_summary": ack_counts,
        "need_help": need_help,
        "recent_acks": recent_acks,
        "incident_totals_all": _incident_totals(inc_rows, verified_only=False),
        "incident_totals_verified": _incident_totals(inc_rows, verified_only=True),
        "elevated_volcanoes": [],
        "geohazard_overview": None,
    }
    if scope == "NASIONAL":
        ov = await magma_v2_client.get_geohazard_overview()
        payload["geohazard_overview"] = ov
        lv = await get_v2_volcano_levels()
        payload["elevated_volcanoes"] = [
            it for it in (lv.get("items") or []) if int(it.get("level") or 1) >= 2
        ]
    return payload


@app.get("/api/mitigation/tasks")
async def list_mitigation_tasks(
    status: str = Query(default="", max_length=20),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    q = db.query(MitigationTaskRow)
    all_rows = q.order_by(MitigationTaskRow.updated_at.desc()).all()
    filtered = [r for r in all_rows if not status or r.status == status.upper()]
    return {
        "tasks": [
            MitigationTaskSchema(
                id=t.id,
                volcano_id=t.volcano_id,
                title=t.title,
                assignee=t.assignee,
                target_area=t.target_area,
                priority=t.priority,
                status=t.status,
                notes=t.notes,
                created_at=t.created_at,
                updated_at=t.updated_at,
            ).model_dump()
            for t in filtered
        ],
        "summary": {
            "total": len(all_rows),
            "belum": sum(1 for r in all_rows if r.status == "BELUM"),
            "proses": sum(1 for r in all_rows if r.status == "PROSES"),
            "selesai": sum(1 for r in all_rows if r.status == "SELESAI"),
        },
    }


@app.post("/api/mitigation/tasks")
async def create_mitigation_task(
    req: CreateMitigationTaskRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_volcano_scope(admin, req.volcano_id)
    now = utc_now()
    row = MitigationTaskRow(
        id=f"TASK-{uuid.uuid4().hex[:8].upper()}",
        volcano_id=req.volcano_id.strip().lower(),
        title=req.title.strip(),
        assignee=req.assignee.strip(),
        target_area=req.target_area.strip(),
        priority=req.priority,
        status=req.status,
        notes=req.notes.strip(),
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.commit()
    return MitigationTaskSchema(
        id=row.id,
        volcano_id=row.volcano_id,
        title=row.title,
        assignee=row.assignee,
        target_area=row.target_area,
        priority=row.priority,
        status=row.status,
        notes=row.notes,
        created_at=row.created_at,
        updated_at=row.updated_at,
    ).model_dump()


@app.patch("/api/mitigation/tasks/{task_id}")
async def update_mitigation_task(
    task_id: str,
    req: UpdateMitigationTaskRequest,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(MitigationTaskRow).filter(MitigationTaskRow.id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Tugas mitigasi '{task_id}' tidak ditemukan.")
    _require_volcano_scope(admin, row.volcano_id)
    if req.status is not None:
        row.status = req.status
    if req.priority is not None:
        row.priority = req.priority
    if req.assignee is not None:
        row.assignee = req.assignee.strip()
    if req.notes is not None:
        row.notes = req.notes.strip()
    row.updated_at = utc_now()
    db.commit()
    return MitigationTaskSchema(
        id=row.id,
        volcano_id=row.volcano_id,
        title=row.title,
        assignee=row.assignee,
        target_area=row.target_area,
        priority=row.priority,
        status=row.status,
        notes=row.notes,
        created_at=row.created_at,
        updated_at=row.updated_at,
    ).model_dump()


@app.delete("/api/mitigation/tasks/{task_id}")
async def delete_mitigation_task(
    task_id: str,
    admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(MitigationTaskRow).filter(MitigationTaskRow.id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Tugas mitigasi '{task_id}' tidak ditemukan.")
    _require_volcano_scope(admin, row.volcano_id)
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": task_id}


@app.get("/api/stream")
async def sse_stream() -> StreamingResponse:
    queue: asyncio.Queue[str] = asyncio.Queue(maxsize=20)
    _sse_subscribers.add(queue)

    async def event_generator():
        try:
            with SessionLocal() as db:
                initial = build_dashboard_payload(db).model_dump_json()
            yield f"data: {initial}\n\n"
            while True:
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"data: {data}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            _sse_subscribers.discard(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.websocket("/api/ws")
async def websocket_stream(websocket: WebSocket) -> None:
    await websocket.accept()
    _ws_clients.add(websocket)
    try:
        with SessionLocal() as db:
            await websocket.send_text(build_dashboard_payload(db).model_dump_json())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        _ws_clients.discard(websocket)
    except Exception:
        _ws_clients.discard(websocket)


# Deploy satu layanan (Render): backend juga menyajikan hasil build frontend dari FRONTEND_DIST.
# Dipasang paling akhir agar semua rute /api tetap didahulukan. Saat pengembangan lokal folder ini tidak ada.
_frontend_dist = Path(os.getenv("FRONTEND_DIST", "")) if os.getenv("FRONTEND_DIST") else None
if _frontend_dist and _frontend_dist.is_dir():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=_frontend_dist, html=True), name="frontend")
