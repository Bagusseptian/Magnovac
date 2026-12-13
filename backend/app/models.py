from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import Boolean, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.danger_zones import DangerZones, parse_danger_zones
from app.quake_trend import QuakeTrend, analyze_quake_trend


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DataMode(str, Enum):
    LIVE = "LIVE"
    SIMULATION = "SIMULATION"


LEVEL_LABELS: dict[int, str] = {
    1: "Normal",
    2: "Waspada",
    3: "Siaga",
    4: "Awas",
}

LEVEL_ROMAN: dict[int, str] = {
    1: "Level I",
    2: "Level II",
    3: "Level III",
    4: "Level IV",
}


# --- Pydantic v2 Domain Schemas ---


class HazardZone(BaseModel):
    level: int = Field(ge=1, le=4)
    radius_km: float = Field(ge=0.0)
    sectors: str
    recommendation: str


class EvacuationPost(BaseModel):
    name: str
    distance_km: float = Field(ge=0.0)
    route: str
    capacity: int = Field(ge=0)
    lat: Optional[float] = None
    lon: Optional[float] = None


class CreateEvacuationPostRequest(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    distance_km: float = Field(ge=0.1, le=100.0)
    route: str = Field(min_length=3, max_length=220)
    capacity: int = Field(ge=10, le=50000)
    lat: Optional[float] = None
    lon: Optional[float] = None


class ShelterSuggestion(BaseModel):
    name: str
    sector: str
    min_distance_km: float = Field(ge=0.0, default=8.0)
    notes: str


class CreateShelterZoneRequest(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    sector: str = Field(min_length=2, max_length=120)
    min_distance_km: float = Field(ge=0.0, le=100.0, default=8.0)
    notes: str = Field(min_length=3, max_length=260)


class AgriThreshold(BaseModel):
    ash_mm: float = Field(ge=0.0)
    water_turbidity_risk: str
    warning_active: bool = False


class QuakeTypeStat(BaseModel):
    quake_type: str
    count: int = Field(ge=0)
    amp_min_mm: float = Field(ge=0.0, default=0.0)
    amp_max_mm: float = Field(ge=0.0, default=0.0)
    duration_range_sec: str = ""


class DailyQuakePoint(BaseModel):
    date: str
    tektonik_jauh: int = 0
    tektonik_lokal: int = 0
    vulkanik_dangkal: int = 0
    vulkanik_dalam: int = 0
    hybrid: int = 0
    low_freq: int = 0
    guguran: int = 0
    hembusan: int = 0
    lainnya: int = 0


class ClimatologyInfo(BaseModel):
    weather: str = "Tidak dilaporkan PVMBG"
    wind_speed_label: str = "Tidak dilaporkan"
    wind_speed_kmh: Optional[float] = None
    wind_direction_label: str = "Utara"
    official_wind_text: str = ""
    wind_source: str = ""
    wind_model_time: str = ""
    wind_attribution: str = ""
    temp_c: str = "Tidak dilaporkan PVMBG"
    humidity_pct: str = "Tidak dilaporkan PVMBG"
    pressure_mmhg: str = "Tidak dilaporkan PVMBG"
    period_label: str = ""
    author: str = ""
    visual_observation: str = ""


class VonaInfo(BaseModel):
    # None = belum ada VONA resmi; kode VONA tidak boleh ditebak dari level.
    color_code: Optional[Literal["GREEN", "YELLOW", "ORANGE", "RED"]] = None
    issued_at: str = ""
    ash_cloud: str = ""
    summary: str = "Belum ada VONA yang termuat dari MAGMA untuk gunung ini."
    source_url: str = "https://magma.esdm.go.id/vona?code=MER"


class EruptionMetrics(BaseModel):
    lava_avalanche_count: int = Field(ge=0, default=0)
    lava_max_distance_m: int = Field(ge=0, default=0)
    river_sectors: str = "Kali Krasak / Bebeng"
    ash_column_m: int = Field(ge=0, default=0)
    visual_photo_url: str = ""
    visual_photo_caption: str = ""
    elevation_m: int = 2968
    volcano_coords_label: str = "Latitude -7.542°LU, Longitude 110.442°BT"


class SeismographReading(BaseModel):
    amplitude_mm: float = Field(ge=0.0, default=4.0)
    frequency_hz: float = Field(ge=0.0, default=1.8)
    quake_count_6h: int = Field(ge=0, default=3)
    dominant_event: str = "Gempa hembusan ringan"
    is_illustrative: bool = True
    quake_breakdown: list[QuakeTypeStat] = Field(default_factory=list)
    quake_history_series: list[DailyQuakePoint] = Field(default_factory=list)
    climatology: ClimatologyInfo = Field(default_factory=ClimatologyInfo)
    vona: VonaInfo = Field(default_factory=VonaInfo)
    eruption: EruptionMetrics = Field(default_factory=EruptionMetrics)
    # Selalu dihitung ulang dari quake_history_series, jadi tidak bisa berbeda dari data yang ditampilkan.
    quake_trend: Optional[QuakeTrend] = None

    @model_validator(mode="after")
    def _derive_quake_trend(self) -> "SeismographReading":
        self.quake_trend = analyze_quake_trend(self.quake_history_series) if self.quake_history_series else None
        return self


class ParameterSet(BaseModel):
    id: str
    volcano_id: str
    volcano_name: str
    region: str
    level: int = Field(ge=1, le=4)
    level_label: str
    hazard_zones: list[HazardZone] = Field(default_factory=list)
    evacuation_posts: list[EvacuationPost] = Field(default_factory=list)
    shelter_zones: list[ShelterSuggestion] = Field(default_factory=list)
    wind_direction_deg: int = Field(ge=0, le=359, default=135)
    wind_direction_label: str = "Tenggara"
    ash_dispersion_sectors: list[str] = Field(default_factory=list)
    agri_thresholds: AgriThreshold = Field(
        default_factory=lambda: AgriThreshold(ash_mm=0.0, water_turbidity_risk="Rendah", warning_active=False)
    )


class CurrentStateSchema(BaseModel):
    volcano_id: str
    volcano_name: str
    mode: DataMode
    report_id: str
    confirmed_level: int = Field(ge=1, le=4)
    level_label: str
    pending_level: Optional[int] = Field(default=None, ge=1, le=4)
    pending_streak: int = 0
    previous_level: Optional[int] = None
    level_delta: int = 0
    observed_at: datetime
    fetched_at: datetime
    stale_minutes: int = 0
    is_stale: bool = False
    fetch_error: Optional[str] = None
    activity_summary: str
    wind_status: str
    ash_impact_status: str
    iot_trigger_active: bool = False
    agri_warning_active: bool = False
    anomaly_flag: bool = False
    seismograph: SeismographReading = Field(default_factory=SeismographReading)
    updated_at: datetime


class EventSchema(BaseModel):
    event_id: str
    volcano_id: str
    mode: DataMode
    event_type: str
    urgency: str
    level: int = Field(ge=1, le=4)
    pattern: str
    message: str
    issued_at: datetime
    expires_at: datetime


class DeviceSchema(BaseModel):
    device_id: str
    volcano_id: str
    location_label: str
    status: Literal["ONLINE", "OFFLINE"]
    last_ack_at: Optional[datetime] = None
    last_ack_event_id: Optional[str] = None
    last_mode: DataMode = DataMode.SIMULATION
    last_level: int = 1
    rssi: Optional[int] = None
    last_seen_at: Optional[datetime] = None


class ModeRequest(BaseModel):
    mode: DataMode


class ReplayControlRequest(BaseModel):
    action: Literal["load", "play", "pause", "step", "reset"]
    scenario: Optional[str] = None
    speed: Optional[Literal[1, 10, 60]] = None


class IotTestRequest(BaseModel):
    mode: DataMode = DataMode.SIMULATION
    level: int = Field(default=3, ge=1, le=4)
    volcano_id: str = "merapi"
    confirmed_live: bool = False


class CreateDeviceRequest(BaseModel):
    device_id: str = Field(min_length=3, max_length=64)
    location_label: str = Field(min_length=3, max_length=120)
    volcano_id: str = "merapi"


class ReplayStatusSchema(BaseModel):
    scenario_id: str
    scenario_title: str
    playing: bool
    speed: Literal[1, 10, 60]
    current_step: int
    total_steps: int
    current_step_label: str = ""


class DashboardPayload(BaseModel):
    active_mode: DataMode
    parameter_set: ParameterSet
    current_state: CurrentStateSchema
    devices: list[DeviceSchema]
    events: list[EventSchema]
    replay: ReplayStatusSchema
    mqtt_connected: bool
    # Radius & sektor bahaya dari rekomendasi level aktif (teks PVMBG di mode Live, skenario di Simulasi).
    official_recommendation: str = ""
    danger_zones: Optional[DangerZones] = None

    @model_validator(mode="after")
    def _derive_danger_zones(self) -> "DashboardPayload":
        rec = next(
            (z.recommendation for z in self.parameter_set.hazard_zones if z.level == self.current_state.confirmed_level),
            "",
        )
        # Live: hanya teks yang sama dengan laporan VAR yang diambil (activity_summary), bukan data contoh bawaan.
        if self.active_mode == DataMode.LIVE and rec.strip() != self.current_state.activity_summary.strip():
            rec = ""
        self.official_recommendation = rec
        self.danger_zones = parse_danger_zones(rec)
        return self


# --- Magnovac Hackathon Domain Schemas (Smart Alert, Ack, Mitigation Tracker, Geohazard, Auth) ---


class AdminLoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)


class AdminSessionSchema(BaseModel):
    authenticated: bool
    username: Optional[str] = None
    role: Optional[str] = None
    scope: Optional[str] = None
    expires_at: Optional[datetime] = None


class CreateAlertRequest(BaseModel):
    volcano_id: str = Field(default="merapi", min_length=2, max_length=64)
    volcano_code: Optional[str] = Field(default=None, max_length=16)
    volcano_name: str = Field(default="Gunung Merapi", min_length=2, max_length=120)
    level: int = Field(default=1, ge=1, le=4)
    source_type: Literal["STATUS_CHANGE", "VEN", "VONA", "EARTHQUAKE", "MANUAL_ADMIN"] = "MANUAL_ADMIN"
    title: str = Field(min_length=3, max_length=180)
    summary: str = Field(min_length=3, max_length=1500)
    official_recommendation: str = Field(min_length=3, max_length=8000)
    target_area: str = Field(default="Seluruh kawasan rawan sekitar gunung", min_length=2, max_length=160)
    target_recipients: int = Field(default=0, ge=0, le=100000)
    target_lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    target_lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    target_radius_km: float = Field(default=15.0, ge=1.0, le=100.0)
    mode: DataMode = DataMode.LIVE
    # Ikut membunyikan sirene dusun (MQTT gunung/{id}/notif) dengan pola sesuai level & mode alert.
    sound_sirens: bool = False


class AlertAckRequest(BaseModel):
    client_token: str = Field(default="anon", min_length=1, max_length=96)
    recipient_name: str = Field(default="Warga Sekitar", min_length=2, max_length=80)
    area_label: str = Field(default="Sekitar Lereng", min_length=2, max_length=120)
    condition_status: Literal["AMAN", "SIAGA_EVAKUASI", "BUTUH_BANTUAN"] = "AMAN"
    notes: str = Field(default="", max_length=240)
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0)


class AlertAckSchema(BaseModel):
    id: str
    alert_id: str
    client_token: str = "anon"
    recipient_name: str
    area_label: str
    condition_status: Literal["AMAN", "SIAGA_EVAKUASI", "BUTUH_BANTUAN"]
    notes: str = ""
    lat: Optional[float] = None
    lon: Optional[float] = None
    acknowledged_at: datetime
    response_time_sec: int = 0


class SmartAlertSchema(BaseModel):
    id: str
    volcano_id: str
    volcano_code: Optional[str] = None
    volcano_name: str
    level: int
    source_type: str
    title: str
    summary: str
    official_recommendation: str
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"
    target_area: str
    target_recipients: int
    target_lat: Optional[float] = None
    target_lon: Optional[float] = None
    target_radius_km: float = 15.0
    distance_km: Optional[float] = None
    is_targeted_to_you: bool = False
    you_acknowledged: bool = False
    your_condition: Optional[str] = None
    mode: DataMode
    issued_at: datetime
    closed_at: Optional[datetime] = None
    ack_count: int = 0
    ack_safe: int = 0
    ack_evacuating: int = 0
    ack_need_help: int = 0
    ack_ratio_pct: float = 0.0
    avg_response_sec: int = 0
    recent_acks: list[AlertAckSchema] = Field(default_factory=list)


class CreateMitigationTaskRequest(BaseModel):
    volcano_id: str = Field(default="merapi", min_length=2, max_length=64)
    title: str = Field(min_length=3, max_length=180)
    assignee: str = Field(min_length=2, max_length=100)
    target_area: str = Field(min_length=2, max_length=140)
    priority: Literal["TINGGI", "SEDANG", "RENDAH"] = "SEDANG"
    status: Literal["BELUM", "PROSES", "SELESAI"] = "BELUM"
    notes: str = Field(default="", max_length=320)


class UpdateMitigationTaskRequest(BaseModel):
    status: Optional[Literal["BELUM", "PROSES", "SELESAI"]] = None
    priority: Optional[Literal["TINGGI", "SEDANG", "RENDAH"]] = None
    assignee: Optional[str] = Field(default=None, min_length=2, max_length=100)
    notes: Optional[str] = Field(default=None, max_length=320)


class MitigationTaskSchema(BaseModel):
    id: str
    volcano_id: str
    title: str
    assignee: str
    target_area: str
    priority: str
    status: str
    notes: str
    created_at: datetime
    updated_at: datetime


class EarthquakeItemSchema(BaseModel):
    id: str
    title: str
    occurred_at: str
    magnitude: Optional[float] = None
    depth_km: Optional[float] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    region: str = ""
    nearest_city: str = ""
    intensity: str = ""
    tsunami_potential: str = ""
    recommendation: str = ""
    thumbnail_url: Optional[str] = None
    summary: str = ""
    source_url: Optional[str] = None
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


class CapAlertItemSchema(BaseModel):
    id: str
    title: str
    updated: str
    summary: str
    link: str
    alert_kind: Literal["VEN", "VONA", "OTHER"] = "OTHER"


class VisualStationItemSchema(BaseModel):
    id: str
    volcano_code: str
    volcano_name: str
    station: str
    sensor: str = "CCTV"
    captured_at: str = ""
    image_url: str = ""
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


class HelicorderItemSchema(BaseModel):
    id: int
    volcano_code: str
    volcano_name: str
    scnl: str
    station: str
    channel: str = "EHZ"
    image_url: str = ""
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


class VolcanoNoticeItemSchema(BaseModel):
    id: str
    kind: Literal["VEN", "VONA"]
    volcano_code: str
    volcano_name: str
    issued_at: str
    status_or_code: str
    summary: str
    official_recommendation: str = ""
    lat: Optional[float] = None
    lon: Optional[float] = None
    photo_url: Optional[str] = None
    share_url: Optional[str] = None
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


class CreateIncidentReportRequest(BaseModel):
    volcano_code: str = Field(default="MER", min_length=2, max_length=16)
    area_label: str = Field(min_length=2, max_length=160)
    lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    lon: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    deaths: int = Field(default=0, ge=0, le=1000000)
    missing: int = Field(default=0, ge=0, le=1000000)
    injured: int = Field(default=0, ge=0, le=1000000)
    evacuated: int = Field(default=0, ge=0, le=1000000)
    safe_count: int = Field(default=0, ge=0, le=1000000)
    shelter_name: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=500)
    source_note: str = Field(min_length=2, max_length=200)


class UpdateIncidentReportRequest(BaseModel):
    area_label: Optional[str] = Field(default=None, min_length=2, max_length=160)
    deaths: Optional[int] = Field(default=None, ge=0, le=1000000)
    missing: Optional[int] = Field(default=None, ge=0, le=1000000)
    injured: Optional[int] = Field(default=None, ge=0, le=1000000)
    evacuated: Optional[int] = Field(default=None, ge=0, le=1000000)
    safe_count: Optional[int] = Field(default=None, ge=0, le=1000000)
    shelter_name: Optional[str] = Field(default=None, max_length=160)
    notes: Optional[str] = Field(default=None, max_length=500)
    source_note: Optional[str] = Field(default=None, min_length=2, max_length=200)
    verification: Optional[Literal["BELUM_TERVERIFIKASI", "TERVERIFIKASI"]] = None


class IncidentReportSchema(BaseModel):
    id: str
    volcano_code: str
    area_label: str
    lat: Optional[float] = None
    lon: Optional[float] = None
    deaths: int = 0
    missing: int = 0
    injured: int = 0
    evacuated: int = 0
    safe_count: int = 0
    shelter_name: str = ""
    notes: str = ""
    source_note: str = ""
    verification: str = "BELUM_TERVERIFIKASI"
    reported_by: str = ""
    reported_at: datetime
    updated_at: datetime


class GroundMovementItemSchema(BaseModel):
    id: str
    title: str
    reporter: str = ""
    occurred_at: str = ""
    lat: Optional[float] = None
    lon: Optional[float] = None
    province: str = ""
    city: str = ""
    district: str = ""
    vulnerability: str = ""
    recommendation: str = ""
    share_url: Optional[str] = None
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


class PressReleaseItemSchema(BaseModel):
    id: str
    title: str
    date: str = ""
    author: str = ""
    letter_number: str = ""
    volcano_name: Optional[str] = None
    thumbnail_url: Optional[str] = None
    detail_url: Optional[str] = None
    source_attribution: str = "Sumber: MAGMA Indonesia, PVMBG"


# --- SQLAlchemy ORM Tables ---


class Base(DeclarativeBase):
    pass


class SystemSettingRow(Base):
    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(String(255), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class ParameterSetRow(Base):
    __tablename__ = "parameter_sets"
    __table_args__ = (UniqueConstraint("volcano_id", "mode", name="uq_param_volcano_mode"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    mode: Mapped[str] = mapped_column(String(20), nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CurrentStateRow(Base):
    __tablename__ = "current_states"
    __table_args__ = (UniqueConstraint("volcano_id", "mode", name="uq_state_volcano_mode"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    volcano_name: Mapped[str] = mapped_column(String(120), nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False)
    report_id: Mapped[str] = mapped_column(String(120), nullable=False)
    confirmed_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    pending_level: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    pending_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    previous_level: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    level_delta: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    is_stale: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    fetch_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    activity_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    wind_status: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ash_impact_status: Mapped[str] = mapped_column(Text, nullable=False, default="")
    iot_trigger_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    agri_warning_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    anomaly_flag: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    seismograph_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class EventRow(Base):
    __tablename__ = "events"

    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    event_type: Mapped[str] = mapped_column(String(50), nullable=False)
    urgency: Mapped[str] = mapped_column(String(20), nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    pattern: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class DeviceRow(Base):
    __tablename__ = "devices"

    device_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, default="merapi")
    location_label: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="OFFLINE")
    last_ack_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_ack_event_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    last_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="SIMULATION")
    last_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    rssi: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class MagmaTokenRow(Base):
    __tablename__ = "magma_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token: Mapped[str] = mapped_column(Text, nullable=False)
    token_type: Mapped[str] = mapped_column(String(32), nullable=False, default="Bearer")
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    last_login_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    # Kapan boleh login lagi: >= 1 jam setelah percobaan terakhir (berhasil/gagal), atau lebih lama bila MAGMA
    # mengirim Retry-After. Disimpan di database agar tidak hilang saat server dijalankan ulang.
    next_login_allowed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class MagmaCacheRow(Base):
    __tablename__ = "magma_api_cache"

    cache_key: Mapped[str] = mapped_column(String(160), primary_key=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class AlertRow(Base):
    __tablename__ = "smart_alerts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    volcano_code: Mapped[Optional[str]] = mapped_column(String(16), nullable=True, index=True)
    volcano_name: Mapped[str] = mapped_column(String(120), nullable=False)
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    source_type: Mapped[str] = mapped_column(String(40), nullable=False, default="MANUAL_ADMIN")
    source_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    official_recommendation: Mapped[str] = mapped_column(Text, nullable=False)
    target_area: Mapped[str] = mapped_column(String(160), nullable=False)
    target_recipients: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    target_lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_radius_km: Mapped[float] = mapped_column(Float, nullable=False, default=15.0)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="LIVE", index=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    # Diisi saat alert berakhir (mis. simulasi dikembalikan normal): warga tidak lagi diminta menjawab.
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class AlertAckRow(Base):
    __tablename__ = "alert_acknowledgements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    alert_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    client_token: Mapped[str] = mapped_column(String(96), nullable=False, default="anon", index=True)
    recipient_name: Mapped[str] = mapped_column(String(80), nullable=False)
    area_label: Mapped[str] = mapped_column(String(120), nullable=False)
    condition_status: Mapped[str] = mapped_column(String(32), nullable=False, default="AMAN")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    acknowledged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    response_time_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class MitigationTaskRow(Base):
    __tablename__ = "mitigation_tasks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    volcano_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    assignee: Mapped[str] = mapped_column(String(100), nullable=False)
    target_area: Mapped[str] = mapped_column(String(140), nullable=False)
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="SEDANG")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="BELUM")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class IncidentReportRow(Base):
    __tablename__ = "incident_reports"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    volcano_code: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    area_label: Mapped[str] = mapped_column(String(160), nullable=False)
    lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    deaths: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    missing: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    injured: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    evacuated: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    safe_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    shelter_name: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    source_note: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    verification: Mapped[str] = mapped_column(String(32), nullable=False, default="BELUM_TERVERIFIKASI")
    reported_by: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class OfficerAccountRow(Base):
    """Akun petugas yang ditambahkan Admin Pusat dari dasbor (sandi disimpan sebagai hash PBKDF2-SHA256)."""

    __tablename__ = "officer_accounts"

    username: Mapped[str] = mapped_column(String(40), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(80), nullable=False, default="")
    scope: Mapped[str] = mapped_column(String(16), nullable=False, default="NASIONAL")
    password_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    password_salt: Mapped[str] = mapped_column(String(64), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_by: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CreateOfficerRequest(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[a-z0-9._-]+$")
    display_name: str = Field(default="", max_length=80)
    password: str = Field(min_length=8, max_length=128)
    scope: str = Field(default="NASIONAL", min_length=3, max_length=16, pattern=r"^[A-Za-z]+$")


class ResetOfficerPasswordRequest(BaseModel):
    password: str = Field(min_length=8, max_length=128)
