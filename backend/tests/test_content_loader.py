from pathlib import Path

from app.content_loader import ContentLoader

CONTENT_DIR = Path(__file__).resolve().parents[1] / "data" / "content"


def test_single_bundle_for_everyone() -> None:
    bundle = ContentLoader(CONTENT_DIR).get_bundle()
    assert "profile" not in bundle
    for phase in ("sebelum", "saat", "sesudah"):
        assert bundle["edukasi"][phase], phase
    assert bundle["impacts"] and bundle["agri"]
    assert len(bundle["evakuasi"]["checklist"]) >= 5
    for scenario in bundle["evacuation_scenarios"]:
        assert isinstance(scenario["steps"], list) and scenario["steps"]
    ids = [q["id"] for q in bundle["kuis"]]
    assert ids and len(ids) == len(set(ids))
