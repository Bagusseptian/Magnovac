from __future__ import annotations

import json
from pathlib import Path
from typing import Any


class ContentLoader:
    """Memuat konten edukasi, evakuasi, dan kuis (satu versi untuk semua pengguna) dari berkas JSON."""

    def __init__(self, content_dir: Path) -> None:
        self.content_dir = content_dir

    def _read_json(self, filename: str) -> dict[str, Any]:
        path = self.content_dir / filename
        if not path.exists():
            return {}
        return json.loads(path.read_text(encoding="utf-8"))

    def get_bundle(self) -> dict[str, Any]:
        edukasi = self._read_json("edukasi.json")
        evakuasi = self._read_json("evakuasi.json")
        kuis = self._read_json("kuis.json")

        return {
            "edukasi": edukasi.get("phases", {}),
            "impacts": edukasi.get("impacts", {}),
            "agri": edukasi.get("agri", {}),
            "videos": edukasi.get("videos", []),
            "sources": edukasi.get("sources", []),
            "evakuasi": {"checklist": evakuasi.get("checklist", [])},
            "evacuation_scenarios": evakuasi.get("scenarios", []),
            "kuis": kuis.get("questions", []),
        }
