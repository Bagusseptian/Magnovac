from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.content_loader import ContentLoader
from app.database import SessionLocal, default_parameter_set, get_db, init_db
from app.models import (
    AdminLoginRequest,
    AdminSessionSchema,
    AlertAckRequest,
    AlertAckRow,
    AlertAckSchema,
    AlertRow,
    CreateAlertRequest,
    CreateDeviceRequest,
    CreateEvacuationPostRequest,
    CreateMitigationTaskRequest,
    CreateShelterZoneRequest,
    CurrentStateRow,
    DashboardPayload,
    DataMode,
    DeviceRow,
    EvacuationPost,
    EventRow,
    IotTestRequest,
    MitigationTaskRow,
    MitigationTaskSchema,
    ModeRequest,
    ParameterSet,
    ParameterSetRow,
    ReplayControlRequest,
    ShelterSuggestion,
    SmartAlertSchema,
    SystemSettingRow,
    UpdateMitigationTaskRequest,
    utc_now,
)
from app.mqtt_dispatcher import MqttDispatcher
from app.rule_engine import RuleEngine
from app.sources.magma import MagmaSource
from app.sources.magma_v2 import magma_v2_client
from app.sources.replay import ReplaySource

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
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


def _sign_admin_token(username: str) -> tuple[str, datetime]:
    exp_dt = utc_now() + timedelta(hours=12)
    payload_bytes = json.dumps(
        {"sub": username, "role": "Petugas Posko / BPBD", "exp": int(exp_dt.timestamp())},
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
    return user


async def run_live_poll_cycle() -> DashboardPayload:
    fetch_res = (
        await magma_v2_client.fetch_volcano_observation(settings.default_volcano_id)
        if magma_v2_client.has_credentials()
        else None
    )
    if fetch_res is None or not fetch_res.ok:
        fetch_res = await magma_source.fetch_latest(settings.default_volcano_id)
    with SessionLocal() as db:
        result = rule_engine.apply_fetch_result(
            db=db,
            volcano_id=settings.default_volcano_id,
            mode=DataMode.LIVE,
            fetch_result=fetch_res,
        )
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
        result = rule_engine.apply_fetch_result(
            db=db,
            volcano_id=settings.default_volcano_id,
            mode=DataMode.SIMULATION,
            fetch_result=fetch_res,
        )
        if result.notify_iot and result.emitted_event:
            mqtt_dispatcher.publish_notification(result.emitted_event)
        payload = build_dashboard_payload(db, mode=DataMode.SIMULATION)
    await broadcast_dashboard_update()
    return payload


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
        db.commit()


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


async def handle_mqtt_status(volcano_id: str, device_id: str, status_val: str) -> None:
    now = utc_now()
    with SessionLocal() as db:
        mode = get_active_mode(db)
        dev = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
        if dev is None:
            dev = DeviceRow(
                device_id=device_id,
                volcano_id=volcano_id,
                location_label=f"Perangkat {device_id}",
                status=status_val,
                last_seen_at=now if status_val == "ONLINE" else None,
            )
            db.add(dev)
        else:
            dev.status = status_val
            if status_val == "ONLINE":
                dev.last_seen_at = now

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
    await broadcast_dashboard_update()


async def handle_mqtt_ack(volcano_id: str, device_id: str, data: dict[str, Any]) -> None:
    now = utc_now()
    with SessionLocal() as db:
        raw_mode = str(data.get("mode") or get_active_mode(db).value)
        mode = DataMode(raw_mode) if raw_mode in ("LIVE", "SIMULATION") else get_active_mode(db)
        dev = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
        if dev is None:
            dev = DeviceRow(
                device_id=device_id,
                volcano_id=volcano_id,
                location_label=f"Perangkat {device_id}",
                status="ONLINE",
            )
            db.add(dev)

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


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _scheduler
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
    _scheduler.add_job(replay_scheduler_tick, "interval", seconds=0.3, id="replay_tick")
    _scheduler.start()
    startup_poll_task: Optional[asyncio.Task[DashboardPayload]] = None
    if magma_v2_client.has_credentials() and settings.app_env != "test":
        startup_poll_task = asyncio.create_task(run_live_poll_cycle())
    try:
        yield
    finally:
        if startup_poll_task and not startup_poll_task.done():
            startup_poll_task.cancel()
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
    }


@app.get("/api/dashboard", response_model=DashboardPayload)
async def get_dashboard(
    mode: Optional[DataMode] = Query(default=None),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    return build_dashboard_payload(db, mode=mode)


@app.post("/api/auth/login")
async def admin_login(req: AdminLoginRequest) -> dict[str, Any]:
    u_ok = hmac.compare_digest(req.username.strip(), settings.admin_username)
    p_ok = hmac.compare_digest(req.password, settings.admin_password)
    if not (u_ok and p_ok):
        raise HTTPException(status_code=401, detail="Nama pengguna atau kata sandi petugas tidak sesuai.")
    token, exp_dt = _sign_admin_token(settings.admin_username)
    return {
        "authenticated": True,
        "username": settings.admin_username,
        "role": "Petugas Posko / BPBD",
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
        expires_at=datetime.fromtimestamp(int(user["exp"]), tz=timezone.utc),
    )


@app.post("/api/auth/logout")
async def admin_logout() -> dict[str, bool]:
    return {"ok": True}


@app.post("/api/mode", response_model=DashboardPayload)
async def switch_mode(
    req: ModeRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    set_active_mode(db, req.mode)
    payload = build_dashboard_payload(db, mode=req.mode)
    await broadcast_dashboard_update()
    return payload


@app.post("/api/live/poll", response_model=DashboardPayload)
async def manual_live_poll(_admin: dict[str, Any] = Depends(require_admin)) -> DashboardPayload:
    return await run_live_poll_cycle()


@app.get("/api/replay/scenarios")
async def list_replay_scenarios() -> list[dict[str, str]]:
    return replay_source.list_scenarios()


@app.post("/api/replay/control", response_model=DashboardPayload)
async def control_replay(
    req: ReplayControlRequest,
    _admin: dict[str, Any] = Depends(require_admin),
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
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DashboardPayload:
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
        status=req.status,
        last_mode=active_mode.value,
        last_level=1,
        last_seen_at=now if req.status == "ONLINE" else None,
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
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DashboardPayload:
    row = db.query(DeviceRow).filter(DeviceRow.device_id == device_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Perangkat '{device_id}' tidak ditemukan.")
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
    _admin: dict[str, Any] = Depends(require_admin),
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
    _admin: dict[str, Any] = Depends(require_admin),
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
    _admin: dict[str, Any] = Depends(require_admin),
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
    _admin: dict[str, Any] = Depends(require_admin),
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
        payload: dict[str, Any] = {
            "ok": True,
            "volcano_id": key,
            "volcano_name": obs.parameter_set.volcano_name,
            "level": obs.level,
            "level_label": obs.parameter_set.level_label,
            "observed_at": obs.observed_at.isoformat(),
            "wind_direction_deg": obs.parameter_set.wind_direction_deg,
            "wind_direction_label": obs.parameter_set.wind_direction_label,
            "official_recommendation": official_rec,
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


@app.get("/api/geolocate")
async def geolocate_via_ip() -> dict[str, Any]:
    """Fallback perkiraan lokasi jaringan saat perangkat PC/Windows tidak memiliki sensor GPS fisik."""
    import httpx

    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            r = await client.get("http://ip-api.com/json/?fields=status,city,regionName,lat,lon")
            if r.status_code == 200:
                data_ip = r.json()
                if data_ip.get("status") == "success" and isinstance(data_ip.get("lat"), (int, float)):
                    city = data_ip.get("city") or "Wilayah Anda"
                    region = data_ip.get("regionName") or ""
                    label = f"{city}, {region}".strip(" ,")
                    return {
                        "ok": True,
                        "lat": round(float(data_ip["lat"]), 4),
                        "lon": round(float(data_ip["lon"]), 4),
                        "label": f"{label} (Perkiraan Lokasi Jaringan)",
                    }
    except Exception:
        pass
    return {"ok": False}


@app.post("/api/iot/test")
async def trigger_iot_test(
    req: IotTestRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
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
async def get_content(profile: str = Query(default="dewasa")) -> dict[str, Any]:
    return content_loader.get_bundle(profile)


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


def _serialize_alert(db: Session, row: AlertRow) -> SmartAlertSchema:
    acks = (
        db.query(AlertAckRow)
        .filter(AlertAckRow.alert_id == row.id)
        .order_by(AlertAckRow.acknowledged_at.desc())
        .all()
    )
    ack_count = len(acks)
    target_n = max(1, row.target_recipients)
    ratio = round(min(100.0, (ack_count / target_n) * 100.0), 1)
    avg_sec = int(round(sum(a.response_time_sec for a in acks) / ack_count)) if ack_count > 0 else 0
    return SmartAlertSchema(
        id=row.id,
        volcano_id=row.volcano_id,
        volcano_name=row.volcano_name,
        level=row.level,
        source_type=row.source_type,
        title=row.title,
        summary=row.summary,
        official_recommendation=row.official_recommendation,
        target_area=row.target_area,
        target_recipients=row.target_recipients,
        mode=DataMode(row.mode) if row.mode in ("LIVE", "SIMULATION") else DataMode.LIVE,
        issued_at=row.issued_at,
        ack_count=ack_count,
        ack_ratio_pct=ratio,
        avg_response_sec=avg_sec,
        recent_acks=[
            AlertAckSchema(
                id=a.id,
                alert_id=a.alert_id,
                recipient_name=a.recipient_name,
                area_label=a.area_label,
                condition_status=a.condition_status,  # type: ignore[arg-type]
                notes=a.notes,
                acknowledged_at=a.acknowledged_at,
                response_time_sec=a.response_time_sec,
            )
            for a in acks[:8]
        ],
    )


@app.get("/api/alerts")
async def list_alerts(db: Session = Depends(get_db)) -> dict[str, Any]:
    rows = db.query(AlertRow).order_by(AlertRow.issued_at.desc()).limit(25).all()
    alerts = [_serialize_alert(db, r) for r in rows]
    total_alerts = len(alerts)
    total_acks = sum(a.ack_count for a in alerts)
    total_targets = sum(max(1, a.target_recipients) for a in alerts)
    overall_ratio = round(min(100.0, (total_acks / max(1, total_targets)) * 100.0), 1) if total_alerts else 0.0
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


@app.post("/api/alerts")
async def create_smart_alert(
    req: CreateAlertRequest,
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    now = utc_now()
    row = AlertRow(
        id=f"ALERT-{uuid.uuid4().hex[:8].upper()}",
        volcano_id=req.volcano_id.strip().lower(),
        volcano_name=req.volcano_name.strip(),
        level=req.level,
        source_type=req.source_type,
        title=req.title.strip(),
        summary=req.summary.strip(),
        official_recommendation=req.official_recommendation.strip(),
        target_area=req.target_area.strip(),
        target_recipients=req.target_recipients,
        mode=req.mode.value,
        issued_at=now,
    )
    db.add(row)
    db.commit()
    await broadcast_dashboard_update()
    return _serialize_alert(db, row).model_dump()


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

    # Idempotent upsert: 1 perangkat/warga hanya dihitung 1x per alert (klik ulang memperbarui kondisi)
    existing = None
    if clean_tok != "anon":
        existing = (
            db.query(AlertAckRow)
            .filter(AlertAckRow.alert_id == row.id, AlertAckRow.client_token == clean_tok)
            .first()
        )
    if existing is None:
        existing = (
            db.query(AlertAckRow)
            .filter(
                AlertAckRow.alert_id == row.id,
                AlertAckRow.recipient_name == clean_name,
                AlertAckRow.area_label == clean_area,
            )
            .first()
        )

    is_updated = existing is not None
    if existing is not None:
        existing.client_token = clean_tok
        existing.recipient_name = clean_name
        existing.area_label = clean_area
        existing.condition_status = req.condition_status
        existing.notes = req.notes.strip()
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
            acknowledged_at=now,
            response_time_sec=resp_sec,
        )
        db.add(ack)
    db.commit()
    await broadcast_dashboard_update()
    res = _serialize_alert(db, row).model_dump()
    res["already_acknowledged"] = is_updated
    return res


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
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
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
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(MitigationTaskRow).filter(MitigationTaskRow.id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Tugas mitigasi '{task_id}' tidak ditemukan.")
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
    _admin: dict[str, Any] = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = db.query(MitigationTaskRow).filter(MitigationTaskRow.id == task_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Tugas mitigasi '{task_id}' tidak ditemukan.")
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
