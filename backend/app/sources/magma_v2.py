from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import time
import urllib.parse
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
    GroundMovementItemSchema,
    HelicorderItemSchema,
    MagmaCacheRow,
    MagmaTokenRow,
    PressReleaseItemSchema,
    VisualStationItemSchema,
    VolcanoNoticeItemSchema,
    utc_now,
)

MAGMA_MIN_INTERVAL_SEC = 3.2  # jeda minimum antar request ke MAGMA (aturan polling: >= 3 detik)
# Batas antre permintaan data: lebih dari ini, pakai cache terakhir agar sambungan browser tidak tertahan.
MAGMA_MAX_QUEUE_WAIT_SEC = 8.0
VAR_HISTORY_MAX_PAGES = 5


class MagmaQueueBusy(Exception):
    """Antrean jeda 3,2 detik ke MAGMA sedang terlalu panjang."""


# Aturan panitia: endpoint login dipanggil maksimal 1x per jam per kredensial, termasuk percobaan yang gagal
# dan percobaan setelah token ditolak (401). Bila MAGMA mengirim Retry-After, tunggu selama itu (yang lebih lama).
# Token dipakai ulang sampai kedaluwarsa; jadwal login berikutnya disimpan di database.
MAGMA_LOGIN_MIN_INTERVAL_SEC = 3600.0
# Render gratis menghapus database tiap deploy; jeda sejak proses menyala menjaga 1 login/jam lintas deploy.
_PROCESS_STARTED_AT = datetime.now(timezone.utc)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _retry_after_seconds(headers: Any) -> Optional[float]:
    """Retry-After berupa detik ("120") atau tanggal HTTP; None bila tidak ada/tidak terbaca."""
    raw = str((headers or {}).get("retry-after") or "").strip()
    if not raw:
        return None
    if raw.isdigit():
        return float(raw)
    try:
        from email.utils import parsedate_to_datetime

        when = parsedate_to_datetime(raw)
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        return max(0.0, (when - datetime.now(timezone.utc)).total_seconds())
    except (TypeError, ValueError):
        return None

ALLOWED_IMAGE_HOSTS = {
    "magma.vsi.esdm.go.id",
    "vsi.esdm.go.id",
    "magma.esdm.go.id",
    "bpptkg.esdm.go.id",
}

HARI_ID = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
BULAN_ID = [
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
]


def _tz_from_lon(lon: Optional[float]) -> tuple[str, timezone]:
    if lon is None or lon < 114.6:
        return "WIB", timezone(timedelta(hours=7))
    if lon < 126.0:
        return "WITA", timezone(timedelta(hours=8))
    return "WIT", timezone(timedelta(hours=9))


def _tz_from_label(tz_label: str) -> timezone:
    up = tz_label.upper()
    if up == "WITA":
        return timezone(timedelta(hours=8))
    if up == "WIT":
        return timezone(timedelta(hours=9))
    return timezone(timedelta(hours=7))


def _format_id_date(dt: datetime) -> str:
    return f"{HARI_ID[dt.weekday()]}, {dt.day} {BULAN_ID[dt.month]} {dt.year}"


def _parse_notice_period(notice: str, tz_label: str = "WIB") -> tuple[datetime, datetime, str]:
    """Parse noticenumber YYYYMMDDHHMM menjadi (start_dt, end_dt, label berbahasa Indonesia)."""
    tz = _tz_from_label(tz_label)
    digits = re.sub(r"[^0-9]", "", notice or "")
    if len(digits) < 12:
        now_loc = utc_now().astimezone(tz)
        return now_loc - timedelta(hours=6), now_loc, f"Periode terbaru ({tz_label})"
    year = int(digits[0:4])
    month = int(digits[4:6])
    day = int(digits[6:8])
    hhmm = digits[8:12]
    try:
        base_day = datetime(year, month, day, 0, 0, tzinfo=tz)
    except ValueError:
        now_loc = utc_now().astimezone(tz)
        return now_loc - timedelta(hours=6), now_loc, f"Periode terbaru ({tz_label})"

    if hhmm == "2400":
        start_dt = base_day
        end_dt = base_day + timedelta(days=1)
        label = f"Laporan 24 jam, {_format_id_date(start_dt)} 00:00–24:00 {tz_label}"
        return start_dt, end_dt, label

    hour = min(23, int(hhmm[0:2]))
    minute = min(59, int(hhmm[2:4]))
    end_dt = base_day.replace(hour=hour, minute=minute)
    start_dt = end_dt - timedelta(hours=6)
    label = (
        f"Periode {start_dt.strftime('%H:%M')}–{end_dt.strftime('%H:%M')} {tz_label}, "
        f"{HARI_ID[end_dt.weekday()]} {end_dt.day} {BULAN_ID[end_dt.month]} {end_dt.year}"
    )
    return start_dt, end_dt, label


def _classify_quake_line_into_bucket(qtype: str) -> str:
    low = qtype.lower()
    if "tektonik jauh" in low:
        return "tektonik_jauh"
    if "tektonik lokal" in low or "tektonik terasa" in low or "terasa" in low:
        return "tektonik_lokal"
    if "vulkanik dangkal" in low:
        return "vulkanik_dangkal"
    if "vulkanik dalam" in low:
        return "vulkanik_dalam"
    if "hybrid" in low or "fase banyak" in low:
        return "hybrid"
    if "low freq" in low or "frekuensi rendah" in low or "tremor" in low:
        return "low_freq"
    if "guguran" in low:
        return "guguran"
    if "hembusan" in low:
        return "hembusan"
    return "lainnya"


# shortcut: mengenali satu gambar pengganti MAGMA ("Data helicorder tidak tersedia", 1200x720) lewat hash;
# bila MAGMA mengganti gambar penggantinya, tambahkan hash barunya di sini.
MAGMA_HELICORDER_PLACEHOLDER_SHA256 = frozenset(
    {"246a3fa742df2b4ea1578398775ac9670d76865f22b91e69afe081fb48059241"}
)


def is_magma_placeholder_image(raw: bytes) -> bool:
    return hashlib.sha256(raw).hexdigest() in MAGMA_HELICORDER_PLACEHOLDER_SHA256


def _to_proxy_url(raw_url: str) -> str:
    clean = (raw_url or "").strip()
    if not clean:
        return ""
    parsed = urllib.parse.urlparse(clean)
    if parsed.hostname and parsed.hostname.lower() in ALLOWED_IMAGE_HOSTS:
        return f"/api/proxy/image?url={urllib.parse.quote(clean, safe='')}"
    return clean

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


def token_expiry(raw: Optional[str], now: datetime) -> datetime:
    """Masa berlaku token. MAGMA pernah mengirim `expired_at` yang sudah lewat saat login (token tetap
    diterima); bila begitu pakai 24 jam dan andalkan 401 untuk tahu token benar-benar mati."""
    exp = _parse_iso_or_local(raw)
    return exp if exp is not None and exp > now + timedelta(minutes=10) else now + timedelta(hours=24)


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
        self._lock: Optional[asyncio.Lock] = None
        self._lock_loop: Optional[asyncio.AbstractEventLoop] = None
        self._last_upstream_call_mono: float = 0.0
        self._upstream_blocked_until_mono: float = 0.0  # dari Retry-After respons data (429/503)
        self._key_locks: dict[str, asyncio.Lock] = {}
        self._key_locks_loop: Optional[asyncio.AbstractEventLoop] = None
        self._photo_ok_cache: dict[str, tuple[float, bool]] = {}
        self._image_bytes_cache: dict[str, tuple[float, str, bytes]] = {}

    async def validate_image_url(self, url: str) -> bool:
        clean = (url or "").strip()
        if not clean:
            return False
        now_m = time.monotonic()
        cached = self._photo_ok_cache.get(clean)
        if cached and (now_m - cached[0]) < 900.0:
            return cached[1]
        parsed = urllib.parse.urlparse(clean)
        if not parsed.hostname or parsed.hostname.lower() not in ALLOWED_IMAGE_HOSTS:
            return False
        headers = {"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"}
        if parsed.hostname.lower() == "vsi.esdm.go.id":
            tok = await self._ensure_bearer_token(force_refresh=False)
            if tok:
                headers["Authorization"] = f"Bearer {tok}"
        ok = False
        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=True, headers=headers) as client:
                resp = await client.head(clean)
                if resp.status_code == 405:
                    resp = await client.get(clean)
                ctype = (resp.headers.get("content-type") or "").lower()
                ok = resp.status_code == 200 and ctype.startswith("image/")
        except Exception:
            ok = False
        self._photo_ok_cache[clean] = (now_m, ok)
        return ok

    async def fetch_proxied_image(self, url: str) -> Optional[tuple[str, bytes]]:
        clean = (url or "").strip()
        parsed = urllib.parse.urlparse(clean)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return None
        if parsed.hostname.lower() not in ALLOWED_IMAGE_HOSTS:
            return None
        now_m = time.monotonic()
        cached = self._image_bytes_cache.get(clean)
        if cached and (now_m - cached[0]) < 600.0:
            return (cached[1], cached[2]) if cached[2] else None
        headers = {"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"}
        if parsed.hostname.lower() == "vsi.esdm.go.id":
            tok = await self._ensure_bearer_token(force_refresh=False)
            if tok:
                headers["Authorization"] = f"Bearer {tok}"
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True, headers=headers) as client:
                resp = await client.get(clean)
                ctype = (resp.headers.get("content-type") or "image/png").split(";")[0].strip().lower()
                if resp.status_code == 200 and ctype.startswith("image/") and resp.content:
                    if len(self._image_bytes_cache) > 64:
                        self._image_bytes_cache.clear()
                    if is_magma_placeholder_image(resp.content):
                        # Gambar "tidak tersedia" bukan rekaman: jawab 404 agar frontend pindah stasiun.
                        self._image_bytes_cache[clean] = (now_m, ctype, b"")
                        return None
                    self._image_bytes_cache[clean] = (now_m, ctype, resp.content)
                    return ctype, resp.content
        except Exception:
            return None
        return None

    def has_credentials(self) -> bool:
        s = get_settings()
        return bool(s.magma_app_id.strip() and s.magma_secret_key.strip())

    def _get_cached_token(self, db: Session) -> Optional[MagmaTokenRow]:
        return db.query(MagmaTokenRow).filter(MagmaTokenRow.id == 1).first()

    async def _ensure_bearer_token(self, force_refresh: bool = False) -> Optional[str]:
        """Token yang masih berlaku dipakai ulang. Login hanya bila jadwal login berikutnya sudah lewat."""
        s = get_settings()
        if not self.has_credentials():
            return None

        loop = asyncio.get_running_loop()
        if self._lock is None or self._lock_loop is not loop:
            # Lock dibuat per event loop (uvicorn reload / TestClient berbeda memakai loop baru).
            self._lock, self._lock_loop = asyncio.Lock(), loop
        async with self._lock:
            now = utc_now()
            with SessionLocal() as db:
                row = self._get_cached_token(db)
                if row and row.token and not force_refresh and _as_utc(row.expires_at) > now + timedelta(minutes=5):
                    return row.token

                gate = None
                if row is not None:
                    gate = _as_utc(row.next_login_allowed_at) if row.next_login_allowed_at else (
                        _as_utc(row.last_login_at) + timedelta(seconds=MAGMA_LOGIN_MIN_INTERVAL_SEC)
                    )
                if s.app_env == "production":
                    boot_gate = _PROCESS_STARTED_AT + timedelta(seconds=MAGMA_LOGIN_MIN_INTERVAL_SEC)
                    gate = boot_gate if gate is None else max(gate, boot_gate)
                if gate is not None and now < gate:
                    # Berlaku juga untuk 401 dan token kedaluwarsa: tunggu jadwal, pakai cache data sementara.
                    if force_refresh and row is not None and row.token:
                        # MAGMA menolak token ini (401): jangan dipakai lagi sampai login berikutnya.
                        row.expires_at = now
                        db.commit()
                        return None
                    if row is not None and row.token and _as_utc(row.expires_at) > now:
                        return row.token
                    return None

                # Catat percobaan SEBELUM memanggil MAGMA: bila proses mati di tengah jalan, jadwal tetap tersimpan.
                if row is None:
                    row = MagmaTokenRow(id=1, token="", token_type="Bearer", issued_at=now, expires_at=now, last_login_at=now)
                    db.add(row)
                row.last_login_at = now
                row.next_login_allowed_at = now + timedelta(seconds=MAGMA_LOGIN_MIN_INTERVAL_SEC)
                db.commit()

                login_url = f"{s.magma_api_base_url.rstrip('/')}/api/login/stakeholder"
                body: Any = None
                try:
                    await self._respect_rate_limit()
                    async with httpx.AsyncClient(
                        timeout=httpx.Timeout(s.magma_timeout_seconds, connect=4.0),
                        follow_redirects=True,
                        headers={"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"},
                    ) as client:
                        resp = await client.post(
                            login_url,
                            params={"app_id": s.magma_app_id, "secret_key": s.magma_secret_key},
                        )
                    wait = _retry_after_seconds(resp.headers)
                    if wait is not None and wait > MAGMA_LOGIN_MIN_INTERVAL_SEC:
                        row.next_login_allowed_at = now + timedelta(seconds=wait)
                        db.commit()
                    resp.raise_for_status()
                    body = resp.json()
                except Exception as exc:
                    status = getattr(getattr(exc, "response", None), "status_code", None)
                    logger.warning(
                        "MAGMA v2 login gagal (%s%s); login berikutnya paling cepat %s.",
                        type(exc).__name__,
                        f" HTTP {status}" if status else "",
                        _as_utc(row.next_login_allowed_at).isoformat(),
                    )
                    return row.token if row.token and _as_utc(row.expires_at) > now else None

                token = str(body.get("token") or "").strip() if isinstance(body, dict) else ""
                if not token:
                    logger.warning(
                        "MAGMA v2 login tidak mengembalikan token (kunci respons: %s); login berikutnya paling cepat %s.",
                        sorted(body.keys()) if isinstance(body, dict) else type(body).__name__,
                        _as_utc(row.next_login_allowed_at).isoformat(),
                    )
                    return row.token if row.token and _as_utc(row.expires_at) > now else None

                row.token = token
                row.token_type = str(body.get("type") or "Bearer")
                row.issued_at = now
                row.expires_at = token_expiry(body.get("expired_at"), now)
                db.commit()
                logger.info(
                    "MAGMA v2 login berhasil (expired_at dari MAGMA: %r); token dipakai ulang sampai %s.",
                    body.get("expired_at"),
                    _as_utc(row.expires_at).isoformat(),
                )
                return token

    async def _respect_rate_limit(self, max_wait: Optional[float] = None) -> None:
        """Jaga jeda minimum antar request upstream >= 3.2 detik agar tidak melanggar ketentuan polling.

        Setiap pemanggil memesan jatah waktunya sendiri SEBELUM tidur (tanpa await di antara baca dan
        tulis), sehingga permintaan serentak antre berjarak 3.2 detik, bukan bangun bersamaan.
        """
        now_m = time.monotonic()
        slot = max(now_m, self._last_upstream_call_mono + MAGMA_MIN_INTERVAL_SEC, self._upstream_blocked_until_mono)
        if max_wait is not None and slot - now_m > max_wait:
            # Diperiksa sebelum memesan jatah, supaya jatah yang tidak dipakai tidak ikut memperpanjang antrean.
            raise MagmaQueueBusy(f"antrean MAGMA {slot - now_m:.1f} dtk")
        self._last_upstream_call_mono = slot
        if slot > now_m:
            await asyncio.sleep(slot - now_m)

    def _lock_for_key(self, cache_key: str) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        if self._key_locks_loop is not loop:
            # Lock terikat ke event loop (uvicorn reload / TestClient memakai loop baru).
            self._key_locks, self._key_locks_loop = {}, loop
        if len(self._key_locks) > 512:
            # Kunci lokasi warga (pub:myloc:lat:lng) tidak terbatas; buang yang sedang tidak dipakai.
            self._key_locks = {k: v for k, v in self._key_locks.items() if v.locked()}
        lock = self._key_locks.get(cache_key)
        if lock is None:
            lock = self._key_locks[cache_key] = asyncio.Lock()
        return lock

    async def fetch_cached_json(
        self,
        cache_key: str,
        path: str,
        ttl_seconds: int = 120,
        params: Optional[dict[str, Any]] = None,
        require_auth: bool = True,
    ) -> dict[str, Any]:
        # Satu permintaan ke MAGMA per data: pemanggil serentak untuk cache_key yang sama menunggu,
        # lalu membaca cache yang baru terisi alih-alih mengirim permintaan sendiri.
        async with self._lock_for_key(cache_key):
            return await self._fetch_cached_json_unlocked(cache_key, path, ttl_seconds, params, require_auth)

    async def _fetch_cached_json_unlocked(
        self,
        cache_key: str,
        path: str,
        ttl_seconds: int,
        params: Optional[dict[str, Any]],
        require_auth: bool,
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
                if not self.has_credentials():
                    return {"ok": False, "error": "Kredensial MAGMA Open API v2 belum dikonfigurasi."}
                return {"ok": False, "error": "Token MAGMA belum tersedia; menunggu jadwal login berikutnya (maks. 1x per jam)."}

        url = f"{s.magma_api_base_url.rstrip('/')}{path}"
        headers = {"User-Agent": "Magnovac/2.0 (Hackathon PVMBG Coordination)"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        try:
            await self._respect_rate_limit(max_wait=MAGMA_MAX_QUEUE_WAIT_SEC)
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(s.magma_timeout_seconds, connect=4.0),
                follow_redirects=True,
                headers=headers,
            ) as client:
                resp = await client.get(url, params=params)
                if resp.status_code == 401 and require_auth:
                    new_token = await self._ensure_bearer_token(force_refresh=True)
                    if new_token:
                        headers["Authorization"] = f"Bearer {new_token}"
                        await self._respect_rate_limit(max_wait=MAGMA_MAX_QUEUE_WAIT_SEC)
                        resp = await client.get(url, params=params)
                if resp.status_code in (429, 503):
                    wait = _retry_after_seconds(resp.headers)
                    if wait:
                        self._upstream_blocked_until_mono = time.monotonic() + min(wait, 3600.0)
                        logger.warning("MAGMA meminta menunggu %.0f dtk (Retry-After).", wait)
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
            if isinstance(exc, MagmaQueueBusy):
                return {"ok": False, "error": "Antrean ke MAGMA sedang penuh; coba lagi beberapa detik lagi."}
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

    async def _fetch_bmkg_earthquakes(self) -> list[EarthquakeItemSchema]:
        """Ambil umpan resmi terbuka BMKG TEWS (gempa dirasakan & M>=5 terkini) sebagai pelengkap."""
        now = utc_now()
        cache_key = "pub:bmkg:earthquakes"
        with SessionLocal() as db:
            crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
            if crow:
                try:
                    fat = crow.fetched_at
                    if fat.tzinfo is None:
                        fat = fat.replace(tzinfo=timezone.utc)
                    if (now - fat).total_seconds() < 120:
                        raw_list = json.loads(crow.payload_json)
                        return [EarthquakeItemSchema.model_validate(x) for x in raw_list]
                except Exception:
                    pass

        items: list[EarthquakeItemSchema] = []
        seen_ids: set[str] = set()
        urls = [
            ("dirasakan", "https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json"),
            ("terkini", "https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json"),
        ]
        try:
            async with httpx.AsyncClient(
                timeout=8.0,
                follow_redirects=True,
                headers={"User-Agent": "Magnovac/2.0"},
            ) as client:
                for kind, u in urls:
                    r = await client.get(u)
                    if r.status_code != 200:
                        continue
                    data = r.json()
                    rows = (((data or {}).get("Infogempa") or {}).get("gempa")) or []
                    if isinstance(rows, dict):
                        rows = [rows]
                    for idx, g in enumerate(rows[:15]):
                        if not isinstance(g, dict):
                            continue
                        coords_raw = str(g.get("Coordinates") or "")
                        lat_v: Optional[float] = None
                        lon_v: Optional[float] = None
                        if "," in coords_raw:
                            parts = coords_raw.split(",", 1)
                            try:
                                lat_v = float(parts[0].strip())
                                lon_v = float(parts[1].strip())
                            except ValueError:
                                pass
                        mag_s = str(g.get("Magnitude") or "").replace(",", ".")
                        dep_s = re.sub(r"[^0-9.]", "", str(g.get("Kedalaman") or ""))
                        try:
                            mag_v = float(mag_s) if mag_s else None
                        except ValueError:
                            mag_v = None
                        try:
                            dep_v = float(dep_s) if dep_s else None
                        except ValueError:
                            dep_v = None

                        dt_str = str(g.get("DateTime") or f"{g.get('Tanggal', '')} {g.get('Jam', '')}").strip()
                        eid = f"bmkg-{kind}-{dt_str}-{idx}"
                        if eid in seen_ids:
                            continue
                        seen_ids.add(eid)
                        wilayah = str(g.get("Wilayah") or "Indonesia")
                        dirasakan = str(g.get("Dirasakan") or g.get("Potensi") or "")
                        items.append(
                            EarthquakeItemSchema(
                                id=eid,
                                title=f"Gempa {g.get('Tanggal', '')} {g.get('Jam', '')} — {wilayah}",
                                occurred_at=dt_str,
                                magnitude=mag_v,
                                depth_km=dep_v,
                                lat=lat_v,
                                lon=lon_v,
                                region=wilayah,
                                nearest_city=wilayah,
                                intensity=dirasakan,
                                tsunami_potential=str(g.get("Potensi") or ""),
                                recommendation=dirasakan or "Pantau informasi resmi BMKG & BPBD setempat.",
                                summary=f"{wilayah}. {('Dirasakan / Potensi: ' + dirasakan) if dirasakan else ''}".strip(),
                                source_url="https://data.bmkg.go.id",
                                source_attribution="Sumber: BMKG TEWS",
                            )
                        )
        except Exception as exc:
            logger.warning("BMKG TEWS fallback gagal: %s", exc)
            return []

        if items:
            with SessionLocal() as db:
                crow = db.query(MagmaCacheRow).filter(MagmaCacheRow.cache_key == cache_key).first()
                serialized = json.dumps([it.model_dump() for it in items], ensure_ascii=False)
                if crow is None:
                    db.add(MagmaCacheRow(cache_key=cache_key, payload_json=serialized, fetched_at=now))
                else:
                    crow.payload_json = serialized
                    crow.fetched_at = now
                db.commit()
        return items

    async def get_earthquakes(
        self,
        start_date: str = "",
        end_date: str = "",
        search: str = "",
        include_bmkg: bool = True,
    ) -> dict[str, Any]:
        # Ambil daftar MAGMA PVMBG (gunakan endpoint filter jika filter diisi, atau list utama + filter lokal akurat)
        res = await self.fetch_cached_json(
            "v2:eq:list", "/api/v2/earthquake-tsunami", ttl_seconds=120, require_auth=True
        )
        pvmbg_items: list[EarthquakeItemSchema] = []
        if res.get("ok"):
            raw = res.get("data")
            rows = raw.get("data") if isinstance(raw, dict) else raw
            if not isinstance(rows, list):
                rows = [rows] if isinstance(rows, dict) else []

            for idx, row in enumerate(rows[:25]):
                if not isinstance(row, dict):
                    continue
                judul = str(row.get("judul") or row.get("title") or f"Kajian Gempa #{idx + 1}")
                desc_raw = str(row.get("deskripsi") or row.get("description") or "")
                rek_raw = _strip_html(str(row.get("rekomendasi") or ""))
                lat_parsed, lon_parsed, mag_parsed, depth_parsed = _extract_coords_from_text(f"{judul} {desc_raw}")
                lat_v = row.get("latitude") if row.get("latitude") is not None else lat_parsed
                lon_v = row.get("longitude") if row.get("longitude") is not None else lon_parsed
                mag_v = row.get("magnitude") if row.get("magnitude") is not None else mag_parsed
                depth_v = row.get("kedalaman") if row.get("kedalaman") is not None else depth_parsed
                lokasi = str(row.get("lokasi") or row.get("kota_terdekat") or row.get("wilayah") or "")
                kota = str(row.get("kota_terdekat") or "")
                tsunami = str(row.get("berpotensi_tsunami") or "")
                intensitas = str(row.get("intensitas") or "")
                occurred = str(row.get("local_datetime") or row.get("date") or res.get("fetched_at"))
                if row.get("time_zone") and str(row.get("time_zone")) not in occurred:
                    occurred = f"{occurred} {row.get('time_zone')}".strip()
                thumb = _to_proxy_url(str(row.get("thumbnail") or ""))
                pvmbg_items.append(
                    EarthquakeItemSchema(
                        id=str(row.get("id") or f"eq-{idx}"),
                        title=judul,
                        occurred_at=occurred,
                        magnitude=float(mag_v) if isinstance(mag_v, (int, float)) else mag_parsed,
                        depth_km=float(depth_v) if isinstance(depth_v, (int, float)) else depth_parsed,
                        lat=float(lat_v) if isinstance(lat_v, (int, float)) else lat_parsed,
                        lon=float(lon_v) if isinstance(lon_v, (int, float)) else lon_parsed,
                        region=lokasi or kota or judul,
                        nearest_city=kota,
                        intensity=intensitas,
                        tsunami_potential=tsunami,
                        recommendation=rek_raw[:420],
                        thumbnail_url=thumb or None,
                        summary=_strip_html(desc_raw)[:340] or judul,
                        source_url=row.get("url"),
                        source_attribution="Sumber: MAGMA Indonesia, PVMBG",
                    )
                )

        bmkg_items = await self._fetch_bmkg_earthquakes() if include_bmkg else []
        combined = pvmbg_items + bmkg_items

        q = search.strip().lower()
        filtered: list[EarthquakeItemSchema] = []
        for it in combined:
            if q:
                hay = f"{it.title} {it.region} {it.nearest_city} {it.summary} {it.intensity}".lower()
                if q not in hay:
                    continue
            if start_date or end_date:
                m_d = re.search(r"(\d{4}-\d{2}-\d{2})", it.occurred_at or "")
                if m_d:
                    d_iso = m_d.group(1)
                    if start_date and d_iso < start_date:
                        continue
                    if end_date and d_iso > end_date:
                        continue
            filtered.append(it)

        return {
            "ok": bool(res.get("ok") or filtered),
            "cached": bool(res.get("cached", True)),
            "is_stale": bool(res.get("is_stale", False)),
            "fetched_at": res.get("fetched_at") or utc_now().isoformat(),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG & BMKG TEWS",
            "total_unfiltered": len(combined),
            "items": [it.model_dump() for it in filtered[:30]],
        }

    async def get_volcano_visuals(self, volcano_code: str = "") -> dict[str, Any]:
        """Ambil daftar foto CCTV / IRCAM aktual dari /api/v2/volcano/visual."""
        all_rows: list[dict[str, Any]] = []
        first_res: Optional[dict[str, Any]] = None
        for pg in (1, 2, 3, 4, 5):
            r = await self.fetch_cached_json(
                f"v2:volcano:visual:p{pg}",
                "/api/v2/volcano/visual",
                ttl_seconds=180,
                params={"page": pg},
                require_auth=True,
            )
            if first_res is None:
                first_res = r
            if not r.get("ok"):
                break
            d_list = (((r.get("data") or {}).get("data") or {}).get("data")) or []
            if not isinstance(d_list, list) or not d_list:
                break
            all_rows.extend(d_list)

        code_up = volcano_code.strip().upper()
        items: list[VisualStationItemSchema] = []
        for row in all_rows:
            if not isinstance(row, dict):
                continue
            vc = str(row.get("volcano_code") or "").upper()
            if code_up and vc != code_up:
                continue
            urls = row.get("urls") or []
            raw_img = str(urls[0]) if isinstance(urls, list) and urls else ""
            if not raw_img:
                continue
            items.append(
                VisualStationItemSchema(
                    id=str(row.get("id") or f"{vc}-{row.get('station', 'cam')}"),
                    volcano_code=vc,
                    volcano_name=str(row.get("volcano_name") or vc),
                    station=str(row.get("station") or "Pos"),
                    sensor=str(row.get("sensor") or "CCTV"),
                    captured_at=str(row.get("captured_at") or ""),
                    image_url=_to_proxy_url(raw_img),
                )
            )
        return {
            "ok": bool(items or (first_res and first_res.get("ok"))),
            "fetched_at": (first_res or {}).get("fetched_at") or utc_now().isoformat(),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "items": [it.model_dump() for it in items[:24]],
        }

    async def get_volcano_helicorders(self, volcano_code: str = "") -> dict[str, Any]:
        """Ambil rekaman gambar seismograf helicorder stasiun PVMBG (/api/v2/volcano/helicorder)."""
        all_rows: list[dict[str, Any]] = []
        first_res: Optional[dict[str, Any]] = None
        # Ambil semua halaman (±167 stasiun) agar tiap gunung punya rekamannya; jeda antar-request
        # tetap diatur fetch_cached_json, dan daftar stasiun di-cache 30 menit.
        for pg in range(1, 31):
            r = await self.fetch_cached_json(
                f"v2:volcano:helicorder:p{pg}",
                "/api/v2/volcano/helicorder",
                ttl_seconds=1800,
                params={"page": pg},
                require_auth=True,
            )
            if first_res is None:
                first_res = r
            if not r.get("ok"):
                break
            page = ((r.get("data") or {}).get("data") or {})
            d_list = page.get("data") or []
            if not isinstance(d_list, list) or not d_list:
                break
            all_rows.extend(d_list)
            total = page.get("total")
            if isinstance(total, int) and len(all_rows) >= total:
                break

        code_up = volcano_code.strip().upper()
        items: list[HelicorderItemSchema] = []
        for row in all_rows:
            if not isinstance(row, dict):
                continue
            vc = str(row.get("volcano_code") or "").upper()
            if code_up and vc != code_up:
                continue
            prev = row.get("preview") or {}
            raw_url = str(prev.get("url") or "")
            if not raw_url:
                continue
            # Thumbnail MAGMA hanya 400x240 (garis tak terbaca); gambar penuh 1200x720.
            raw_url = raw_url.replace("?size=thumb", "").replace("&size=thumb", "")
            items.append(
                HelicorderItemSchema(
                    id=int(row.get("id") or 0),
                    volcano_code=vc,
                    volcano_name=str(row.get("volcano_name") or vc),
                    scnl=str(row.get("scnl") or ""),
                    station=str(row.get("station") or ""),
                    channel=str(row.get("channel") or "EHZ"),
                    image_url=_to_proxy_url(raw_url),
                )
            )
        return {
            "ok": bool(items or (first_res and first_res.get("ok"))),
            "fetched_at": (first_res or {}).get("fetched_at") or utc_now().isoformat(),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "items": [it.model_dump() for it in items[:200]],
        }

    async def get_volcano_notices(self) -> dict[str, Any]:
        """Gabungkan VEN (/volcano/ven) & VONA (/volcano/vona/latest) resmi PVMBG."""
        ven_res = await self.fetch_cached_json(
            "v2:volcano:ven:list", "/api/v2/volcano/ven", ttl_seconds=120, params={"page": 1}, require_auth=True
        )
        vona_res = await self.get_latest_vona()
        notices: list[VolcanoNoticeItemSchema] = []

        # VONA latest
        if vona_res.get("ok") and isinstance(vona_res.get("data"), dict):
            vd = vona_res["data"].get("data") or vona_res["data"]
            if isinstance(vd, dict) and vd.get("noticenumber"):
                v_info = vd.get("volcano_information") or {}
                v_lat = v_info.get("latitude")
                v_lon = v_info.get("longitude")
                notices.append(
                    VolcanoNoticeItemSchema(
                        id=f"vona-{vd.get('uuid') or vd.get('noticenumber')}",
                        kind="VONA",
                        volcano_code=str(vd.get("code_id") or ""),
                        volcano_name=f"Gunung {vd.get('volcano') or ''}".strip(),
                        issued_at=str(vd.get("issued") or ""),
                        status_or_code=f"VONA {vd.get('cu_code') or 'ORANGE'}",
                        summary=str(vd.get("description") or vd.get("vas") or ""),
                        official_recommendation=str(vd.get("vas") or vd.get("description") or ""),
                        lat=float(v_lat) if isinstance(v_lat, (int, float)) else None,
                        lon=float(v_lon) if isinstance(v_lon, (int, float)) else None,
                        share_url=((vd.get("share") or {}).get("url")),
                    )
                )

        # VEN list
        if ven_res.get("ok") and isinstance(ven_res.get("data"), dict):
            raw = ven_res["data"].get("data")
            rows = raw.get("data") if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
            for idx, r in enumerate((rows or [])[:12]):
                if not isinstance(r, dict):
                    continue
                desk = r.get("deskripsi") or {}
                vis_str = str(desk.get("visual") or "") if isinstance(desk, dict) else _strip_html(str(desk))
                notices.append(
                    VolcanoNoticeItemSchema(
                        id=f"ven-{r.get('id') or idx}",
                        kind="VEN",
                        volcano_code=str(r.get("code_ga") or ""),
                        volcano_name=f"Gunung {r.get('nama_gunung_api') or ''}".strip(),
                        issued_at=str(r.get("local_datetime") or r.get("local_date") or ""),
                        status_or_code=str(r.get("tingkat_aktivitas") or "VEN Erupsi"),
                        summary=vis_str or f"Informasi Letusan {r.get('nama_gunung_api')}",
                        official_recommendation=_strip_html(str(r.get("rekomendasi") or "")),
                        lat=float(r["latitude"]) if isinstance(r.get("latitude"), (int, float)) else None,
                        lon=float(r["longitude"]) if isinstance(r.get("longitude"), (int, float)) else None,
                        photo_url=_to_proxy_url(str(r.get("foto") or "")) or None,
                        share_url=((r.get("share") or {}).get("url")) if isinstance(r.get("share"), dict) else r.get("url"),
                    )
                )

        return {
            "ok": bool(notices),
            "fetched_at": (ven_res.get("fetched_at") or vona_res.get("fetched_at") or utc_now().isoformat()),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "items": [n.model_dump() for n in notices],
        }

    async def get_ground_movements(self) -> dict[str, Any]:
        """Ambil daftar tanggapan kejadian gerakan tanah / longsor (/api/v2/ground-movement)."""
        res = await self.fetch_cached_json(
            "v2:gm:list", "/api/v2/ground-movement", ttl_seconds=300, require_auth=True
        )
        items: list[GroundMovementItemSchema] = []
        if res.get("ok") and isinstance(res.get("data"), dict):
            rows = res["data"].get("data") or []
            for idx, r in enumerate(rows[:15]):
                if not isinstance(r, dict):
                    continue
                items.append(
                    GroundMovementItemSchema(
                        id=str(r.get("id") or f"gm-{idx}"),
                        title=str(r.get("judul") or "Tanggapan Gerakan Tanah"),
                        reporter=str(r.get("pelapor") or ""),
                        occurred_at=str(r.get("local_datetime") or r.get("updated_at") or ""),
                        lat=float(r["latitude"]) if isinstance(r.get("latitude"), (int, float)) else None,
                        lon=float(r["longitude"]) if isinstance(r.get("longitude"), (int, float)) else None,
                        province=str(r.get("provinsi") or ""),
                        city=str(r.get("kabupaten_kota") or ""),
                        district=str(r.get("kecamatan") or ""),
                        vulnerability=_strip_html(str(r.get("kerentanan") or ""))[:260],
                        recommendation=_strip_html(str(r.get("rekomendasi") or ""))[:320],
                        share_url=((r.get("share") or {}).get("url")) if isinstance(r.get("share"), dict) else r.get("url"),
                    )
                )
        return {
            "ok": bool(res.get("ok") or items),
            "fetched_at": res.get("fetched_at") or utc_now().isoformat(),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "items": [it.model_dump() for it in items],
        }

    async def get_geohazard_overview(self) -> dict[str, Any]:
        """Ambil ringkasan statistik nasional PVMBG, rekomendasi teknis, status-date, dan press release."""
        status_res = await self.get_volcano_statuses()
        stats_res = await self.fetch_cached_json(
            "v2:dash:stats",
            "/api/v2/geohazard-dashboard/statistics",
            ttl_seconds=300,
            params={"period": 1},
            require_auth=True,
        )
        rektek_res = await self.fetch_cached_json(
            "v2:dash:rektek",
            "/api/v2/geohazard-dashboard/rektek",
            ttl_seconds=300,
            require_auth=True,
        )
        press_res = await self.fetch_cached_json(
            "v2:press:list",
            "/api/v2/press-release",
            ttl_seconds=300,
            params={"page": 1, "limit": 6},
            require_auth=True,
        )
        layers_res = await self.fetch_cached_json(
            "pub:wms:layers",
            "/api/public/geohazard/map-layer/layers",
            ttl_seconds=1800,
            require_auth=False,
        )

        press_items: list[PressReleaseItemSchema] = []
        if press_res.get("ok") and isinstance(press_res.get("data"), dict):
            for p in (press_res["data"].get("data") or [])[:6]:
                if not isinstance(p, dict):
                    continue
                v_obj = p.get("volcano") or {}
                press_items.append(
                    PressReleaseItemSchema(
                        id=str(p.get("id") or ""),
                        title=str(p.get("title") or ""),
                        date=str(p.get("date") or ""),
                        author=str(p.get("author") or ""),
                        letter_number=str(p.get("letter_number") or ""),
                        volcano_name=str(v_obj.get("name")) if isinstance(v_obj, dict) and v_obj.get("name") else None,
                        thumbnail_url=_to_proxy_url(str(p.get("thumbnail") or "")) or None,
                        detail_url=str(p.get("detail_url") or ""),
                    )
                )

        latest_groups = ((status_res.get("data") or {}).get("latest") or []) if isinstance(status_res.get("data"), dict) else []
        level_counts = [
            {
                "level": int(g.get("level") or 1),
                "status": str(g.get("status") or ""),
                "count": int(g.get("jumlah") or len(g.get("daftar_gunungapi") or [])),
            }
            for g in latest_groups
            if isinstance(g, dict)
        ]

        return {
            "ok": bool(status_res.get("ok") or stats_res.get("ok") or press_items),
            "fetched_at": status_res.get("fetched_at") or utc_now().isoformat(),
            "source_attribution": "Sumber: MAGMA Indonesia, PVMBG",
            "level_counts": level_counts,
            "statistics": stats_res.get("data") if stats_res.get("ok") else {"var": 0, "ven": 0, "vona": 0},
            "rektek": rektek_res.get("data") if rektek_res.get("ok") else {},
            "press_releases": [p.model_dump() for p in press_items],
            "wms_layers": layers_res.get("data") if layers_res.get("ok") else {},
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

    async def get_var_history(
        self, code: str, days: int = 14, fallback_arr: Optional[list[dict[str, Any]]] = None
    ) -> list[Any]:
        """Bangun deret harian kegempaan dari laporan VAR nyata (/api/v2/volcano/var/filter)."""
        from app.models import DailyQuakePoint

        clean = re.sub(r"[^A-Za-z0-9]", "", code.upper())[:8]
        utc_today = utc_now().date()
        start_d = (utc_today - timedelta(days=days)).isoformat()
        end_d = (utc_today - timedelta(days=1)).isoformat()

        rows: list[dict[str, Any]] = []
        # Merapi melapor per 6 jam (±15 laporan per halaman ≈ 4 hari), jadi 14 hari butuh sampai 5 halaman.
        for pg in range(1, VAR_HISTORY_MAX_PAGES + 1):
            res = await self.fetch_cached_json(
                f"v2:var:hist:{clean}:p{pg}",
                "/api/v2/volcano/var/filter",
                ttl_seconds=1800,
                params={"code": clean, "start_date": start_d, "end_date": end_d, "page": pg},
                require_auth=True,
            )
            if not res.get("ok"):
                break
            raw = res.get("data")
            if isinstance(raw, dict):
                inner = raw.get("data")
                if isinstance(inner, dict):
                    batch = inner.get("data") or []
                    last_pg = int(inner.get("last_page") or 1)
                elif isinstance(inner, list):
                    # Format paginasi Laravel: daftar di "data", info halaman di tingkat yang sama
                    batch = inner
                    last_pg = int(raw.get("last_page") or 1)
                else:
                    batch = []
                    last_pg = 1
            elif isinstance(raw, list):
                batch = raw
                last_pg = 1
            else:
                batch = []
                last_pg = 1
            if not batch:
                break
            rows.extend(x for x in batch if isinstance(x, dict))
            if pg >= last_pg:
                break

        if not rows and fallback_arr:
            rows = [x for x in fallback_arr if isinstance(x, dict)]

        grouped: dict[str, list[dict[str, Any]]] = {}
        seen_notices: set[str] = set()
        for item in rows:
            lap = item.get("laporan_terakhir") or item
            if not isinstance(lap, dict):
                continue
            # Halaman diambil pada waktu berbeda (cache); laporan baru menggeser isi halaman, jadi satu
            # laporan bisa muncul di dua halaman. Tanpa ini periodenya terjumlah dua kali.
            notice = str(lap.get("noticenumber") or "")
            if notice:
                if notice in seen_notices:
                    continue
                seen_notices.add(notice)
            tgl = str(lap.get("tanggal") or "").strip()[:10]
            if tgl:
                grouped.setdefault(tgl, []).append(lap)

        # Hari tanpa laporan 24 jam hanya dipakai bila semua laporan per periodenya lengkap. Hari ini (belum
        # selesai) atau hari di batas halaman terakhir akan tampak lebih sepi dari kenyataan, jadi dilewati.
        periods_per_day = max(
            (len({str(l.get("noticenumber") or "")[-4:] for l in laps}) for laps in grouped.values()),
            default=0,
        )
        series: list[DailyQuakePoint] = []
        for tgl in sorted(grouped.keys()):
            day_laps = grouped[tgl]
            daily_24 = [l for l in day_laps if str(l.get("noticenumber") or "").endswith("2400")]
            if not daily_24 and len({str(l.get("noticenumber") or "")[-4:] for l in day_laps}) < periods_per_day:
                continue
            chosen_laps = daily_24[:1] if daily_24 else day_laps
            counts = {
                "tektonik_jauh": 0,
                "tektonik_lokal": 0,
                "vulkanik_dangkal": 0,
                "vulkanik_dalam": 0,
                "hybrid": 0,
                "low_freq": 0,
                "guguran": 0,
                "hembusan": 0,
                "lainnya": 0,
            }
            for lap in chosen_laps:
                q_lines = ((lap.get("gempa") or {}).get("deskripsi")) or []
                if isinstance(q_lines, str):
                    q_lines = [q_lines]
                for line in q_lines:
                    clean_line = _strip_html(str(line))
                    m_q = re.search(
                        r"(\d+)\s*kali\s*gempa\s*([^\d]+?)(?:\s+dengan|\s+amplitudo|,|$)",
                        clean_line,
                        flags=re.I,
                    )
                    if m_q:
                        bucket = _classify_quake_line_into_bucket(m_q.group(2))
                        counts[bucket] += int(m_q.group(1))
            series.append(DailyQuakePoint(date=tgl, **counts))
        return series[-days:]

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
            clean_magma_author,
            compass_label_16_from_deg,
            extract_wind_direction,
            extract_wind_speed,
        )
        from app.sources.weather import get_summit_wind

        key = volcano_id.replace("-", " ").strip().lower()
        code = MAGMA_VOLCANO_CODES.get(key) or MAGMA_VOLCANO_CODES.get(volcano_id.lower()) or volcano_id[:3].upper()
        var_res = await self.get_volcano_var(code)
        if not var_res.get("ok"):
            return FetchResult(ok=False, error_message=str(var_res.get("error") or "Gagal mengambil VAR API v2"))

        raw = var_res.get("data") or {}
        arr_raw = raw.get("data") if isinstance(raw, dict) else raw
        if not isinstance(arr_raw, list) or not arr_raw:
            return FetchResult(ok=False, error_message=f"Data VAR kosong untuk kode {code}.")

        # Urutkan laporan berdasarkan noticenumber terbaru agar laporan_terakhir benar-benar paling baru
        arr = sorted(
            [x for x in arr_raw if isinstance(x, dict)],
            key=lambda x: str((x.get("laporan_terakhir") or {}).get("noticenumber") or ""),
            reverse=True,
        )
        item = arr[0]
        ga = item.get("gunung_api") or {}
        lap = item.get("laporan_terakhir") or {}
        vis = lap.get("visual") or {}
        klim = lap.get("klimatologi") or {}
        gempa = lap.get("gempa") or {}

        coords_obj = ga.get("koordinat") or {}
        lat_v = float(coords_obj["latitude"]) if isinstance(coords_obj.get("latitude"), (int, float)) else None
        lon_v = float(coords_obj["longitude"]) if isinstance(coords_obj.get("longitude"), (int, float)) else None
        tz_label, _ = _tz_from_lon(lon_v)

        level = int(ga.get("status") or 1)
        level = max(1, min(4, level))
        level_label = LEVEL_LABELS.get(level, "Normal")
        name_raw = str(ga.get("nama") or volcano_id.title())
        volcano_name = name_raw if name_raw.lower().startswith("gunung ") else f"Gunung {name_raw}"
        elevation_m = int(float(ga.get("elevation") or 2968))

        klim_text = _strip_html(str(klim.get("deskripsi") or ""))
        vis_text = _strip_html(str(vis.get("deskripsi") or ""))
        vis_other = _strip_html(str(vis.get("lainnya") or ""))
        rek_text = _strip_html(str(lap.get("rekomendasi") or ""))

        pvmbg_deg, _ = extract_wind_direction(klim_text or vis_text)
        wind_speed_lbl, _ = extract_wind_speed(klim_text)

        wx_data = (
            await get_summit_wind(lat_v, lon_v, elevation_m)
            if (lat_v is not None and lon_v is not None)
            else None
        )
        if wx_data and "toward_deg" in wx_data:
            wind_deg = int(wx_data["toward_deg"])
            wind_label = compass_label_16_from_deg(wind_deg)
            wind_kmh: Optional[float] = float(wx_data["speed_kmh"])
            wind_source = f"Model Open-Meteo {wx_data['level_label']}"
            wind_model_time = str(wx_data["model_time"])
            wind_attribution = str(wx_data["attribution"])
        else:
            wind_deg = pvmbg_deg
            wind_label = compass_label_16_from_deg(wind_deg)
            wind_kmh = None
            wind_source = "Teks laporan PVMBG"
            wind_model_time = ""
            wind_attribution = "Arah angin dari teks resmi PVMBG (kecepatan numerik tidak dipublikasikan PVMBG)"

        temp_m = re.search(r"suhu udara(?:\s+sekitar)?\s*([0-9.,-]+\s*°?\s*C)", klim_text, flags=re.I)
        hum_m = re.search(r"kelembaban\s*([0-9.,%-]+)", klim_text, flags=re.I)
        press_m = re.search(r"tekanan udara\s*([0-9.,-]+\s*mmHg)", klim_text, flags=re.I)
        lava_m = re.search(r"(\d+)\s*kali\s*guguran lava.*?jarak luncur(?:\s+maksimum)?\s*([\d.,]+)\s*meter", vis_other, flags=re.I)

        quake_lines = gempa.get("deskripsi") or []
        if isinstance(quake_lines, str):
            quake_lines = [quake_lines]

        breakdown: list[QuakeTypeStat] = []
        total_quakes = 0
        max_amp = 0.0
        dominant_event = "Tidak ada kegempaan menonjol"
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
            amin = float(amp_m.group(1)) if amp_m else 0.0
            amax = float(amp_m.group(2) or amp_m.group(1)) if amp_m else amin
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

        coords_label = (
            f"{abs(float(lat_v)):.3f}° {'LS' if float(lat_v) < 0 else 'LU'}, {abs(float(lon_v)):.3f}° BT"
            if lat_v is not None and lon_v is not None
            else str(ga.get("deskripsi") or "")[:90]
        )

        notice_num = str(lap.get("noticenumber") or "")
        period_date = str(lap.get("tanggal") or "")
        _, period_end_dt, period_human = _parse_notice_period(notice_num, tz_label)
        full_period_label = f"{period_human} (No. {notice_num})" if notice_num else period_human

        # Gabungkan VONA terbaru bila cocok dengan kode gunung
        vona_color: Optional[str] = None  # hanya dari VONA resmi, tidak ditebak dari level
        vona_summary = f"Belum ada VONA terbaru untuk {volcano_name} di MAGMA."
        vona_issued = ""
        vona_res = await self.get_latest_vona()
        if vona_res.get("ok") and isinstance(vona_res.get("data"), dict):
            v_data = (vona_res["data"].get("data") or vona_res["data"]) if isinstance(vona_res["data"], dict) else {}
            if isinstance(v_data, dict) and str(v_data.get("code_id") or "").upper() == code:
                cu = str(v_data.get("cu_code") or "").upper()
                if cu in ("GREEN", "YELLOW", "ORANGE", "RED"):
                    vona_color = cu
                vona_issued = str(v_data.get("issued") or vona_issued)
                vona_summary = (
                    f"{volcano_name} ({v_data.get('noticenumber', '')}): "
                    f"{v_data.get('volcanic_act_summ') or f'VONA {vona_color or cu} diterbitkan {vona_issued}'}"
                )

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

        # Cari foto resmi terbaru yang benar-benar bisa dimuat (status 200 image/*) + simpan caption periode foto tsb
        chosen_raw_photo = ""
        chosen_photo_caption = ""
        for cand_item in arr[:8]:
            if not isinstance(cand_item, dict):
                continue
            cand_lap = cand_item.get("laporan_terakhir") or {}
            cand_foto = str(((cand_lap.get("visual") or {}).get("foto")) or "").strip()
            if cand_foto and await self.validate_image_url(cand_foto):
                chosen_raw_photo = cand_foto
                cand_notice = str(cand_lap.get("noticenumber") or "")
                _, _, cand_period_lbl = _parse_notice_period(cand_notice, tz_label)
                chosen_photo_caption = f"Foto laporan {cand_period_lbl}"
                break
        if not chosen_raw_photo:
            vis_gal = await self.get_volcano_visuals(code)
            gal_items = vis_gal.get("items") or []
            if gal_items:
                chosen_photo_url = str(gal_items[0].get("image_url") or "")
                cap_iso = str(gal_items[0].get("captured_at") or "")
                cap_dt = _parse_iso_or_local(cap_iso)
                cap_loc = cap_dt.astimezone(_tz_from_label(tz_label)).strftime(f"%d %b %Y %H:%M {tz_label}") if cap_dt else cap_iso
                chosen_photo_caption = f"Kamera {gal_items[0].get('station', 'Pos')} • diambil {cap_loc}"
            else:
                chosen_photo_url = ""
        else:
            chosen_photo_url = _to_proxy_url(chosen_raw_photo)

        real_history = await self.get_var_history(code, days=14, fallback_arr=arr)

        seismo = SeismographReading(
            amplitude_mm=round(max_amp, 1),
            frequency_hz=0.0,
            quake_count_6h=total_quakes,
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
                visual_photo_url=chosen_photo_url,
                visual_photo_caption=chosen_photo_caption,
                volcano_coords_label=coords_label,
                elevation_m=elevation_m,
            ),
            climatology=ClimatologyInfo(
                weather=klim_text.split(",")[0][:60] if klim_text else "Tidak dilaporkan PVMBG",
                wind_speed_label=wind_speed_lbl,
                wind_speed_kmh=wind_kmh,
                wind_direction_label=wind_label,
                official_wind_text=klim_text or "Tidak ada kalimat klimatologi pada laporan ini.",
                wind_source=wind_source,
                wind_model_time=wind_model_time,
                wind_attribution=wind_attribution,
                temp_c=temp_m.group(1) if temp_m else "Tidak dilaporkan PVMBG",
                humidity_pct=hum_m.group(1) if hum_m else "Tidak dilaporkan PVMBG",
                pressure_mmhg=press_m.group(1) if press_m else "Tidak dilaporkan PVMBG",
                period_label=full_period_label,
                author=clean_magma_author(str(lap.get("dibuat_oleh") or "Petugas Pos PVMBG")),
                visual_observation=" ".join(p for p in (vis_text, vis_other) if p) or "Pengamatan visual rutin PVMBG.",
            ),
            quake_breakdown=breakdown,
            quake_history_series=real_history,
        )

        observed_dt = period_end_dt.astimezone(timezone.utc)
        obs = SourceObservation(
            volcano_id=volcano_id,
            volcano_name=volcano_name,
            mode=DataMode.LIVE,
            report_id=f"MAGMA-V2-{code}-{notice_num or utc_now().strftime('%Y%m%d%H%M')}",
            level=level,
            observed_at=observed_dt,
            activity_summary=rek_text or vis_text or f"Laporan resmi {volcano_name} (Level {level}).",
            wind_status=f"Angin {wind_speed_lbl.lower()} menuju {wind_label.lower()}.",
            ash_impact_status=vis_other or "Pantau arah angin dari puncak.",
            parameter_set=param,
            seismograph=seismo,
            raw_source="https://vsi.esdm.go.id/data/api/v2/volcano/var",
        )
        return FetchResult(ok=True, observation=obs)


magma_v2_client = MagmaOpenApiV2Client()
