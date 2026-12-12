"""Uji jeda minimum ke MAGMA: permintaan serentak antre berjarak 3,2 detik dan data yang sama hanya diambil sekali."""
from __future__ import annotations

import asyncio
import os
import sys
import uuid
from pathlib import Path

os.environ.setdefault("APP_ENV", "test")

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.database import init_db  # noqa: E402
from app.sources import magma_v2  # noqa: E402
from app.sources.magma_v2 import (  # noqa: E402
    MAGMA_MAX_QUEUE_WAIT_SEC,
    MAGMA_MIN_INTERVAL_SEC,
    MagmaOpenApiV2Client,
    MagmaQueueBusy,
)

_real_sleep = asyncio.sleep


def test_concurrent_requests_are_spaced_not_woken_together(monkeypatch):
    slept: list[float] = []

    async def fake_sleep(sec: float) -> None:
        slept.append(sec)

    monkeypatch.setattr(magma_v2.asyncio, "sleep", fake_sleep)
    client = MagmaOpenApiV2Client()

    async def run() -> None:
        await asyncio.gather(*(client._respect_rate_limit() for _ in range(5)))

    asyncio.run(run())
    # Permintaan pertama langsung jalan; 4 sisanya menunggu 3,2 / 6,4 / 9,6 / 12,8 detik
    assert len(slept) == 4
    for i, sec in enumerate(sorted(slept), start=1):
        assert abs(sec - i * MAGMA_MIN_INTERVAL_SEC) < 0.5


def test_same_data_requested_concurrently_hits_magma_once(monkeypatch):
    init_db()
    calls: list[str] = []

    class FakeResponse:
        status_code = 200
        headers = {"content-type": "application/json"}
        text = "{}"

        def json(self):
            return {"data": [1, 2, 3]}

        def raise_for_status(self) -> None:
            return None

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc) -> None:
            return None

        async def get(self, url, params=None):
            calls.append(url)
            await _real_sleep(0.05)
            return FakeResponse()

    async def no_wait(self, max_wait=None) -> None:
        return None

    monkeypatch.setattr(magma_v2.httpx, "AsyncClient", FakeAsyncClient)
    monkeypatch.setattr(MagmaOpenApiV2Client, "_respect_rate_limit", no_wait)
    client = MagmaOpenApiV2Client()
    key = f"test:dedup:{uuid.uuid4().hex[:8]}"

    async def run():
        return await asyncio.gather(
            *(client.fetch_cached_json(key, "/api/uji", ttl_seconds=600, require_auth=False) for _ in range(5))
        )

    results = asyncio.run(run())
    assert len(calls) == 1
    assert all(r["ok"] and r["data"] == {"data": [1, 2, 3]} for r in results)
    assert sum(1 for r in results if r["cached"]) == 4


def test_long_queue_refuses_without_burning_a_slot(monkeypatch):
    async def fake_sleep(sec: float) -> None:
        return None

    monkeypatch.setattr(magma_v2.asyncio, "sleep", fake_sleep)
    client = MagmaOpenApiV2Client()
    # Antrean sudah berisi jatah sampai 20 detik ke depan
    client._last_upstream_call_mono = magma_v2.time.monotonic() + 20
    before = client._last_upstream_call_mono

    async def run() -> None:
        await client._respect_rate_limit(max_wait=MAGMA_MAX_QUEUE_WAIT_SEC)

    try:
        asyncio.run(run())
        raise AssertionError("seharusnya MagmaQueueBusy")
    except MagmaQueueBusy:
        pass
    assert client._last_upstream_call_mono == before
    # Tanpa batas (jalur login) tetap antre seperti biasa
    asyncio.run(client._respect_rate_limit())
    assert client._last_upstream_call_mono > before


def test_busy_queue_serves_last_cache(monkeypatch):
    init_db()
    client = MagmaOpenApiV2Client()
    key = f"test:busy:{uuid.uuid4().hex[:8]}"

    async def ok_wait(self, max_wait=None) -> None:
        return None

    class FakeResponse:
        status_code = 200
        headers = {"content-type": "application/json"}
        text = "{}"

        def json(self):
            return {"data": "lama"}

        def raise_for_status(self) -> None:
            return None

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc) -> None:
            return None

        async def get(self, url, params=None):
            return FakeResponse()

    monkeypatch.setattr(magma_v2.httpx, "AsyncClient", FakeAsyncClient)
    monkeypatch.setattr(MagmaOpenApiV2Client, "_respect_rate_limit", ok_wait)
    first = asyncio.run(client.fetch_cached_json(key, "/api/uji", ttl_seconds=0, require_auth=False))
    assert first["ok"] and not first["cached"]

    async def busy(self, max_wait=None) -> None:
        raise MagmaQueueBusy("penuh")

    monkeypatch.setattr(MagmaOpenApiV2Client, "_respect_rate_limit", busy)
    res = asyncio.run(client.fetch_cached_json(key, "/api/uji", ttl_seconds=0, require_auth=False))
    assert res["ok"] and res["cached"] and res["is_stale"] and res["data"] == {"data": "lama"}

    empty = asyncio.run(client.fetch_cached_json(key + "x", "/api/uji", ttl_seconds=0, require_auth=False))
    assert empty["ok"] is False and "penuh" in empty["error"]
