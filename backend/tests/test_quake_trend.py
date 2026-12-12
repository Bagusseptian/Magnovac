"""Uji tren kegempaan (olahan VAR PVMBG) dan pengambilan riwayat VAR berhalaman."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("APP_ENV", "test")

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.models import DailyQuakePoint, SeismographReading  # noqa: E402
from app.quake_trend import MIN_REPORT_DAYS, analyze_quake_trend  # noqa: E402
from app.sources.magma_v2 import MagmaOpenApiV2Client  # noqa: E402

# Riwayat VAR asli dari MAGMA Open API v2 (diambil 12 Des 2026), sudah melewati parser get_var_history
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "var_history_real_2026-12-11.json").read_text("utf-8"))


def _series(code: str) -> list[DailyQuakePoint]:
    return [DailyQuakePoint(**p) for p in FIXTURE[code]]


def test_real_merapi_and_lewotobi_are_steady():
    mer = analyze_quake_trend(_series("MER"))
    assert mer.status == "STABIL"
    # Merapi: 11 hari laporan lengkap dalam rentang 14 hari; hari yang hilang tidak dihitung sebagai nol
    assert mer.report_days == 11 and mer.baseline_days == 8
    assert mer.recent_dates == ["2026-12-09", "2026-12-10", "2026-12-11"]
    gug = next(c for c in mer.categories if c.key == "guguran")
    assert gug.recent_avg == round((59 + 59 + 87) / 3, 1)
    assert "vulkanik_dalam" not in {c.key for c in mer.categories}  # 0 di semua hari: tidak ditampilkan

    lew = analyze_quake_trend(_series("LEW"))
    assert lew.status == "STABIL" and lew.report_days == 14


def test_rising_volcanic_quakes_flag_and_actions():
    pts = _series("LEW")
    for p in pts[-3:]:
        p.vulkanik_dangkal = 12  # sebelumnya hampir 0/hari
    t = analyze_quake_trend(pts)
    assert t.status == "MENINGKAT"
    assert t.categories[0].key == "vulkanik_dangkal" and t.categories[0].direction == "NAIK"
    assert "Gempa vulkanik dangkal" in t.headline and "12,0/hari" in t.headline
    assert any("tas siaga" in a for a in t.actions)
    assert "Bukan status resmi" in t.disclaimer


def test_small_noise_is_not_called_rising():
    pts = _series("MER")
    for p in pts[-3:]:
        p.low_freq = 2  # dari ±0/hari ke 2/hari: di bawah ambang selisih 3/hari
    assert analyze_quake_trend(pts).status == "STABIL"


def test_falling_says_not_automatically_safe():
    pts = _series("LEW")
    for p in pts[-3:]:
        p.hembusan = 5
        p.guguran = 5
    t = analyze_quake_trend(pts)
    assert t.status == "MENURUN"
    assert "belum berarti aman" in t.headline


def test_too_few_report_days():
    t = analyze_quake_trend(_series("MER")[: MIN_REPORT_DAYS - 1])
    assert t.status == "DATA_KURANG" and t.categories == []
    assert SeismographReading(quake_history_series=[]).quake_trend is None
    # Trend ikut tersimpan & dihitung ulang saat dibaca dari JSON
    seis = SeismographReading(quake_history_series=_series("MER"))
    again = SeismographReading.model_validate_json(seis.model_dump_json())
    assert again.quake_trend is not None and again.quake_trend.status == "STABIL"


def _lap(notice: str, guguran: int) -> dict:
    return {"laporan_terakhir": {"tanggal": f"{notice[:4]}-{notice[4:6]}-{notice[6:8]}", "noticenumber": notice,
                                 "gempa": {"deskripsi": [f"{guguran} kali gempa Guguran dengan amplitudo 3-20 mm"]}}}


def test_var_history_follows_laravel_pages_and_skips_incomplete_days(monkeypatch):
    # Halaman 1: hari ini belum lengkap (2 periode) + 1 hari penuh; halaman 2: 1 hari penuh + 1 hari terpotong
    page1 = [_lap("202612120600", 9), _lap("202612120000", 9)] + [_lap(f"20261211{h}", 10) for h in ("1800", "1200", "0600", "0000")]
    # Halaman 2 bergeser: laporan 11 Des 00.00 muncul lagi (tidak boleh terjumlah dua kali)
    page2 = [_lap("202612110000", 10)] + [_lap(f"20261210{h}", 20) for h in ("1800", "1200", "0600", "0000")] + [
        _lap("202612091800", 7)
    ]
    pages = {1: page1, 2: page2}
    asked: list[int] = []

    async def fake_fetch(self, cache_key, path, ttl_seconds=120, params=None, require_auth=True):
        pg = int(params["page"])
        asked.append(pg)
        return {"ok": True, "data": {"data": pages[pg], "current_page": pg, "last_page": 2}}

    monkeypatch.setattr(MagmaOpenApiV2Client, "fetch_cached_json", fake_fetch)
    series = asyncio.run(MagmaOpenApiV2Client().get_var_history("MER", days=14))
    assert asked == [1, 2]
    assert [(p.date, p.guguran) for p in series] == [("2026-12-10", 80), ("2026-12-11", 40)]
