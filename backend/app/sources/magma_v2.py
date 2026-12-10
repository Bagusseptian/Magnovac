from __future__ import annotations

import asyncio
import json
import logging
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import SessionLocal
from app.models import (
    CapAlertItemSchema,
    EarthquakeItemSchema,
    MagmaCacheRow,
    MagmaTokenRow,
    utc_now,
)

logger = logging.getLogger("magnovac.magma_v2")


def _parse_iso_or_local(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    text = raw.strip()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone(timedelta(hours=7)))
        return dt
    except Exception:
        return None


def _strip_html(raw: str) -> str:
    clean = re.sub(r"<[^>]+>", " ", raw or "")
    clean = clean.replace("&ndash;", "–").replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", clean).strip()


def _extract_coords_from_text(text: str) -> tuple[Optional[float], Optional[float], Optional[float], Optional[float]]:
    """Ekstrak koordinat (lat, lon), magnitudo M, dan kedalaman km bila tercantum pada teks kajian gempa PVMBG."""
    clean = _strip_html(text)
    lat_val: Optional[float] = None
    lon_val: Optional[float] = None
    mag_val: Optional[float] = None
    depth_val: Optional[float] = None

    # Pola umum BMKG/PVMBG: "7,08 LS – 130,07 BT" atau "-7.08, 130.07"
    m_coord = re.search(
        r"(\d+(?:[.,]\d+)?)\s*°?\s*(LS|LU)\s*[-–—,;/\s]+\s*(\d+(?:[.,]\d+)?)\s*°?\s*(BT|BB)",
        clean,
        flags=re.IGNORECASE,
    )
    if m_coord:
        lat_num = float(m_coord.group(1).replace(",", "."))
        lat_hemi = m_coord.group(2).upper()
        lon_num = float(m_coord.group(3).replace(",", "."))
        lon_hemi = m_coord.group(4).upper()
        lat_val = -lat_num if lat_hemi == "LS" else lat_num
        lon_val = -lon_num if lon_hemi == "BB" else lon_num

    m_mag = re.search(r"magnitudo\s*M?\s*(\d+(?:[.,]\d+)?)|\bM\s*(\d+(?:[.,]\d+)?)\b", clean, flags=re.IGNORECASE)
    if m_mag:
        mag_str = (m_mag.group(1) or m_mag.group(2) or "").replace(",", ".")
        try:
            mag_val = float(mag_str)
        except ValueError:
            mag_val = None

    m_depth = re.search(r"kedalaman(?:\s+hiposenter)?\s*(\d+(?:[.,]\d+)?)\s*km", clean, flags=re.IGNORECASE)
    if m_depth:
        try:
            depth_val = float(m_depth.group(1).replace(",", "."))
        except ValueError:
            depth_val = None

    return lat_val, lon_val, mag_val, depth_val


class MagmaOpenApiV2Client:
    """Klien server-only untuk MAGMA Open API v2 PVMBG dengan token caching <= 1x/jam & cache SQLite."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._last_upstream_call_mono: float = 0.0

    def has_credentials(self) -> bool:
        s = get_settings()
        return bool(s.magma_app_id.strip() and s.magma_secret_key.strip())

    def _get_cached_token(self, db: Session) -> Optional[MagmaTokenRow]:
        return db.query(MagmaTokenRow).filter(MagmaTokenRow.id == 1).first()

    async def _ensure_bearer_token(self, force_refresh: bool = False) -> Optional[str]:
        s = get_settings()
        if not self.has_credentials():
            return None

        async with self._lock:
            now = utc_now()
            with SessionLocal() as db:
                row = self._get_cached_token(db)
                if row and not force_refresh:
                    exp = row.expires_at
                    if exp.tzinfo is None:
                        exp = exp.replace(tzinfo=timezone.utc)
                    if exp > now + timedelta(minutes=5):
                        return row.token

                if row:
                    last_login = row.last_login_at
                    if last_login.tzinfo is None:
                        last_login = last_login.replace(tzinfo=timezone.utc)
                    seconds_since_login = (now - last_login).total_seconds()
                    # Aturan keras panitia: login berhasil maksimal 1x/jam per kredensial
                    if not force_refresh and seconds_since_login < 3600:
                        return row.token
                    if force_refresh and seconds_since_login < 30:
                        return row.token

                login_url = f"{s.magma_api_base_url.rstrip('/')}/api/login/stakeholder"
                try:
                    async with httpx.AsyncClient(
                        timeout=httpx.Timeout(s.magma_timeout_seconds, connect=4.0),
                        follow_redirects=True,
                        headers={"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"},
                    ) as client:
                        resp = await client.post(
                            login_url,
                            params={"app_id": s.magma_app_id, "secret_key": s.magma_secret_key},
                        )
                        resp.raise_for_status()
                        body = resp.json()
                except Exception as exc:
                    logger.warning("MAGMA v2 login gagal (%s); memakai token cache bila masih ada.", type(exc).__name__)
                    return row.token if row else None

                token = str(body.get("token") or "").strip()
                if not token:
                    return row.token if row else None

                exp_dt = _parse_iso_or_local(body.get("expired_at")) or (now + timedelta(hours=24))
                if row is None:
                    row = MagmaTokenRow(
                        id=1,
                        token=token,
                        token_type=str(body.get("type") or "Bearer"),
                        issued_at=now,
                        expires_at=exp_dt,
                        last_login_at=now,
                    )
                    db.add(row)
                else:
                    row.token = token
                    row.token_type = str(body.get("type") or "Bearer")
                    row.issued_at = now
                    row.expires_at = exp_dt
                    row.last_login_at = now
                db.commit()
                return token

    async def _respect_rate_limit(self) -> None:
        """Jaga jeda minimum antar request upstream >= 3.2 detik agar tidak melanggar ketentuan polling."""
        loop = asyncio.get_running_loop()
        now_m = loop.time()
        elapsed = now_m - self._last_upstream_call_mono
        if elapsed < 3.2:
            await asyncio.sleep(3.2 - elapsed)
        self._last_upstream_call_mono = loop.time()

    async def fetch_cached_json(
        self,
        cache_key: str,
        path: str,
        ttl_seconds: int = 120,
        params: Optional[dict[str, Any]] = None,
        require_auth: bool = True,
    ) -> dict[str, Any]:
        s = get_settings()
        now = utc_now()
        cached_payload: Any = None
        cached_fetched_at: Optional[datetime] = None

        with SessionLocal() as db:
            crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
            if crow:
                try:
                    cached_payload = json.loads(crow.payload_json)
                    cached_fetched_at = crow.fetched_at
                    if cached_fetched_at.tzinfo is None:
                        cached_fetched_at = cached_fetched_at.replace(tzinfo=timezone.utc)
                    age_sec = (now - cached_fetched_at).total_seconds()
                    if age_sec < ttl_seconds:
                        return {
                            "ok": True,
                            "data": cached_payload,
                            "cached": True,
                            "is_stale": False,
                            "stale_minutes": 0,
                            "fetched_at": cached_fetched_at.isoformat(),
                            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
                        }
                except Exception:
                    cached_payload = None

        token: Optional[str] = None
        if require_auth:
            token = await self._ensure_bearer_token(force_refresh=False)
            if not token:
                if cached_payload is not None and cached_fetched_at is not None:
                    stale_min = max(1, int((now - cached_fetched_at).total_seconds() // 60))
                    return {
                        "ok": True,
                        "data": cached_payload,
                        "cached": True,
                        "is_stale": True,
                        "stale_minutes": stale_min,
                        "fetched_at": cached_fetched_at.isoformat(),
                        "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
                    }
                return {"ok": False, "error": "Kredensial MAGMA Open API v2 belum dikonfigurasi."}

        url = f"{s.magma_api_base_url.rstrip('/')}{path}"
        headers = {"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        try:
            await self._respect_rate_limit()
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(s.magma_timeout_seconds, connect=4.0),
                follow_redirects=True,
                headers=headers,
            ) as client:
                resp = await client.get(url, params=params)
                if resp.status_code in (401, 403) and require_auth:
                    new_token = await self._ensure_bearer_token(force_refresh=True)
                    if new_token:
                        headers["Authorization"] = f"Bearer {new_token}"
                        resp = await client.get(url, params=params)
                resp.raise_for_status()
                raw_text = resp.text
                data = resp.json() if "json" in (resp.headers.get("content-type") or "").lower() else raw_text

            with SessionLocal() as db:
                crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
                serialized = json.dumps(data, ensure_ascii=False)
                if crow is None:
                    db.add(MagmaCacheRow(cache_key=cache_key, payload_json=serialized, fetched_at=now))
                else:
                    crow.payload_json = serialized
                    crow.fetched_at = now
                db.commit()

            return {
                "ok": True,
                "data": data,
                "cached": False,
                "is_stale": False,
                "stale_minutes": 0,
                "fetched_at": now.isoformat(),
                "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            }
        except Exception as exc:
            logger.warning("MAGMA v2 fetch gagal (%s): %s", path, type(exc).__name__)
            if cached_payload is not None and cached_fetched_at is not None:
                stale_min = max(1, int((now - cached_fetched_at).total_seconds() // 60))
                return {
                    "ok": True,
                    "data": cached_payload,
                    "cached": True,
                    "is_stale": True,
                    "stale_minutes": stale_min,
                    "fetched_at": cached_fetched_at.isoformat(),
                    "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
                    "warning": "Gagal memperbarui data; menampilkan data cache terakhir beserta waktu pembaruan.",
                }
            return {
                "ok": False,
                "error": "Portal MAGMA Open API v2 belum dapat dijangkau saat ini.",
            }

    async def get_volcano_list(self) -> dict[str, Any]:
        return await self.fetch_cached_json("v2:volcano:list", "/api/v2/volcano/list", ttl_seconds=600, require_auth=True)

    async def get_volcano_statuses(self) -> dict[str, Any]:
        return await self.fetch_cached_json(
            "v2:volcano:list:status-date", "/api/v2/volcano/list/status-date", ttl_seconds=120, require_auth=True
        )

    async def get_volcano_var(self, code: str) -> dict[str, Any]:
        clean = re.sub(r"[^A-Za-z0-9]", "", code.upper())[:8]
        return await self.fetch_cached_json(
            f"v2:volcano:var:{clean}", f"/api/v2/volcano/var/{clean}", ttl_seconds=120, require_auth=True
        )

    async def get_latest_ven(self) -> dict[str, Any]:
        return await self.fetch_cached_json("v2:volcano:ven:latest", "/api/v2/volcano/ven/latest", ttl_seconds=90, require_auth=True)

    async def get_latest_vona(self) -> dict[str, Any]:
        return await self.fetch_cached_json("v2:volcano:vona:latest", "/api/v2/volcano/vona/latest", ttl_seconds=90, require_auth=True)

    async def get_earthquakes(self, start_date: str = "", end_date: str = "", search: str = "") -> dict[str, Any]:
        if start_date or end_date or search:
            key = f"v2:eq:filter:{start_date}:{end_date}:{search[:40]}"
            res = await self.fetch_cached_json(
                key,
                "/api/v2/earthquake-tsunami/filter",
                ttl_seconds=120,
                params={"start_date": start_date, "end_date": end_date, "search": search, "page": 1},
                require_auth=True,
            )
        else:
            res = await self.fetch_cached_json(
                "v2:eq:list", "/api/v2/earthquake-tsunami", ttl_seconds=120, require_auth=True
            )

        if not res.get("ok"):
            return res

        raw = res.get("data")
        rows = raw.get("data") if isinstance(raw, dict) else raw
        if not isinstance(rows, list):
            rows = [rows] if isinstance(rows, dict) else []

        items: list[EarthquakeItemSchema] = []
        for idx, row in enumerate(rows[:20]):
            if not isinstance(row, dict):
                continue
            judul = str(row.get("judul") or row.get("title") or f"Kajian Gempa #{idx + 1}")
            desc_raw = str(row.get("deskripsi") or row.get("description") or row.get("ringkasan") or "")
            lat_parsed, lon_parsed, mag_parsed, depth_parsed = _extract_coords_from_text(f"{judul} {desc_raw}")
            lat_v = row.get("latitude") or row.get("lat") or lat_parsed
            lon_v = row.get("longitude") or row.get("lon") or row.get("lng") or lon_parsed
            mag_v = row.get("magnitudo") or row.get("magnitude") or mag_parsed
            depth_v = row.get("kedalaman") or row.get("depth") or depth_parsed
            items.append(
                EarthquakeItemSchema(
                    id=str(row.get("id") or f"eq-{idx}"),
                    title=judul,
                    occurred_at=str(
                        row.get("created_at")
                        or row.get("updated_at")
                        or row.get("tanggal")
                        or row.get("date")
                        or res.get("fetched_at")
                    ),
                    magnitude=float(mag_v) if isinstance(mag_v, (int, float)) else mag_parsed,
                    depth_km=float(depth_v) if isinstance(depth_v, (int, float)) else depth_parsed,
                    lat=float(lat_v) if isinstance(lat_v, (int, float)) else lat_parsed,
                    lon=float(lon_v) if isinstance(lon_v, (int, float)) else lon_parsed,
                    region=str(row.get("wilayah") or row.get("kab_kota") or row.get("provinsi") or ""),
                    summary=_strip_html(desc_raw)[:340] or judul,
                    source_url=row.get("url"),
                )
            )

        return {
            **res,
            "items": [it.model_dump() for it in items],
        }

    async def get_my_location_geohazard(self, lat: float, lng: float) -> dict[str, Any]:
        r_lat = round(lat, 3)
        r_lng = round(lng, 3)
        return await self.fetch_cached_json(
            f"pub:myloc:{r_lat}:{r_lng}",
            "/api/public/geohazard/my-location",
            ttl_seconds=300,
            params={"lat": r_lat, "lng": r_lng},
            require_auth=False,
        )

    async def get_cap_feed(self) -> dict[str, Any]:
        res = await self.fetch_cached_json(
            "pub:cap:feed", "/api/public/cap/feed", ttl_seconds=60, require_auth=False
        )
        if not res.get("ok"):
            return res

        raw_xml = str(res.get("data") or "")
        items: list[CapAlertItemSchema] = []
        try:
            root = ET.fromstring(raw_xml)
            ns = {"atom": "http://www.w3.org/2005/Atom"}
            for entry in root.findall("atom:entry", ns)[:20]:
                eid = (entry.findtext("atom:id", default="", namespaces=ns) or "").strip()
                title = (entry.findtext("atom:title", default="", namespaces=ns) or "").strip()
                updated = (entry.findtext("atom:updated", default="", namespaces=ns) or "").strip()
                summary = (entry.findtext("atom:summary", default="", namespaces=ns) or "").strip()
                link_el = entry.find("atom:link", ns)
                href = link_el.attrib.get("href", "") if link_el is not None else ""
                kind = "VEN" if ":ven:" in eid or "eruption" in title.lower() else ("VONA" if ":vona:" in eid or "vona" in title.lower() else "OTHER")
                items.append(
                    CapAlertItemSchema(
                        id=eid or title[:40],
                        title=title,
                        updated=updated,
                        summary=summary,
                        link=href,
                        alert_kind=kind,
                    )
                )
        except Exception as exc:
            logger.warning("Gagal parsing CAP XML feed: %s", exc)

        return {
            **res,
            "items": [it.model_dump() for it in items],
        }

    async def fetch_volcano_observation(self, volcano_id: str):
        """Bangun SourceObservation resmi dari endpoint JSON /api/v2/volcano/var/{code} tanpa mengubah status PVMBG."""
        from app.database import default_parameter_set
        from app.models import (
            AgriThreshold,
            ClimatologyInfo,
            DataMode,
            EruptionMetrics,
            LEVEL_LABELS,
            QuakeTypeStat,
            SeismographReading,
            VonaInfo,
        )
        from app.sources.base import FetchResult, SourceObservation
        from app.sources.magma import (
            MAGMA_VOLCANO_CODES,
            build_quake_history_series,
            clean_magma_author,
            extract_wind_direction,
            extract_wind_speed,
        )

        key = volcano_id.replace("-", " ").strip().lower()
        code = MAGMA_VOLCANO_CODES.get(key) or MAGMA_VOLCANO_CODES.get(volcano_id.lower()) or volcano_id[:3].upper()
        var_res = await self.get_volcano_var(code)
        if not var_res.get("ok"):
            return FetchResult(ok=False, error_message=str(var_res.get("error") or "Gagal mengambil VAR API v2"))

        raw = var_res.get("data") or {}
        arr = raw.get("data") if isinstance(raw, dict) else raw
        if not isinstance(arr, list) or not arr:
            return FetchResult(ok=False, error_message=f"Data VAR kosong untuk kode {code}.")

        item = arr[0]
        ga = item.get("gunung_api") or {}
        lap = item.get("laporan_terakhir") or {}
        vis = lap.get("visual") or {}
        klim = lap.get("klimatologi") or {}
        gempa = lap.get("gempa") or {}

        level = int(ga.get("status") or 1)
        level = max(1, min(4, level))
        level_label = LEVEL_LABELS.get(level, "Normal")
        name_raw = str(ga.get("nama") or volcano_id.title())
        volcano_name = name_raw if name_raw.lower().startswith("gunung ") else f"Gunung {name_raw}"

        klim_text = _strip_html(str(klim.get("deskripsi") or ""))
        vis_text = _strip_html(str(vis.get("deskripsi") or ""))
        vis_other = _strip_html(str(vis.get("lainnya") or ""))
        rek_text = _strip_html(str(lap.get("rekomendasi") or ""))

        wind_deg, wind_label = extract_wind_direction(klim_text or vis_text)
        wind_speed_lbl, wind_kmh = extract_wind_speed(klim_text)

        temp_m = re.search(r"suhu udara(?:\s+sekitar)?\s*([0-9.,-]+\s*°?\s*C)", klim_text, flags=re.I)
        hum_m = re.search(r"kelembaban\s*([0-9.,%-]+)", klim_text, flags=re.I)
        press_m = re.search(r"tekanan udara\s*([0-9.,-]+\s*mmHg)", klim_text, flags=re.I)
        lava_m = re.search(r"(\d+)\s*kali\s*guguran lava.*?jarak luncur(?:\s+maksimum)?\s*([\d.,]+)\s*meter", vis_other, flags=re.I)

        quake_lines = gempa.get("deskripsi") or []
        if isinstance(quake_lines, str):
            quake_lines = [quake_lines]

        breakdown: list[QuakeTypeStat] = []
        total_quakes = 0
        max_amp = 4.0
        dominant_event = "Gempa hembusan / tektonik"
        dominant_count = -1

        for line in quake_lines:
            clean_line = _strip_html(str(line))
            m_q = re.search(
                r"(\d+)\s*kali\s*gempa\s*([^\d]+?)(?:\s+dengan|\s+amplitudo|,|$)",
                clean_line,
                flags=re.I,
            )
            if not m_q:
                continue
            cnt = int(m_q.group(1))
            qtype = m_q.group(2).strip(" .,-")
            amp_m = re.search(r"amplitudo\s*([\d.]+)(?:-([\d.]+))?\s*mm", clean_line, flags=re.I)
            dur_m = re.search(r"lama gempa\s*([\d.]+(?:-[\d.]+)?)\s*detik", clean_line, flags=re.I)
            amin = float(amp_m.group(1)) if amp_m else 2.0
            amax = float(amp_m.group(2) or amp_m.group(1)) if amp_m else 8.0
            total_quakes += cnt
            max_amp = max(max_amp, amax)
            if cnt > dominant_count:
                dominant_count = cnt
                dominant_event = qtype
            breakdown.append(
                QuakeTypeStat(
                    quake_type=qtype,
                    count=cnt,
                    amp_min_mm=amin,
                    amp_max_mm=amax,
                    duration_range_sec=f"{dur_m.group(1)} detik" if dur_m else "",
                )
            )

        coords_obj = ga.get("koordinat") or {}
        lat_v = coords_obj.get("latitude")
        lon_v = coords_obj.get("longitude")
        coords_label = (
            f"Latitude {lat_v}°LU, Longitude {lon_v}°BT"
            if lat_v is not None and lon_v is not None
            else str(ga.get("deskripsi") or "")[:90]
        )

        # Gabungkan VONA terbaru bila cocok dengan kode gunung
        vona_color = {1: "GREEN", 2: "YELLOW", 3: "ORANGE", 4: "RED"}.get(level, "GREEN")
        vona_summary = f"{volcano_name}: Kode VONA {vona_color} (Sumber: MAGMA Indonesia, PVMBG)."
        vona_issued = str(lap.get("tanggal") or "")
        vona_res = await self.get_latest_vona()
        if vona_res.get("ok") and isinstance(vona_res.get("data"), dict):
            v_data = (vona_res["data"].get("data") or vona_res["data"]) if isinstance(vona_res["data"], dict) else {}
            if isinstance(v_data, dict) and str(v_data.get("code_id") or "").upper() == code:
                cu = str(v_data.get("cu_code") or vona_color).upper()
                if cu in ("GREEN", "YELLOW", "ORANGE", "RED"):
                    vona_color = cu
                vona_issued = str(v_data.get("issued") or vona_issued)
                vona_summary = f"{volcano_name} ({v_data.get('noticenumber', '')}): {v_data.get('volcanic_act_summ') or vona_summary}"

        base_param = default_parameter_set(volcano_id)
        updated_zones = []
        for z in base_param.hazard_zones:
            if z.level == level and rek_text:
                updated_zones.append(z.model_copy(update={"recommendation": rek_text}))
            else:
                updated_zones.append(z)

        param = base_param.model_copy(
            update={
                "id": f"{volcano_id}-magma-v2",
                "volcano_id": volcano_id,
                "volcano_name": volcano_name,
                "level": level,
                "level_label": level_label,
                "wind_direction_deg": wind_deg,
                "wind_direction_label": wind_label,
                "hazard_zones": updated_zones,
                "agri_thresholds": AgriThreshold(
                    ash_mm=round(0.3 * level, 1),
                    water_turbidity_risk="Tinggi" if level >= 3 else "Rendah",
                    warning_active=level >= 3,
                ),
            }
        )

        notice_num = str(lap.get("noticenumber") or utc_now().strftime("%Y%m%d%H%M"))
        period_date = str(lap.get("tanggal") or "")
        seismo = SeismographReading(
            amplitude_mm=round(max_amp, 1),
            frequency_hz=round(1.5 + level * 0.7, 1),
            quake_count_6h=max(1, total_quakes),
            dominant_event=dominant_event,
            is_illustrative=False,
            vona=VonaInfo(
                color_code=vona_color,  # type: ignore[arg-type]
                issued_at=vona_issued or period_date,
                ash_cloud=vis_other or "Tidak teramati kolom abu signifikan",
                summary=vona_summary,
                source_url=str(item.get("url") or "https://magma.esdm.go.id/v1/gunung-api/laporan"),
            ),
            eruption=EruptionMetrics(
                lava_avalanche_count=int(lava_m.group(1)) if lava_m else 0,
                lava_max_distance_m=int(float(lava_m.group(2).replace(".", "").replace(",", "."))) if lava_m else 0,
                river_sectors=rek_text[:180] if rek_text else "Sektor puncak dan hulu sungai berhulu puncak",
                ash_column_m=0,
                visual_photo_url=str(vis.get("foto") or ""),
                volcano_coords_label=coords_label,
                elevation_m=int(float(ga.get("elevation") or 2968)),
            ),
            climatology=ClimatologyInfo(
                weather=klim_text.split(",")[0][:60] if klim_text else "Berawan",
                wind_speed_label=wind_speed_lbl,
                wind_speed_kmh=wind_kmh,
                wind_direction_label=wind_label,
                temp_c=temp_m.group(1) if temp_m else "20-24°C",
                humidity_pct=hum_m.group(1) if hum_m else "85%",
                pressure_mmhg=press_m.group(1) if press_m else "875 mmHg",
                period_label=f"Laporan PVMBG {period_date} ({notice_num})" if period_date else "Laporan terbaru PVMBG",
                author=clean_magma_author(str(lap.get("dibuat_oleh") or "Petugas Pos PVMBG")),
                visual_observation=" ".join(p for p in (vis_text, vis_other) if p) or "Pengamatan visual rutin PVMBG.",
            ),
            quake_breakdown=breakdown,
            quake_history_series=build_quake_history_series(level, breakdown, days=20),
        )

        observed_dt = _parse_iso_or_local(var_res.get("fetched_at")) or utc_now()
        obs = SourceObservation(
            volcano_id=volcano_id,
            mode=DataMode.LIVE,
            report_id=f"MAGMA-V2-{code}-{notice_num}",
            level=level,
            observed_at=observed_dt,
            activity_summary=rek_text or vis_text or f"Laporan resmi {volcano_name} (Level {level}).",
            wind_status=f"Angin {wind_speed_lbl.lower()} ke arah {wind_label.lower()}.",
            ash_impact_status=vis_other or "Pantau arah angin dari puncak.",
            parameter_set=param,
            seismograph=seismo,
            raw_source="https://vsi.esdm.go.id/data/api/v2/volcano/var",
        )
        return FetchResult(ok=True, observation=obs)


magma_v2_client = MagmaOpenApiV2Client()
