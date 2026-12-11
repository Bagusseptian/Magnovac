from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

from app.models import (
    ClimatologyInfo,
    DataMode,
    EruptionMetrics,
    ParameterSet,
    QuakeTypeStat,
    ReplayStatusSchema,
    SeismographReading,
    VonaInfo,
)
from app.sources.base import FetchResult, SourceObservation, VolcanoDataSource
from app.sources.magma import build_quake_history_series


class ReplaySource(VolcanoDataSource):
    """
    Sumber data simulasi yang membaca berkas skenario JSON
    (normal.json, eskalasi_bertahap.json, darurat.json) dengan kontrol putar/jeda/kecepatan.
    """

    def __init__(self, scenarios_dir: Path) -> None:
        self.scenarios_dir = scenarios_dir
        self.scenario_id: str = "eskalasi_bertahap"
        self.scenario_title: str = "Eskalasi bertahap (Level I ke Level IV)"
        self.steps: list[dict[str, Any]] = []
        self.step_index: int = 0
        self.playing: bool = False
        self.speed: Literal[1, 10, 60] = 10
        self.load_scenario(self.scenario_id)

    def list_scenarios(self) -> list[dict[str, str]]:
        items: list[dict[str, str]] = []
        if not self.scenarios_dir.exists():
            return items
        for file in sorted(self.scenarios_dir.glob("*.json")):
            try:
                data = json.loads(file.read_text(encoding="utf-8"))
                items.append(
                    {
                        "scenario_id": str(data.get("scenario_id") or file.stem),
                        "title": str(data.get("title") or file.stem),
                        "description": str(data.get("description") or ""),
                    }
                )
            except Exception:
                continue
        return items

    def load_scenario(self, scenario_id: str) -> None:
        path = self.scenarios_dir / f"{scenario_id}.json"
        if not path.exists():
            raise FileNotFoundError(f"Berkas skenario '{scenario_id}.json' tidak ditemukan.")
        data = json.loads(path.read_text(encoding="utf-8"))
        self.scenario_id = str(data.get("scenario_id") or scenario_id)
        self.scenario_title = str(data.get("title") or scenario_id)
        self.steps = list(data.get("steps") or [])
        self.step_index = 0
        self.playing = False

    def reset(self) -> None:
        self.step_index = 0
        self.playing = False

    def advance_step(self) -> bool:
        """Maju satu langkah jika belum di akhir skenario. Mengembalikan True jika berpindah."""
        if not self.steps:
            return False
        if self.step_index + 1 < len(self.steps):
            self.step_index += 1
            return True
        self.playing = False
        return False

    def get_status(self) -> ReplayStatusSchema:
        label = ""
        if self.steps and 0 <= self.step_index < len(self.steps):
            label = str(self.steps[self.step_index].get("label", ""))
        return ReplayStatusSchema(
            scenario_id=self.scenario_id,
            scenario_title=self.scenario_title,
            playing=self.playing,
            speed=self.speed,
            current_step=self.step_index + 1 if self.steps else 0,
            total_steps=len(self.steps),
            current_step_label=label,
        )

    async def fetch_latest(self, volcano_id: str) -> FetchResult:
        if not self.steps:
            return FetchResult(ok=False, error_message="Skenario simulasi kosong.")

        raw = self.steps[self.step_index]
        param = ParameterSet.model_validate(raw["parameter_set"])
        cs = raw["current_state"]

        observed_raw = cs.get("observed_at")
        try:
            observed_at = datetime.fromisoformat(observed_raw) if observed_raw else datetime.now(timezone.utc)
        except ValueError:
            observed_at = datetime.now(timezone.utc)

        raw_seis = cs.get("seismograph")
        seis = SeismographReading.model_validate(raw_seis) if isinstance(raw_seis, dict) else SeismographReading()
        lvl = int(cs["level"])
        if not seis.quake_breakdown:
            if lvl == 1:
                seis.quake_breakdown = [
                    QuakeTypeStat(quake_type="Hembusan", count=seis.quake_count_6h, amp_min_mm=1.2, amp_max_mm=seis.amplitude_mm, duration_range_sec="12-24"),
                    QuakeTypeStat(quake_type="Tektonik Jauh", count=2, amp_min_mm=2.0, amp_max_mm=4.5, duration_range_sec="30-55"),
                ]
            elif lvl == 2:
                seis.quake_breakdown = [
                    QuakeTypeStat(quake_type="Guguran", count=max(6, seis.quake_count_6h // 2), amp_min_mm=2.0, amp_max_mm=seis.amplitude_mm, duration_range_sec="24-72"),
                    QuakeTypeStat(quake_type="Vulkanik Dangkal", count=max(3, seis.quake_count_6h // 4), amp_min_mm=3.0, amp_max_mm=12.0, duration_range_sec="10-20"),
                    QuakeTypeStat(quake_type="Hembusan", count=4, amp_min_mm=2.0, amp_max_mm=9.0, duration_range_sec="18-40"),
                ]
            elif lvl == 3:
                seis.quake_breakdown = [
                    QuakeTypeStat(quake_type="Guguran", count=30, amp_min_mm=1.0, amp_max_mm=23.0, duration_range_sec="36-158"),
                    QuakeTypeStat(quake_type="Hybrid/Fase Banyak", count=7, amp_min_mm=2.0, amp_max_mm=15.0, duration_range_sec="8-16"),
                    QuakeTypeStat(quake_type="Vulkanik Dangkal", count=5, amp_min_mm=3.0, amp_max_mm=seis.amplitude_mm, duration_range_sec="10-21"),
                    QuakeTypeStat(quake_type="Hembusan", count=4, amp_min_mm=4.0, amp_max_mm=20.0, duration_range_sec="45-76"),
                ]
            else:
                seis.quake_breakdown = [
                    QuakeTypeStat(quake_type="Guguran / APG", count=48, amp_min_mm=8.0, amp_max_mm=seis.amplitude_mm, duration_range_sec="40-210"),
                    QuakeTypeStat(quake_type="Vulkanik Dangkal", count=20, amp_min_mm=5.0, amp_max_mm=45.0, duration_range_sec="12-28"),
                    QuakeTypeStat(quake_type="Hybrid/Fase Banyak", count=16, amp_min_mm=4.0, amp_max_mm=30.0, duration_range_sec="10-22"),
                    QuakeTypeStat(quake_type="Tremor Menerus", count=8, amp_min_mm=12.0, amp_max_mm=seis.amplitude_mm, duration_range_sec="120-600"),
                ]
        visual_by_level = {
            1: "Gunung api terlihat jelas hingga berkabut 0-I. Asap kawah utama berwarna putih tipis setinggi ±50 meter di atas puncak.",
            2: "Gunung api terlihat jelas. Teramati asap kawah putih sedang tinggi 50–150 m serta 1 kali guguran lava ke barat daya.",
            3: "Gunung api terlihat jelas hingga tertutup kabut 0-II. Teramati asap kawah putih kelabu 150–250 m dan 2 kali guguran lava menuju Kali Krasak/Bebeng sejauh 1.800 m.",
            4: "Tampak kolom abu kelabu tebal mencapai ±1.500 m di atas puncak ke arah angin serta 8 kali guguran/awan panas guguran sejauh 3.200 m.",
        }
        seis.quake_history_series = build_quake_history_series(lvl, seis.quake_breakdown)
        seis.climatology = ClimatologyInfo(
            weather="Mendung pekat" if lvl >= 4 else ("Berawan hingga mendung" if lvl >= 3 else "Cerah berawan"),
            wind_speed_label="Kencang" if lvl >= 4 else ("Sedang" if lvl == 2 else "Tenang - Sedang"),
            wind_speed_kmh=19.5 if lvl >= 4 else (12.0 if lvl == 2 else 6.5),
            wind_direction_label=param.wind_direction_label,
            temp_c="19.8-21.5°C" if lvl >= 3 else "21.0-24.2°C",
            humidity_pct="94.5%" if lvl >= 3 else "82.0%",
            pressure_mmhg="873.5-917.6 mmHg",
            period_label="Periode pengamatan 6 jam (simulasi)",
            author="Petugas latihan (skenario simulasi)",
            visual_observation=visual_by_level.get(lvl, visual_by_level[1]),
        )
        vona_map = {"1": "GREEN", "2": "YELLOW", "3": "ORANGE", "4": "RED"}
        v_code = vona_map.get(str(lvl), "GREEN")
        seis.vona = VonaInfo(
            color_code=v_code,  # type: ignore[arg-type]
            issued_at="Simulasi Skenario",
            ash_cloud=f"Kolom abu teramati mengarah {param.wind_direction_label.lower()}" if lvl >= 4 else "Awan abu signifikan belum teramati di puncak",
            summary=f"VONA {v_code} — Status simulasi Level {lvl} ({param.level_label}) menuju sektor {param.wind_direction_label}.",
            source_url="https://magma.esdm.go.id/vona?code=MER",
        )
        seis.eruption = EruptionMetrics(
            lava_avalanche_count=8 if lvl == 4 else (2 if lvl == 3 else (1 if lvl == 2 else 0)),
            lava_max_distance_m=3200 if lvl == 4 else (1800 if lvl == 3 else (900 if lvl == 2 else 0)),
            river_sectors="Kali Krasak, Bebeng & Gendol" if lvl >= 4 else "Kali Krasak / Boyong",
            ash_column_m=1500 if lvl == 4 else (250 if lvl == 3 else 0),
            visual_photo_url="",
            elevation_m=2968,
            volcano_coords_label="Latitude -7.542°LU, Longitude 110.442°BT",
        )

        obs = SourceObservation(
            volcano_id=param.volcano_id,
            volcano_name=param.volcano_name,
            mode=DataMode.SIMULATION,
            report_id=str(cs["report_id"]),
            observed_at=observed_at,
            level=int(cs["level"]),
            activity_summary=str(cs["activity_summary"]),
            wind_status=str(cs["wind_status"]),
            ash_impact_status=str(cs["ash_impact_status"]),
            agri_warning_active=bool(cs.get("agri_warning_active", False)),
            seismograph=seis,
            parameter_set=param,
        )
        return FetchResult(ok=True, observation=obs)
