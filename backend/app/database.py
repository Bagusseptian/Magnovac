from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.models import (
    AgriThreshold,
    AlertAckRow,
    AlertRow,
    Base,
    CurrentStateRow,
    DataMode,
    DeviceRow,
    EvacuationPost,
    HazardZone,
    MitigationTaskRow,
    ParameterSet,
    ParameterSetRow,
    ShelterSuggestion,
    SystemSettingRow,
    utc_now,
)

settings = get_settings()

db_url = settings.resolved_database_url
# Ensure parent directory exists for SQLite files
if db_url.startswith("sqlite:///"):
    db_rel = db_url.replace("sqlite:///", "", 1)
    db_path = Path(db_rel)
    if db_path.parent and str(db_path.parent) != ".":
        db_path.parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(
    db_url,
    connect_args={"check_same_thread": False} if db_url.startswith("sqlite") else {},
    echo=False,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def default_parameter_set(volcano_id: str = "merapi") -> ParameterSet:
    return ParameterSet(
        id=f"{volcano_id}-default",
        volcano_id=volcano_id,
        volcano_name="Gunung Merapi",
        region="DI Yogyakarta & Jawa Tengah (contoh data)",
        level=1,
        level_label="Normal",
        hazard_zones=[
            HazardZone(
                level=1,
                radius_km=0.0,
                sectors="Kawah puncak",
                recommendation="Aktivitas normal. Tetap ikuti informasi resmi PVMBG dan BPBD setempat.",
            ),
            HazardZone(
                level=2,
                radius_km=3.0,
                sectors="Puncak dan hulu sungai (contoh data)",
                recommendation="Warga menjauhi radius 3 km dari puncak.",
            ),
            HazardZone(
                level=3,
                radius_km=5.0,
                sectors="Sektor selatan dan barat daya (contoh data)",
                recommendation="Siapkan tas siaga, amankan kelompok rentan dan ternak.",
            ),
            HazardZone(
                level=4,
                radius_km=7.0,
                sectors="Sektor selatan, barat daya, dan tenggara (contoh data)",
                recommendation="Segera evakuasi ke titik kumpul resmi BPBD setempat.",
            ),
        ],
        evacuation_posts=[
            EvacuationPost(
                name="Balai Desa Glagaharjo (contoh data)",
                distance_km=8.5,
                route="Jalan Raya Cangkringan ke selatan (contoh data)",
                capacity=450,
            ),
            EvacuationPost(
                name="Lapangan Wukirsari (contoh data)",
                distance_km=10.2,
                route="Jalur evakuasi utama Cangkringan (contoh data)",
                capacity=800,
            ),
        ],
        shelter_zones=[
            ShelterSuggestion(
                name="Zona Aman Luar KRB (> 8 km)",
                sector="Selatan, Barat Daya, & Tenggara",
                min_distance_km=8.0,
                notes="Area aman dari guguran lava & awan panas langsung.",
            ),
            ShelterSuggestion(
                name="Ruang Tertutup Tahan Abu",
                sector="Sleman Timur & Klaten Luar KRB",
                min_distance_km=10.0,
                notes="Pilih gedung berventilasi tertutup jika terjadi hujan abu terbawa angin.",
            ),
        ],
        wind_direction_deg=135,
        wind_direction_label="Tenggara",
        ash_dispersion_sectors=["Belum ada sebaran abu"],
        agri_thresholds=AgriThreshold(ash_mm=0.0, water_turbidity_risk="Rendah", warning_active=False),
    )


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
    # Pastikan kolom seismograph_json tersedia pada database yang sudah ada
    with engine.begin() as conn:
        token_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(magma_tokens)")).fetchall()]
        if token_cols and "next_login_allowed_at" not in token_cols:
            conn.execute(text("ALTER TABLE magma_tokens ADD COLUMN next_login_allowed_at DATETIME"))
        cols = [row[1] for row in conn.execute(text("PRAGMA table_info(current_states)")).fetchall()]
        if "seismograph_json" not in cols:
            conn.execute(text("ALTER TABLE current_states ADD COLUMN seismograph_json TEXT"))
        ack_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(alert_acknowledgements)")).fetchall()]
        if "client_token" not in ack_cols:
            conn.execute(text("ALTER TABLE alert_acknowledgements ADD COLUMN client_token VARCHAR(96) DEFAULT 'anon' NOT NULL"))
        if "lat" not in ack_cols:
            conn.execute(text("ALTER TABLE alert_acknowledgements ADD COLUMN lat FLOAT"))
        if "lon" not in ack_cols:
            conn.execute(text("ALTER TABLE alert_acknowledgements ADD COLUMN lon FLOAT"))
        alert_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(smart_alerts)")).fetchall()]
        if "volcano_code" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN volcano_code VARCHAR(16)"))
        if "source_ref" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN source_ref VARCHAR(120)"))
        if "target_lat" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN target_lat FLOAT"))
        if "target_lon" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN target_lon FLOAT"))
        if "closed_at" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN closed_at DATETIME"))
        if "target_radius_km" not in alert_cols:
            conn.execute(text("ALTER TABLE smart_alerts ADD COLUMN target_radius_km FLOAT DEFAULT 15.0 NOT NULL"))
        conn.execute(
            text(
                "UPDATE smart_alerts SET volcano_code='MER', target_lat=-7.542, target_lon=110.442, "
                "target_radius_km=COALESCE(target_radius_km, 15.0) WHERE target_lat IS NULL"
            )
        )
    now = utc_now()
    default_mode = (
        DataMode.LIVE.value
        if (settings.magma_app_id.strip() and settings.magma_secret_key.strip())
        else DataMode.SIMULATION.value
    )
    with SessionLocal() as db:
        if not db.query(SystemSettingRow).filter(SystemSettingRow.key == "active_mode").first():
            db.add(SystemSettingRow(key="active_mode", value=default_mode, updated_at=now))

        base_param = default_parameter_set(settings.default_volcano_id)
        for mode in (DataMode.LIVE.value, DataMode.SIMULATION.value):
            has_param = (
                db.query(ParameterSetRow)
                .filter(ParameterSetRow.volcano_id == base_param.volcano_id, ParameterSetRow.mode == mode)
                .first()
            )
            if not has_param:
                db.add(
                    ParameterSetRow(
                        volcano_id=base_param.volcano_id,
                        mode=mode,
                        payload_json=base_param.model_dump_json(),
                        updated_at=now,
                    )
                )

            has_state = (
                db.query(CurrentStateRow)
                .filter(CurrentStateRow.volcano_id == base_param.volcano_id, CurrentStateRow.mode == mode)
                .first()
            )
            if not has_state:
                db.add(
                    CurrentStateRow(
                        volcano_id=base_param.volcano_id,
                        volcano_name=base_param.volcano_name,
                        mode=mode,
                        report_id=f"{mode}-INIT-001",
                        confirmed_level=1,
                        pending_level=None,
                        pending_streak=0,
                        previous_level=None,
                        level_delta=0,
                        observed_at=now,
                        fetched_at=now,
                        is_stale=False,
                        fetch_error=None,
                        activity_summary="Pemantauan awal aktif. Menunggu pembaruan laporan sumber.",
                        wind_status="Angin tenang menuju tenggara.",
                        ash_impact_status="Tidak ada hujan abu teramati.",
                        iot_trigger_active=False,
                        agri_warning_active=False,
                        anomaly_flag=False,
                        updated_at=now,
                    )
                )

        default_devices = [
            ("esp32-dusun-01", "Pos Dusun Kaliadem (contoh data)"),
            ("esp32-dusun-02", "Pos Dusun Petung (contoh data)"),
        ]
        for dev_id, label in default_devices:
            if not db.query(DeviceRow).filter(DeviceRow.device_id == dev_id).first():
                db.add(
                    DeviceRow(
                        device_id=dev_id,
                        volcano_id=settings.default_volcano_id,
                        location_label=label,
                        status="OFFLINE",
                        last_mode=DataMode.SIMULATION.value,
                        last_level=1,
                    )
                )

        if db.query(AlertRow).count() == 0:
            init_alert_id = "ALERT-INIT-001"
            db.add(
                AlertRow(
                    id=init_alert_id,
                    volcano_id=settings.default_volcano_id,
                    volcano_code="MER",
                    volcano_name="Gunung Merapi",
                    level=3,
                    source_type="STATUS_CHANGE",
                    source_ref="SEED:MER:3",
                    title="Pemantauan Aktivitas Gunung Merapi — Level III (Siaga)",
                    summary="Penerusan informasi status resmi MAGMA Indonesia PVMBG untuk kesiapsiagaan warga sekitar kawasan rawan bencana.",
                    official_recommendation=(
                        "Potensi bahaya saat ini berupa guguran lava dan awan panas pada sektor selatan-barat daya "
                        "serta sektor tenggara. Masyarakat agar tidak melakukan kegiatan apapun di daerah potensi bahaya "
                        "dan mewaspadai bahaya lahar terutama saat terjadi hujan di seputar puncak."
                    ),
                    target_area="Kawasan Rawan Bencana (Kemalang, Pakem, Cangkringan, Dukun)",
                    target_recipients=40,
                    target_lat=-7.542,
                    target_lon=110.442,
                    target_radius_km=15.0,
                    mode=DataMode.LIVE.value,
                    issued_at=now,
                )
            )
            db.add(
                AlertAckRow(
                    id="ACK-INIT-001",
                    alert_id=init_alert_id,
                    recipient_name="Relawan Pos Dusun Kaliadem",
                    area_label="Cangkringan, Sleman",
                    condition_status="SIAGA_EVAKUASI",
                    notes="Masker & kendaraan siaga desa sudah disiagakan.",
                    acknowledged_at=now,
                    response_time_sec=95,
                )
            )

        if db.query(MitigationTaskRow).count() == 0:
            seed_tasks = [
                MitigationTaskRow(
                    id="TASK-INIT-001",
                    volcano_id=settings.default_volcano_id,
                    title="Verifikasi stok masker N95 & logistik pos pengungsian desa",
                    assignee="Regu Logistik BPBD",
                    target_area="Pos Dompol, Kemalang",
                    priority="TINGGI",
                    status="SELESAI",
                    notes="Stok 350 masker & tandon air bersih siap pakai.",
                    created_at=now,
                    updated_at=now,
                ),
                MitigationTaskRow(
                    id="TASK-INIT-002",
                    volcano_id=settings.default_volcano_id,
                    title="Pengecekan jalur evakuasi sektor tenggara & rambu arah",
                    assignee="Tim Siaga Desa Tegalmulyo",
                    target_area="Jalur Tegalmulyo – Balerante",
                    priority="TINGGI",
                    status="PROSES",
                    notes="Sedang memeriksa penerangan jalan di pertigaan dusun.",
                    created_at=now,
                    updated_at=now,
                ),
                MitigationTaskRow(
                    id="TASK-INIT-003",
                    volcano_id=settings.default_volcano_id,
                    title="Sosialisasi penutup bak air & pakan ternak pasca-abu",
                    assignee="Relawan Tani & Ternak",
                    target_area="Dusun Pangukrejo & Kaliadem",
                    priority="SEDANG",
                    status="BELUM",
                    notes="Menunggu konfirmasi ketua kelompok tani.",
                    created_at=now,
                    updated_at=now,
                ),
            ]
            for t in seed_tasks:
                db.add(t)

        db.commit()


def get_db():
    db: Session = SessionLocal()
    try:
        yield db
    finally:
        db.close()
