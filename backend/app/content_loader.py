from __future__ import annotations

import json
from pathlib import Path
from typing import Any


class ContentLoader:
    """Memuat konten terstruktur (anak, dewasa, disabilitas) dari berkas JSON."""

    def __init__(self, content_dir: Path) -> None:
        self.content_dir = content_dir

    def _read_json(self, filename: str) -> dict[str, Any]:
        path = self.content_dir / filename
        if not path.exists():
            return {}
        return json.loads(path.read_text(encoding="utf-8"))

    def get_bundle(self, profile: str) -> dict[str, Any]:
        valid_profile = profile if profile in ("anak", "dewasa", "disabilitas") else "dewasa"
        edukasi = self._read_json("edukasi.json")
        evakuasi = self._read_json("evakuasi.json")
        kuis = self._read_json("kuis.json")

        return {
            "profile": valid_profile,
            "edukasi": edukasi.get("profiles", {}).get(valid_profile, {}),
            "impacts": edukasi.get("impacts", {}).get(valid_profile, {}),
            "agri": edukasi.get("agri", {}).get(valid_profile, {}),
            "videos": edukasi.get("videos", []),
            "sources": edukasi.get("sources", []),
            "evakuasi": evakuasi.get("profiles", {}).get(valid_profile, {}),
            "evacuation_scenarios": evakuasi.get("scenarios", []),
            "kuis": kuis.get("profiles", {}).get(valid_profile, []),
        }
