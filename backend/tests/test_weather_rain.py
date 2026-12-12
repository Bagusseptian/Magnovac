from datetime import datetime

from app.sources.weather import WIB_TZ, summarize_rain


def test_rain_summary_next_24h_only():
    now = datetime(2026, 12, 13, 12, 30, tzinfo=WIB_TZ)
    times = [f"2026-12-13T{h:02d}:00" for h in range(24)] + [f"2026-12-14T{h:02d}:00" for h in range(24)]
    precip = [0.0] * 48
    precip[3] = 50.0      # 03:00 hari ini: sudah lewat, tidak dihitung
    precip[15] = 2.0      # 15:00: hujan pertama
    precip[16] = 14.5     # 16:00: paling deras
    precip[40] = 30.0     # besok 16:00: di luar 24 jam
    r = summarize_rain(times, precip, now)
    assert r["total_24h_mm"] == 16.5
    assert r["max_hour_mm"] == 14.5 and r["max_hour_time"] == "2026-12-13T16:00"
    assert r["first_rain_time"] == "2026-12-13T15:00"


def test_rain_summary_dry_and_missing():
    now = datetime(2026, 12, 13, 8, 0, tzinfo=WIB_TZ)
    times = [f"2026-12-13T{h:02d}:00" for h in range(24)]
    r = summarize_rain(times, [0.0] * 24, now)
    assert r["total_24h_mm"] == 0 and r["max_hour_time"] == "" and r["first_rain_time"] == ""
    assert summarize_rain([], [], now) is None
    assert summarize_rain(times, [None] * 24, now) is None
