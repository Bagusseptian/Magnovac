from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx

from app.database import SessionLocal
from app.models import MagmaCacheRow, utc_now

logger = logging.getLogger("magnovac.weather")

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
WIB_TZ = timezone(timedelta(hours=7))


def summarize_rain(times: list[str], precip: list[Optional[float]], now_wib: datetime) -> Optional[dict[str, Any]]:
    """Hujan prakiraan 24 jam ke depan: total, jam paling deras, dan jam pertama hujan >= 1 mm."""
    rows: list[tuple[datetime, float]] = []
    for t_str, mm in zip(times, precip):
        if mm is None:
            continue
        try:
            dt = datetime.fromisoformat(t_str).replace(tzinfo=WIB_TZ)
        except ValueError:
            continue
        if now_wib - timedelta(hours=1) < dt <= now_wib + timedelta(hours=24):
            rows.append((dt, float(mm)))
    if not rows:
        return None
    peak_dt, peak_mm = max(rows, key=lambda r: r[1])
    first_wet = next((dt for dt, mm in rows if mm >= 1.0), None)
    return {
        "total_24h_mm": round(sum(mm for _, mm in rows), 1),
        "max_hour_mm": round(peak_mm, 1),
        "max_hour_time": peak_dt.strftime("%Y-%m-%dT%H:%M") if peak_mm > 0 else "",
        "first_rain_time": first_wet.strftime("%Y-%m-%dT%H:%M") if first_wet else "",
        "hours": len(rows),
    }


async def get_summit_wind(lat: float, lon: float, elevation_m: float = 2900.0) -> Optional[dict[str, Any]]:
    """
    Ambil arah & kecepatan angin prakiraan lapisan atas (700 hPa / 850 hPa) dari Open-Meteo (CC BY 4.0).
    Arah meteorologi (asal angin) dikonversi menjadi arah tiupan menuju (+180 deg).
    """
    cache_key = f"wx:{lat:.2f}:{lon:.2f}"
    now = utc_now()
    use_700 = float(elevation_m or 0) >= 2000.0
    level_label = "±3.000 m (700 hPa)" if use_700 else "±1.500 m (850 hPa)"

    with SessionLocal() as db:
        crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
        if crow:
            try:
                fat = crow.fetched_at
                if fat.tzinfo is None:
                    fat = fat.replace(tzinfo=timezone.utc)
                if (now - fat).total_seconds() < 1800:
                    cached = json.loads(crow.payload_json)
                    if isinstance(cached, dict) and "toward_deg" in cached and "rain" in cached:
                        return {**cached, "level_label": level_label}
            except Exception:
                pass

    params = {
        "latitude": round(lat, 3),
        "longitude": round(lon, 3),
        "hourly": "wind_speed_700hPa,wind_direction_700hPa,wind_speed_850hPa,wind_direction_850hPa,precipitation",
        "wind_speed_unit": "kmh",
        "timezone": "Asia/Jakarta",
        "forecast_days": 2,
    }
    try:
        async with httpx.AsyncClient(timeout=6.0, headers={"User-Agent": "Magnovac/2.1"}) as client:
            resp = await client.get(OPEN_METEO_URL, params=params)
            resp.raise_for_status()
            body = resp.json()
    except Exception as exc:
        logger.warning("Open-Meteo gagal (%s): %s", cache_key, type(exc).__name__)
        return None

    hourly = body.get("hourly") or {}
    times: list[str] = hourly.get("time") or []
    spd_key = "wind_speed_700hPa" if use_700 else "wind_speed_850hPa"
    dir_key = "wind_direction_700hPa" if use_700 else "wind_direction_850hPa"
    speeds = hourly.get(spd_key) or []
    dirs = hourly.get(dir_key) or []
    if not times or not speeds or not dirs:
        return None

    now_wib = datetime.now(WIB_TZ)
    best_idx = 0
    best_diff = float("inf")
    for idx, t_str in enumerate(times):
        if idx >= len(speeds) or idx >= len(dirs):
            break
        if speeds[idx] is None or dirs[idx] is None:
            continue
        try:
            dt = datetime.fromisoformat(t_str).replace(tzinfo=WIB_TZ)
            diff = abs((dt - now_wib).total_seconds())
            if diff < best_diff:
                best_diff = diff
                best_idx = idx
        except Exception:
            continue

    raw_from = dirs[best_idx]
    raw_speed = speeds[best_idx]
    if raw_from is None or raw_speed is None:
        return None

    from_deg = int(round(float(raw_from))) % 360
    toward_deg = (from_deg + 180) % 360
    speed_kmh = round(float(raw_speed), 1)
    model_time = str(times[best_idx]) + " WIB"

    result = {
        "from_deg": from_deg,
        "toward_deg": toward_deg,
        "speed_kmh": speed_kmh,
        "level_label": level_label,
        "model_time": model_time,
        "attribution": "Data angin: Open-Meteo.com (CC BY 4.0) — model prakiraan, bukan pengukuran PVMBG",
        "rain": summarize_rain(times, hourly.get("precipitation") or [], now_wib),
    }
    try:
        with SessionLocal() as db:
            crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
            serialized = json.dumps(result, ensure_ascii=False)
            if crow is None:
                db.add(MagmaCacheRow(cache_key=cache_key, payload_json=serialized, fetched_at=now))
            else:
                crow.payload_json = serialized
                crow.fetched_at = now
            db.commit()
    except Exception:
        pass

    return result
