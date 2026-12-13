from datetime import datetime

from app.sources.weather import WIB_TZ, met_norway_to_wib, summarize_rain


def test_met_norway_converts_utc_to_wib_and_rain():
    body = {"properties": {"timeseries": [
        {"time": "2026-12-13T06:00:00Z", "data": {"instant": {"details": {"wind_from_direction": 90.0, "wind_speed": 5.0}},
                                                   "next_1_hours": {"details": {"precipitation_amount": 0.0}}}},
        {"time": "2026-12-13T07:00:00Z", "data": {"instant": {"details": {"wind_from_direction": 100.0, "wind_speed": 4.0}},
                                                   "next_1_hours": {"details": {"precipitation_amount": 12.5}}}},
        {"time": "2026-12-13T08:00:00Z", "data": {"instant": {"details": {}}}},
    ]}}
    times, precip, wind = met_norway_to_wib(body)
    assert times == ["2026-12-13T13:00", "2026-12-13T14:00", "2026-12-13T15:00"]
    assert precip == [0.0, 12.5, None]
    assert wind[0] == (90.0, 18.0)
    rain = summarize_rain(times, precip, datetime(2026, 12, 13, 13, 0, tzinfo=WIB_TZ))
    assert rain["max_hour_mm"] == 12.5 and rain["max_hour_time"] == "2026-12-13T14:00"
    assert rain["first_rain_time"] == "2026-12-13T14:00"


def test_met_norway_empty_body_is_safe():
    assert met_norway_to_wib({}) == ([], [], [])


def test_wind_speed_none_is_not_printed():
    from app.sources.magma import _kmh

    assert _kmh(None) == "" and _kmh("None") == ""
    assert _kmh(12) == " (±12 km/jam)"
