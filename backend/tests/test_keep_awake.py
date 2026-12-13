import asyncio

import httpx

from app import main


def test_keep_awake_ping_hits_own_health(monkeypatch):
    seen = []

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            seen.append(url)

    monkeypatch.setattr(main.httpx, "AsyncClient", FakeClient)
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://contoh.onrender.com/")
    asyncio.run(main.keep_awake_ping())
    assert seen == ["https://contoh.onrender.com/api/health"]

    monkeypatch.delenv("RENDER_EXTERNAL_URL")
    seen.clear()
    asyncio.run(main.keep_awake_ping())
    assert seen == []


def test_keep_awake_ping_swallows_network_error(monkeypatch):
    class Boom:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            raise httpx.ConnectError("down")

    monkeypatch.setattr(main.httpx, "AsyncClient", Boom)
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://contoh.onrender.com")
    asyncio.run(main.keep_awake_ping())
