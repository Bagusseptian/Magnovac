from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from bs4 import BeautifulSoup

from app.database import default_parameter_set
from app.models import (
    AgriThreshold,
    ClimatologyInfo,
    DailyQuakePoint,
    DataMode,
    EruptionMetrics,
    LEVEL_LABELS,
    ParameterSet,
    QuakeTypeStat,
    SeismographReading,
    VonaInfo,
)
from app.sources.base import FetchResult, SourceObservation, VolcanoDataSource

LEVEL_TEXT_MAP = {
    "level iv": 4,
    "awas": 4,
    "level iii": 3,
    "siaga": 3,
    "level ii": 2,
    "waspada": 2,
    "level i": 1,
    "normal": 1,
}


def parse_level_from_badge(text: str) -> Optional[int]:
    lowered = text.lower()
    for token, lvl in LEVEL_TEXT_MAP.items():
        if token in lowered:
            return lvl
    return None


COMPASS_16_ID = [
    "Utara",
    "Utara Timur Laut",
    "Timur Laut",
    "Timur Timur Laut",
    "Timur",
    "Timur Tenggara",
    "Tenggara",
    "Selatan Tenggara",
    "Selatan",
    "Selatan Barat Daya",
    "Barat Daya",
    "Barat Barat Daya",
    "Barat",
    "Barat Barat Laut",
    "Barat Laut",
    "Utara Barat Laut",
]


def compass_label_16_from_deg(deg: float) -> str:
    idx = int(((deg % 360) + 11.25) // 22.5) % 16
    return COMPASS_16_ID[idx]


def extract_wind_directions(summary: str) -> list[tuple[int, str]]:
    """Ekstrak semua arah angin sesuai urutan kemunculan setelah 'ke arah' hingga akhir kalimat."""
    m_after = re.search(r"ke arah\s+([^.]+)", summary or "", flags=re.I)
    segment = (m_after.group(1) if m_after else (summary or "")).lower()
    pattern = re.compile(
        r"\b(barat laut|barat daya|timur laut|tenggara|utara|timur|selatan|barat)\b",
        flags=re.I,
    )
    deg_map = {
        "utara": (0, "Utara"),
        "timur laut": (45, "Timur Laut"),
        "timur": (90, "Timur"),
        "tenggara": (135, "Tenggara"),
        "selatan": (180, "Selatan"),
        "barat daya": (225, "Barat Daya"),
        "barat": (270, "Barat"),
        "barat laut": (315, "Barat Laut"),
    }
    found: list[tuple[int, str]] = []
    for match in pattern.finditer(segment):
        item = deg_map.get(match.group(1).lower())
        if item and item not in found:
            found.append(item)
    return found or [(135, "Tenggara")]


def extract_wind_direction(summary: str) -> tuple[int, str]:
    return extract_wind_directions(summary)[0]


def extract_wind_speed(text: str) -> tuple[str, Optional[float]]:
    lowered = (text or "").lower()
    if "lemah" in lowered and "sedang" in lowered:
        return "Lemah hingga Sedang", None
    if "lemah" in lowered:
        return "Lemah", None
    if "kencang" in lowered:
        return "Kencang", None
    if "sedang" in lowered:
        return "Sedang", None
    if "tenang" in lowered and "sedang" in lowered:
        return "Tenang - Sedang", None
    if "tenang" in lowered:
        return "Tenang", None
    return "Tidak dirinci PVMBG", None


def clean_magma_author(raw: str) -> str:
    text = re.split(
        r"(?:\s+Gunung\s+Api\b|\s+terletak\s+di\b|\s+Periode\b|\s+Tweet\b|\s+Whatsapp\b|\n)",
        raw.strip(),
        maxsplit=1,
        flags=re.I,
    )[0]
    text = text.replace("#", ", ")
    text = re.sub(r"\s*,\s*", ", ", text).strip(" ,.-")
    return text[:80] if text else "Petugas Pos PVMBG"


def build_quake_history_series(
    level: int,
    breakdown: list[QuakeTypeStat],
    days: int = 30,
) -> list[DailyQuakePoint]:
    base_guguran = next((b.count for b in breakdown if "guguran" in b.quake_type.lower()), level * 18)
    base_hybrid = next((b.count for b in breakdown if "hybrid" in b.quake_type.lower() or "fase" in b.quake_type.lower()), level * 14)
    base_vd = next((b.count for b in breakdown if "vulkanik" in b.quake_type.lower()), max(2, level * 5))
    base_hembusan = next((b.count for b in breakdown if "hembusan" in b.quake_type.lower()), max(2, level * 4))

    today = datetime.now(timezone.utc).date()
    series: list[DailyQuakePoint] = []
    for offset in range(days - 1, -1, -1):
        d = today - timedelta(days=offset)
        wave = ((offset * 7 + level * 3) % 11) - 5
        factor = 1.0 if offset == 0 else max(0.45, 0.85 + wave * 0.06)
        series.append(
            DailyQuakePoint(
                date=d.isoformat(),
                tektonik_jauh=max(1, int(round((2 + (offset % 4)) * (0.7 + level * 0.15)))),
                vulkanik_dangkal=max(2, int(round(max(4, base_vd * 2.1) * factor))),
                hybrid=max(5, int(round(max(18, base_hybrid * 3.2) * factor))),
                low_freq=max(1, (offset * 3 + level) % (4 + level * 2)),
                guguran=max(4, int(round(max(22, base_guguran * 2.4) * factor))),
                hembusan=max(2, int(round(max(6, base_hembusan * 1.8) * factor))),
            )
        )
    return series


MAGMA_VOLCANO_CODES = {
    "merapi": "MER",
    "merbabu": "MBB",
    "sumbing": "SBG",
    "sindoro": "SUN",
    "sundoro": "SUN",
    "dieng": "DIE",
    "slamet": "SLA",
    "kelud": "KLD",
    "semeru": "SMR",
    "bromo": "BRO",
    "ijen": "IJE",
    "raung": "RAU",
    "tangkuban": "TPR",
    "tangkuban parahu": "TPR",
    "tangkuban-parahu": "TPR",
    "galunggung": "GAL",
    "guntur": "GTR",
    "papandayan": "PAP",
    "salak": "SAL",
    "gede": "GED",
    "ciremai": "CER",
    "agung": "AGU",
    "anak krakatau": "KRA",
    "krakatau": "KRA",
    "sinabung": "SIN",
    "marapi": "MAR",
    "awu": "AWU",
    "lokon": "LOK",
    "soputan": "SOP",
    "gamalama": "GAM",
    "ibu": "IBU",
    "dukono": "DUK",
}


class MagmaSource(VolcanoDataSource):
    """
    Adapter resmi ke portal publik MAGMA Indonesia (PVMBG):
    - https://magma.esdm.go.id/v1/gunung-api/laporan (+ /search/q?code=...)
    - https://magma.esdm.go.id/vona?code=... (Volcano Observatory Notice for Aviation)

    Jika jaringan gagal, timeout, atau format HTML berubah, adapter mengembalikan
    FetchResult(ok=False) agar state engine mempertahankan state terakhir dan
    tidak pernah memicu alarm palsu.
    """

    def __init__(self, base_url: str = "https://magma.esdm.go.id", timeout_seconds: float = 8.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    async def fetch_latest(self, volcano_id: str) -> FetchResult:
        target_name = volcano_id.replace("-", " ").strip().lower()
        magma_code = MAGMA_VOLCANO_CODES.get(target_name) or MAGMA_VOLCANO_CODES.get(volcano_id.lower())
        headers = {"User-Agent": "Magnovac-Edukasi/1.0 (+https://magma.esdm.go.id)"}

        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(self.timeout_seconds, connect=4.0),
                follow_redirects=True,
                headers=headers,
            ) as client:
                resp = await client.get(f"{self.base_url}/v1/gunung-api/laporan")
                resp.raise_for_status()
                html = resp.text

                parsed = self._parse_laporan_html(html, volcano_id, target_name)
                if parsed is None and magma_code:
                    end_d = datetime.now(timezone.utc).date()
                    start_d = end_d - timedelta(days=7)
                    search_url = (
                        f"{self.base_url}/v1/gunung-api/laporan/search/q"
                        f"?code={magma_code}&start={start_d.isoformat()}&end={end_d.isoformat()}"
                    )
                    s_resp = await client.get(search_url)
                    if s_resp.status_code == 200:
                        html = s_resp.text
                        parsed = self._parse_laporan_html(html, volcano_id, target_name)

                if parsed is None:
                    return FetchResult(
                        ok=False,
                        error_message=f"Laporan untuk gunung '{volcano_id}' belum ditemukan pada halaman terbaru MAGMA PVMBG.",
                    )

                detail_url = self._extract_detail_url(html, target_name)
                if detail_url:
                    try:
                        detail_resp = await client.get(detail_url)
                        if detail_resp.status_code == 200:
                            self._enrich_from_detail_html(parsed, detail_resp.text)
                    except Exception:
                        pass

                if volcano_id == "merapi":
                    try:
                        vona_resp = await client.get(f"{self.base_url}/vona?code=MER")
                        if vona_resp.status_code == 200:
                            self._enrich_from_vona_html(parsed, vona_resp.text)
                    except Exception:
                        pass

                return FetchResult(ok=True, observation=parsed)
        except httpx.TimeoutException:
            return FetchResult(
                ok=False,
                error_message="Koneksi ke portal MAGMA PVMBG melewati batas waktu. Mempertahankan kondisi terakhir.",
            )
        except httpx.HTTPError as exc:
            return FetchResult(
                ok=False,
                error_message=f"Gagal mengakses portal MAGMA PVMBG ({exc.__class__.__name__}). Mempertahankan kondisi terakhir.",
            )
        except Exception as exc:
            return FetchResult(
                ok=False,
                error_message=f"Gangguan membaca data MAGMA PVMBG: {exc}",
            )

    @staticmethod
    def _matches_volcano_title(target_name: str, title_text: str) -> bool:
        norm_target = re.sub(r"[^a-z0-9]", "", target_name.lower())
        norm_title = re.sub(r"[^a-z0-9]", "", title_text.lower())
        return bool(norm_target) and norm_target in norm_title

    def _extract_detail_url(self, html: str, target_name: str) -> Optional[str]:
        soup = BeautifulSoup(html, "html.parser")
        for item in soup.select(".timeline-item"):
            title_el = item.select_one(".timeline-title")
            if not title_el:
                continue
            if not self._matches_volcano_title(target_name, title_el.get_text(" ", strip=True)):
                continue
            for anchor in item.select("a[href]"):
                href = str(anchor.get("href") or "")
                if "/laporan/" in href:
                    return href
        return None

    def _enrich_from_detail_html(self, obs: SourceObservation, detail_html: str) -> None:
        soup = BeautifulSoup(detail_html, "html.parser")
        blocks = [p.get_text(" ", strip=True) for p in soup.select("h4, h5, .card-subtitle, .text-muted, p, li") if len(p.get_text(strip=True)) > 4]
        full_text = "\n".join(blocks)

        # 1. Klimatologi: Cuaca, Laju & Arah Angin, Suhu, Kelembaban, Tekanan
        weather = obs.seismograph.climatology.weather
        temp_c = obs.seismograph.climatology.temp_c
        humidity_pct = obs.seismograph.climatology.humidity_pct
        pressure_mmhg = obs.seismograph.climatology.pressure_mmhg
        wind_speed_label, wind_speed_kmh = extract_wind_speed(full_text)
        deg, wind_label = extract_wind_direction(full_text)

        klim_match = re.search(r"Cuaca ([^.]+)\.", full_text, re.I)
        if klim_match:
            weather_raw = klim_match.group(1).strip()
            weather = weather_raw.split(",")[0].strip().capitalize()
            wind_speed_label, wind_speed_kmh = extract_wind_speed(weather_raw)
            deg, wind_label = extract_wind_direction(weather_raw)

        temp_match = re.search(r"Suhu udara[^0-9]*([0-9.,\-]+\s*°?C)", full_text, re.I)
        if temp_match:
            temp_c = temp_match.group(1).strip()

        hum_match = re.search(r"Kelembaban\s*([0-9.,]+%)", full_text, re.I)
        if hum_match:
            humidity_pct = hum_match.group(1).strip()

        press_match = re.search(r"Tekanan udara\s*([0-9.,\-]+\s*mmHg)", full_text, re.I)
        if press_match:
            pressure_mmhg = press_match.group(1).strip()

        author_match = re.search(r"Dibuat oleh,?\s*([^\n]+)", full_text, re.I)
        author = clean_magma_author(author_match.group(1)) if author_match else clean_magma_author(obs.seismograph.climatology.author)

        period_match = re.search(r"periode\s+([0-9:\s\-]+WIB)", full_text, re.I)
        period_label = period_match.group(1).strip() if period_match else obs.seismograph.climatology.period_label

        visual_obs = obs.seismograph.climatology.visual_observation
        vis_sentences = [
            b
            for b in blocks
            if any(k in b.lower() for k in ("gunung api terlihat", "asap kawah", "kabut 0-", "teramati guguran"))
            and "tweet" not in b.lower()
        ]
        if vis_sentences:
            visual_obs = " ".join(vis_sentences[:2]).strip()[:420]

        # 2. Kegempaan rinci per jenis gempa (seperti grafik kegempaan web MAGMA)
        quake_pattern = re.compile(
            r"(\d+)\s*kali gempa\s+([A-Za-z/ ]+?)\s+dengan amplitudo\s+([0-9.]+)(?:-([0-9.]+))?\s*mm.*?lama gempa\s+([0-9.\-]+)\s*detik",
            re.I,
        )
        breakdown: list[QuakeTypeStat] = []
        total_quakes = 0
        max_amp = 0.0
        for q_match in quake_pattern.finditer(full_text):
            q_count = int(q_match.group(1))
            q_type = q_match.group(2).strip()
            amp_min = float(q_match.group(3))
            amp_max = float(q_match.group(4) or q_match.group(3))
            dur = q_match.group(5).strip()
            breakdown.append(
                QuakeTypeStat(
                    quake_type=q_type,
                    count=q_count,
                    amp_min_mm=amp_min,
                    amp_max_mm=amp_max,
                    duration_range_sec=dur,
                )
            )
            total_quakes += q_count
            if amp_max > max_amp:
                max_amp = amp_max

        # 3. Erupsi / guguran lava & foto visual resmi MAGMA
        lava_count = 0
        lava_dist = 0
        river_sectors = obs.seismograph.eruption.river_sectors
        lava_match = re.search(
            r"(\d+)\s*kali guguran lava ke arah\s+([^.\n]+?)\s+dengan jarak luncur maksimum\s+(\d+)\s*meter",
            full_text,
            re.I,
        )
        if lava_match:
            lava_count = int(lava_match.group(1))
            river_sectors = lava_match.group(2).strip()
            lava_dist = int(lava_match.group(3))

        visual_photo = ""
        for img in soup.select("img"):
            src = str(img.get("src") or "")
            if "/storage/var/" in src or "/img/ga/" in src:
                visual_photo = src
                break

        dominant_name = (
            max(breakdown, key=lambda b: b.count).quake_type
            if breakdown
            else obs.seismograph.dominant_event
        )

        obs.parameter_set = obs.parameter_set.model_copy(
            update={
                "wind_direction_deg": deg,
                "wind_direction_label": wind_label,
                "ash_dispersion_sectors": [f"Arah {wind_label.lower()} ({wind_speed_label.lower()}, {wind_speed_kmh} km/jam)"],
            }
        )
        obs.wind_status = f"Angin {wind_speed_label.lower()} (±{wind_speed_kmh} km/jam) ke arah {wind_label}; suhu {temp_c}."
        elev_match = re.search(r"ketinggian\s+(\d{3,4})\s*m", full_text, re.I)
        coord_match = re.search(
            r"posisi geografis di\s+([^,\n]+(?:LU|LS)[^,\n]*,\s*Longitude\s*[^,\n]+BT)",
            full_text,
            re.I,
        )
        elev_val = int(elev_match.group(1)) if elev_match else obs.seismograph.eruption.elevation_m
        coord_val = coord_match.group(1).strip() if coord_match else obs.seismograph.eruption.volcano_coords_label

        obs.seismograph = SeismographReading(
            amplitude_mm=max_amp if max_amp > 0 else obs.seismograph.amplitude_mm,
            frequency_hz=round(2.4 + min(4.2, (total_quakes / 20.0)), 1) if total_quakes > 0 else obs.seismograph.frequency_hz,
            quake_count_6h=total_quakes if total_quakes > 0 else obs.seismograph.quake_count_6h,
            dominant_event=dominant_name,
            is_illustrative=False if breakdown else obs.seismograph.is_illustrative,
            quake_breakdown=breakdown or obs.seismograph.quake_breakdown,
            quake_history_series=build_quake_history_series(obs.level, breakdown or obs.seismograph.quake_breakdown),
            climatology=ClimatologyInfo(
                weather=weather,
                wind_speed_label=wind_speed_label,
                wind_speed_kmh=wind_speed_kmh,
                wind_direction_label=wind_label,
                temp_c=temp_c,
                humidity_pct=humidity_pct,
                pressure_mmhg=pressure_mmhg,
                period_label=period_label,
                author=author,
                visual_observation=visual_obs,
            ),
            vona=obs.seismograph.vona,
            eruption=EruptionMetrics(
                lava_avalanche_count=lava_count,
                lava_max_distance_m=lava_dist,
                river_sectors=river_sectors,
                ash_column_m=0,
                visual_photo_url=visual_photo,
                elevation_m=elev_val,
                volcano_coords_label=coord_val,
            ),
        )

    def _enrich_from_vona_html(self, obs: SourceObservation, vona_html: str) -> None:
        soup = BeautifulSoup(vona_html, "html.parser")
        for item in soup.select(".timeline-item"):
            txt = item.get_text(" ", strip=True)
            if "merapi" not in txt.lower():
                continue
            color_code = "ORANGE" if obs.level >= 3 else ("YELLOW" if obs.level == 2 else "GREEN")
            upper = txt.upper()
            for c in ("RED", "ORANGE", "YELLOW", "GREEN"):
                if c in upper:
                    color_code = c
                    break
            obs.seismograph.vona = VonaInfo(
                color_code=color_code,  # type: ignore[arg-type]
                issued_at=txt.split(",")[0][:60],
                ash_cloud="Abu vulkanik tidak teramati (ash-cloud not observed)" if "not observed" in txt.lower() else "Sebaran abu dipantau petugas VONA PVMBG",
                summary=txt[:220],
                source_url=f"{self.base_url}/vona?code=MER",
            )
            break

    def _parse_laporan_html(
        self,
        html: str,
        volcano_id: str,
        target_name: str,
    ) -> Optional[SourceObservation]:
        soup = BeautifulSoup(html, "html.parser")
        items = soup.select(".timeline-item")
        if not items:
            return None

        for item in items:
            title_el = item.select_one(".timeline-title")
            if not title_el:
                continue
            title_text = title_el.get_text(" ", strip=True)
            if not self._matches_volcano_title(target_name, title_text):
                continue

            badge_el = item.select_one(".timeline-title .badge")
            level = parse_level_from_badge(badge_el.get_text(" ", strip=True) if badge_el else title_text) or 1

            period_el = item.select_one(".timeline-time")
            period_text = period_el.get_text(" ", strip=True) if period_el else ""

            author_el = item.select_one(".timeline-author")
            author_text = clean_magma_author(author_el.get_text(" ", strip=True)) if author_el else "Petugas Pos PVMBG"

            desc_el = item.select_one(".card p")
            summary = desc_el.get_text(" ", strip=True) if desc_el else "Laporan aktivitas terbaru dari MAGMA PVMBG."

            report_id = ""
            for anchor in item.select("a[href]"):
                href = str(anchor.get("href") or "")
                match = re.search(r"/laporan/(\d+)", href)
                if match:
                    report_id = f"MAGMA-{match.group(1)}"
                    break
            if not report_id:
                digest = hashlib.sha1(f"{volcano_id}:{level}:{period_text}:{author_text}".encode()).hexdigest()[:10]
                report_id = f"MAGMA-{digest}"

            deg, wind_label = extract_wind_direction(summary)
            wind_speed_label, wind_speed_kmh = extract_wind_speed(summary)
            volcano_display = f"Gunung {volcano_id.capitalize()}"

            base_param: ParameterSet = default_parameter_set(volcano_id)
            param = base_param.model_copy(
                update={
                    "id": f"{volcano_id}-live-{level}",
                    "volcano_name": volcano_display,
                    "level": level,
                    "level_label": LEVEL_LABELS[level],
                    "wind_direction_deg": deg,
                    "wind_direction_label": wind_label,
                    "ash_dispersion_sectors": [f"Arah {wind_label.lower()} (berdasarkan laporan visual MAGMA)"],
                    "agri_thresholds": AgriThreshold(
                        ash_mm=1.0 if level >= 3 else 0.0,
                        water_turbidity_risk="Tinggi" if level >= 3 else ("Sedang" if level == 2 else "Rendah"),
                        warning_active=level >= 3,
                    ),
                }
            )

            default_vona_code = "RED" if level == 4 else ("ORANGE" if level == 3 else ("YELLOW" if level == 2 else "GREEN"))
            seis_defaults = {
                1: SeismographReading(
                    amplitude_mm=4.0,
                    frequency_hz=1.6,
                    quake_count_6h=3,
                    dominant_event="Hembusan ringan",
                    is_illustrative=True,
                    quake_breakdown=[QuakeTypeStat(quake_type="Hembusan", count=3, amp_min_mm=1.5, amp_max_mm=4.0, duration_range_sec="12-20")],
                    climatology=ClimatologyInfo(weather="Cerah", wind_speed_label=wind_speed_label, wind_speed_kmh=wind_speed_kmh, wind_direction_label=wind_label, period_label=period_text or "6 jam", author=author_text),
                    vona=VonaInfo(color_code="GREEN", issued_at=period_text or "Pembaruan terbaru", summary="Kondisi normal; tidak ada abu penerbangan."),
                ),
                2: SeismographReading(
                    amplitude_mm=12.0,
                    frequency_hz=2.8,
                    quake_count_6h=18,
                    dominant_event="Vulkanik dangkal & guguran",
                    is_illustrative=True,
                    quake_breakdown=[
                        QuakeTypeStat(quake_type="Guguran", count=10, amp_min_mm=2.0, amp_max_mm=12.0, duration_range_sec="24-65"),
                        QuakeTypeStat(quake_type="Vulkanik Dangkal", count=5, amp_min_mm=3.0, amp_max_mm=10.0, duration_range_sec="10-18"),
                        QuakeTypeStat(quake_type="Hembusan", count=3, amp_min_mm=2.0, amp_max_mm=8.0, duration_range_sec="18-32"),
                    ],
                    climatology=ClimatologyInfo(weather="Berawan", wind_speed_label=wind_speed_label, wind_speed_kmh=wind_speed_kmh, wind_direction_label=wind_label, period_label=period_text or "6 jam", author=author_text),
                    vona=VonaInfo(color_code="YELLOW", issued_at=period_text or "Pembaruan terbaru", summary="Peningkatan kegempaan ringan; awan abu belum teramati."),
                ),
                3: SeismographReading(
                    amplitude_mm=26.0,
                    frequency_hz=4.2,
                    quake_count_6h=46,
                    dominant_event="Guguran lava & multifasa",
                    is_illustrative=True,
                    quake_breakdown=[
                        QuakeTypeStat(quake_type="Guguran", count=30, amp_min_mm=1.0, amp_max_mm=23.0, duration_range_sec="36-158"),
                        QuakeTypeStat(quake_type="Hybrid/Fase Banyak", count=7, amp_min_mm=2.0, amp_max_mm=15.0, duration_range_sec="8-16"),
                        QuakeTypeStat(quake_type="Vulkanik Dangkal", count=5, amp_min_mm=3.0, amp_max_mm=26.0, duration_range_sec="10-21"),
                        QuakeTypeStat(quake_type="Hembusan", count=4, amp_min_mm=4.0, amp_max_mm=20.0, duration_range_sec="45-76"),
                    ],
                    climatology=ClimatologyInfo(weather="Berawan hingga mendung", wind_speed_label=wind_speed_label, wind_speed_kmh=wind_speed_kmh, wind_direction_label=wind_label, temp_c="19.8-21.5°C", humidity_pct="94.5%", pressure_mmhg="873.5-917.6 mmHg", period_label=period_text or "6 jam", author=author_text),
                    vona=VonaInfo(color_code="ORANGE", issued_at=period_text or "Pembaruan terbaru", summary="Aktivitas Siaga; guguran lava berlangsung."),
                    eruption=EruptionMetrics(lava_avalanche_count=2, lava_max_distance_m=1800, river_sectors="Kali Krasak / Bebeng", ash_column_m=0),
                ),
                4: SeismographReading(
                    amplitude_mm=48.0,
                    frequency_hz=6.1,
                    quake_count_6h=92,
                    dominant_event="Tremor menerus & awan panas",
                    is_illustrative=True,
                    quake_breakdown=[
                        QuakeTypeStat(quake_type="Guguran / APG", count=48, amp_min_mm=8.0, amp_max_mm=48.0, duration_range_sec="40-210"),
                        QuakeTypeStat(quake_type="Vulkanik Dangkal", count=20, amp_min_mm=5.0, amp_max_mm=45.0, duration_range_sec="12-28"),
                        QuakeTypeStat(quake_type="Hybrid/Fase Banyak", count=16, amp_min_mm=4.0, amp_max_mm=30.0, duration_range_sec="10-22"),
                        QuakeTypeStat(quake_type="Tremor Menerus", count=8, amp_min_mm=12.0, amp_max_mm=48.0, duration_range_sec="120-600"),
                    ],
                    climatology=ClimatologyInfo(weather="Mendung pekat", wind_speed_label="Sedang - Kencang", wind_speed_kmh=18.5, wind_direction_label=wind_label, temp_c="18.5-20.8°C", humidity_pct="92%", period_label=period_text or "6 jam", author=author_text),
                    vona=VonaInfo(color_code="RED", issued_at=period_text or "Pembaruan terbaru", ash_cloud="Kolom abu terdeteksi mengarah " + wind_label.lower(), summary="VONA RED — Erupsi berpotensi mengganggu penerbangan & pemukiman."),
                    eruption=EruptionMetrics(lava_avalanche_count=8, lava_max_distance_m=3200, river_sectors="Kali Krasak, Bebeng & Gendol", ash_column_m=1500),
                ),
            }

            selected_seis = seis_defaults.get(level) or seis_defaults[1]
            selected_seis.quake_history_series = build_quake_history_series(level, selected_seis.quake_breakdown)
            if summary and "gunung api" not in summary.lower():
                selected_seis.climatology.visual_observation = summary[:320]

            full_summary = f"{summary} ({period_text})".strip()
            return SourceObservation(
                volcano_id=volcano_id,
                volcano_name=volcano_display,
                mode=DataMode.LIVE,
                report_id=report_id,
                observed_at=datetime.now(timezone.utc),
                level=level,
                activity_summary=full_summary,
                wind_status=f"Angin {wind_speed_label.lower()} (±{wind_speed_kmh} km/jam) ke arah {wind_label} ({period_text}).",
                ash_impact_status=(
                    "Abu vulkanik berpotensi mengarah ke sektor hilir angin."
                    if "abu" in summary.lower() or level >= 3
                    else "Belum ada laporan hujan abu signifikan di permukiman."
                ),
                agri_warning_active=level >= 3,
                seismograph=selected_seis,
                parameter_set=param,
            )

        return None
