import json
from pathlib import Path

from app.danger_zones import parse_danger_zones

# Teks rekomendasi asli laporan VAR PVMBG (diambil dari MAGMA, 11–12 Des 2026).
REAL = json.loads(
    (Path(__file__).parent / "fixtures" / "var_rekomendasi_real_2026-12-12.json").read_text(encoding="utf-8")
)


def _inside(arcs, deg):
    for a, b in arcs:
        if (a <= deg <= b) if a <= b else (deg >= a or deg <= b):
            return True
    return False


def test_merapi_radius_and_two_sectors():
    z = parse_danger_zones(REAL["MER"]["rekomendasi"])
    assert z.radius_km == 3.0
    by_label = {s.label: s for s in z.sectors}
    sw = by_label["selatan–barat daya"]
    assert sw.km == 7.0
    assert sw.rivers == ["Sungai Boyong", "Sungai Bedog", "Sungai Krasak", "Sungai Bebeng"]
    assert _inside(sw.arcs, 180) and _inside(sw.arcs, 225) and not _inside(sw.arcs, 270)
    se = by_label["tenggara"]
    assert se.km == 5.0 and se.rivers == ["Sungai Woro", "Sungai Gendol"]
    assert z.max_km == 7.0


def test_semeru_sector_ignores_riverbank_buffer_and_extension():
    z = parse_danger_zones(REAL["SMR"]["rekomendasi"])
    assert z.radius_km == 5.0
    assert len(z.sectors) == 1
    s = z.sectors[0]
    assert s.label == "tenggara" and s.km == 13.0 and s.rivers == ["Besuk Kobokan"]
    assert z.max_km == 13.0


def test_lewotolok_general_radius_plus_sector():
    z = parse_danger_zones(REAL["LEW"]["rekomendasi"])
    assert z.radius_km == 2.0
    assert len(z.sectors) == 1  # sektor tanpa jarak (imbauan waspada) tidak dijadikan batas
    s = z.sectors[0]
    assert s.km == 3.0 and _inside(s.arcs, 180) and _inside(s.arcs, 135) and not _inside(s.arcs, 90)


def test_sundoro_meters_become_km():
    z = parse_danger_zones(REAL["SUN"]["rekomendasi"])
    assert z.radius_km == 0.25 and not z.sectors


def test_crater_only_texts():
    for code in ("TPR", "SBG"):
        z = parse_danger_zones(REAL[code]["rekomendasi"])
        assert z.crater_only and z.radius_km is None and z.max_km is None


def test_compound_directions_and_thousands():
    z = parse_danger_zones("Tidak beraktivitas di sektor barat laut sejauh 1.500 meter dari puncak.")
    s = z.sectors[0]
    assert s.label == "barat laut" and s.km == 1.5
    assert _inside(s.arcs, 315) and not _inside(s.arcs, 270 - 30)


def test_empty_or_unrelated_text():
    assert parse_danger_zones("") is None
    assert parse_danger_zones("Ikuti arahan BPBD setempat.") is None
    # Deskripsi visual (teks pengganti saat rekomendasi kosong) bukan larangan kawah.
    assert parse_danger_zones("Gunung api terlihat jelas. Asap kawah nihil.") is None


def test_dashboard_live_only_trusts_text_from_fetched_var():
    from fastapi.testclient import TestClient

    import app.main as main_mod
    from app.models import DashboardPayload

    with TestClient(main_mod.app) as client:
        d = client.get("/api/dashboard").json()
    rec = "Tidak beraktivitas dalam radius 5 km dari puncak."
    lvl = d["current_state"]["confirmed_level"]
    for z in d["parameter_set"]["hazard_zones"]:
        if z["level"] == lvl:
            z["recommendation"] = rec

    # Live, tapi teks level aktif bukan dari laporan VAR yang diambil (mis. data contoh bawaan): tidak dipakai.
    d["active_mode"], d["current_state"]["activity_summary"] = "LIVE", "Laporan VAR lain"
    p = DashboardPayload.model_validate(d)
    assert p.danger_zones is None and p.official_recommendation == ""

    d["current_state"]["activity_summary"] = rec
    p = DashboardPayload.model_validate(d)
    assert p.danger_zones.radius_km == 5.0 and p.official_recommendation == rec

    # Simulasi: teks skenario dipakai (frontend memberi label latihan).
    d["active_mode"], d["current_state"]["activity_summary"] = "SIMULATION", "apa saja"
    assert DashboardPayload.model_validate(d).danger_zones.radius_km == 5.0


def test_two_sectors_in_one_sentence_stay_separate():
    z = parse_danger_zones(
        "Potensi bahaya pada sektor selatan-barat daya meliputi Sungai Boyong dan Sungai Krasak sejauh maksimal 7 km, "
        "serta sektor tenggara meliputi Sungai Gendol sejauh 5 km."
    )
    by_label = {s.label: (s.km, s.rivers) for s in z.sectors}
    assert by_label == {
        "selatan–barat daya": (7.0, ["Sungai Boyong", "Sungai Krasak"]),
        "tenggara": (5.0, ["Sungai Gendol"]),
    }


def test_report_endpoint_ignores_seed_text_when_var_has_no_recommendation(monkeypatch):
    import asyncio
    from datetime import datetime, timezone
    from types import SimpleNamespace

    import app.main as main_mod

    seed = "Warga menjauhi radius 3 km dari puncak."  # data contoh bawaan, bukan teks PVMBG
    obs = SimpleNamespace(
        level=2,
        report_id="TEST-1",
        observed_at=datetime(2026, 12, 13, tzinfo=timezone.utc),
        activity_summary="Gunung api terlihat jelas. Asap kawah nihil.",  # rekomendasi VAR kosong -> teks visual
        seismograph=None,
        parameter_set=SimpleNamespace(
            volcano_name="Gunung Uji",
            level_label="Waspada",
            wind_direction_deg=90,
            wind_direction_label="Timur",
            hazard_zones=[SimpleNamespace(level=2, recommendation=seed)],
        ),
    )

    async def fake_fetch(_name):
        return SimpleNamespace(ok=True, observation=obs, error_message=None)

    monkeypatch.setattr(main_mod.magma_v2_client, "has_credentials", lambda: True)
    monkeypatch.setattr(main_mod.magma_v2_client, "fetch_volcano_observation", fake_fetch)
    main_mod._volcano_report_cache.pop("gunung-uji", None)
    payload = asyncio.run(main_mod.get_volcano_live_report("gunung-uji"))
    main_mod._volcano_report_cache.pop("gunung-uji", None)
    assert payload["official_recommendation"] == ""
    assert payload["danger_zones"] is None
