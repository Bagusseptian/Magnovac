"""Login MAGMA maksimal 1x per jam per kredensial (termasuk yang gagal), menghormati Retry-After, token dipakai ulang."""
from __future__ import annotations

import asyncio
import os
import sys
from datetime import timedelta
from pathlib import Path

os.environ.setdefault("APP_ENV", "test")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx  # noqa: E402

from app.database import SessionLocal, init_db  # noqa: E402
from app.models import MagmaTokenRow, utc_now  # noqa: E402
from app.sources import magma_v2  # noqa: E402
from app.sources.magma_v2 import MagmaOpenApiV2Client  # noqa: E402


class _FakeClient:
    calls: list[str] = []
    status = 200
    headers: dict[str, str] = {}

    def __init__(self, *a, **k):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, params=None):
        _FakeClient.calls.append(url)
        body = {"token": "tok-uji", "type": "Bearer", "expired_at": (utc_now() + timedelta(hours=6)).isoformat()}
        return httpx.Response(_FakeClient.status, json=body, headers=_FakeClient.headers, request=httpx.Request("POST", url))


def _setup(monkeypatch, status=200, headers=None):
    init_db()
    with SessionLocal() as db:
        db.query(MagmaTokenRow).delete()
        db.commit()
    _FakeClient.calls, _FakeClient.status, _FakeClient.headers = [], status, headers or {}
    monkeypatch.setattr(magma_v2.httpx, "AsyncClient", _FakeClient)
    monkeypatch.setattr(MagmaOpenApiV2Client, "has_credentials", lambda self: True)

    async def no_wait(self, max_wait=None):
        return None

    monkeypatch.setattr(MagmaOpenApiV2Client, "_respect_rate_limit", no_wait)


def test_token_reused_and_401_does_not_relogin_within_hour(monkeypatch):
    _setup(monkeypatch)
    c = MagmaOpenApiV2Client()
    assert asyncio.run(c._ensure_bearer_token()) == "tok-uji"
    assert asyncio.run(c._ensure_bearer_token()) == "tok-uji"
    # 401: token ditolak, jangan dipakai lagi, dan jangan login ulang sebelum satu jam.
    assert asyncio.run(c._ensure_bearer_token(force_refresh=True)) is None
    assert asyncio.run(c._ensure_bearer_token()) is None
    assert len(_FakeClient.calls) == 1


def test_failed_login_waits_an_hour_even_after_restart(monkeypatch):
    _setup(monkeypatch, status=500)
    assert asyncio.run(MagmaOpenApiV2Client()._ensure_bearer_token()) is None
    # Server dijalankan ulang (objek klien baru): jadwal login tersimpan di database
    assert asyncio.run(MagmaOpenApiV2Client()._ensure_bearer_token()) is None
    assert len(_FakeClient.calls) == 1
    with SessionLocal() as db:
        gate = magma_v2._as_utc(db.get(MagmaTokenRow, 1).next_login_allowed_at)
    assert gate - utc_now() > timedelta(minutes=59)


def test_retry_after_longer_than_an_hour_is_respected(monkeypatch):
    _setup(monkeypatch, status=429, headers={"Retry-After": "7200"})
    asyncio.run(MagmaOpenApiV2Client()._ensure_bearer_token())
    with SessionLocal() as db:
        gate = magma_v2._as_utc(db.get(MagmaTokenRow, 1).next_login_allowed_at)
    assert gate - utc_now() > timedelta(minutes=119)


def test_login_allowed_again_after_the_hour(monkeypatch):
    _setup(monkeypatch, status=500)
    c = MagmaOpenApiV2Client()
    asyncio.run(c._ensure_bearer_token())
    with SessionLocal() as db:
        row = db.get(MagmaTokenRow, 1)
        row.next_login_allowed_at = utc_now() - timedelta(seconds=1)
        db.commit()
    _FakeClient.status = 200
    assert asyncio.run(c._ensure_bearer_token()) == "tok-uji"
    assert len(_FakeClient.calls) == 2


def test_retry_after_parsing():
    assert magma_v2._retry_after_seconds({"retry-after": "120"}) == 120.0
    assert magma_v2._retry_after_seconds({}) is None
    assert magma_v2._retry_after_seconds({"retry-after": "Wed, 21 Oct 2015 07:28:00 GMT"}) == 0.0


def test_production_waits_an_hour_after_boot_before_first_login(monkeypatch):
    # Render gratis: database kosong lagi tiap deploy, jadi jeda dihitung dari saat proses menyala.
    _setup(monkeypatch)
    s = magma_v2.get_settings()
    monkeypatch.setattr(s, "app_env", "production")
    monkeypatch.setattr(magma_v2, "_PROCESS_STARTED_AT", utc_now() - timedelta(minutes=5))
    c = MagmaOpenApiV2Client()
    assert asyncio.run(c._ensure_bearer_token()) is None
    assert _FakeClient.calls == []
    monkeypatch.setattr(magma_v2, "_PROCESS_STARTED_AT", utc_now() - timedelta(minutes=61))
    assert asyncio.run(c._ensure_bearer_token()) == "tok-uji"
    assert len(_FakeClient.calls) == 1


def test_v1_report_time_is_period_end_not_fetch_time():
    from datetime import datetime, timezone

    from app.sources.magma import report_period_end as f

    photo = "https://magma.esdm.go.id/storage/var/MER/MER202612130000.jpg"
    assert f(photo, "00:00 - 06:00 WIB") == datetime(2026, 12, 12, 23, 0, tzinfo=timezone.utc)  # 06:00 WIB 13 Des
    assert f(photo, "18:00 - 24:00 WIB") == datetime(2026, 12, 12, 17, 0, tzinfo=timezone.utc)  # 24:00 WIB 12 Des
    assert f("https://x/LWK202612120600.jpg", "00:00 - 06:00 WITA") == datetime(2026, 12, 11, 22, 0, tzinfo=timezone.utc)
    assert f(photo, "") is None and f("", "00:00 - 06:00 WIB") is None


def test_token_expiry_in_past_is_not_trusted():
    from datetime import datetime, timezone

    from app.sources.magma_v2 import token_expiry

    now = datetime(2026, 12, 13, 5, 4, tzinfo=timezone.utc)
    # Nilai yang benar-benar dikirim MAGMA saat login pukul 12.04 WIB: sudah lewat.
    assert token_expiry("2026-12-13T00:00:00+00:00", now) == now + timedelta(hours=24)
    assert token_expiry(None, now) == now + timedelta(hours=24)
    future = (now + timedelta(hours=6)).isoformat()
    assert token_expiry(future, now) == now + timedelta(hours=6)
