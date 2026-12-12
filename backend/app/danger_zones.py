"""Zona bahaya dari teks rekomendasi resmi PVMBG (laporan VAR).

Mengubah kalimat seperti "sektor selatan-barat daya ... sejauh maksimal 7 km" dan "radius 3 km dari puncak"
menjadi angka + arah, supaya aplikasi bisa membandingkannya dengan lokasi warga (dihitung di perangkat).
Hanya membaca angka yang memang ditulis PVMBG; bila tidak ada, tidak menebak.
"""

from __future__ import annotations

import re
from typing import Optional

from pydantic import BaseModel

# Urutan penting: kata majemuk dulu agar "barat" tidak tertangkap di dalam "barat daya".
_DIRECTIONS: list[tuple[str, float]] = [
    ("barat laut", 315.0),
    ("barat daya", 225.0),
    ("timur laut", 45.0),
    ("tenggara", 135.0),
    ("utara", 0.0),
    ("selatan", 180.0),
    ("timur", 90.0),
    ("barat", 270.0),
]
_DIR_RE = "|".join(d for d, _ in _DIRECTIONS)
_DIR_DEG = dict(_DIRECTIONS)
_HALF = 22.5  # setengah lebar satu arah mata angin (8 arah)

_NUM = r"(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?|\d+(?:\.\d+)?)"
_DIST_RE = re.compile(_NUM + r"\s*(km|kilometer|m|meter)\b", re.I)
_RADIUS_RE = re.compile(r"radius\s+" + _NUM + r"\s*(km|kilometer|m|meter)\b", re.I)
_SECTOR_RE = re.compile(
    r"sektor\s+((?:" + _DIR_RE + r")(?:\s*(?:-|–|sampai|hingga|dan|serta|,)\s*(?:" + _DIR_RE + r"))*)",
    re.I,
)
_RIVER_RE = re.compile(
    r"\b(Sungai|Kali|Besuk)\s+([A-Z][\w/]+(?:\s*,\s*[A-Z][\w/]+)*(?:\s+dan\s+(?:Sungai\s+|Kali\s+|Besuk\s+)?[A-Z][\w/]+)?)"
)
# Jarak yang bukan dari puncak: sempadan sungai ("500 meter dari tepi sungai").
_NOT_FROM_SUMMIT_RE = re.compile(r"dari\s+tepi|sempadan", re.I)


class DangerSector(BaseModel):
    label: str
    arcs: list[tuple[float, float]]  # busur searah jarum jam [mulai, akhir] dalam derajat dari utara
    km: float
    rivers: list[str]
    sentence: str


class DangerZones(BaseModel):
    radius_km: Optional[float] = None
    radius_sentence: str = ""
    sectors: list[DangerSector] = []
    crater_only: bool = False
    max_km: Optional[float] = None


def _to_km(num: str, unit: str) -> float:
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", num):
        val = float(num.replace(".", ""))
    else:
        val = float(num.replace(",", "."))
    return val / 1000.0 if unit.lower() in ("m", "meter") else val


def _sentences(text: str) -> list[str]:
    # Pisah di titik akhir kalimat; "G. Ili" tidak terpisah karena huruf sebelum titik kapital.
    parts = re.split(r"(?<=[a-z0-9\)])\.\s+|\n+", text)
    return [p.strip() for p in parts if p.strip()]


def _arcs(phrase: str) -> list[tuple[float, float]]:
    low = phrase.lower()
    dirs = [m.group(0) for m in re.finditer(_DIR_RE, low)]
    if not dirs:
        return []
    if len(dirs) == 2 and re.search(r"(?:-|–|sampai|hingga)", low):
        a, b = _DIR_DEG[dirs[0]], _DIR_DEG[dirs[1]]
        span = (b - a) % 360.0
        if span > 180.0:  # ambil jalur terpendek dari a ke b
            a, b = b, a
        return [((a - _HALF) % 360.0, (b + _HALF) % 360.0)]
    return [((_DIR_DEG[d] - _HALF) % 360.0, (_DIR_DEG[d] + _HALF) % 360.0) for d in dirs]


def _rivers(sentence: str) -> list[str]:
    out: list[str] = []
    for m in _RIVER_RE.finditer(sentence):
        kind = m.group(1)
        for name in re.split(r"\s*,\s*|\s+dan\s+", m.group(2)):
            name = re.sub(r"^(Sungai|Kali|Besuk)\s+", "", name).strip()
            if name:
                label = f"{kind} {name}"
                if label not in out:
                    out.append(label)
    return out


def parse_danger_zones(text: str) -> Optional[DangerZones]:
    clean = re.sub(r"<[^>]+>", " ", text or "")
    clean = re.sub(r"[ \t]+", " ", clean).strip()
    if not clean:
        return None

    zones = DangerZones()
    for sent in _sentences(clean):
        radius_spans: list[tuple[int, int]] = []
        for m in _RADIUS_RE.finditer(sent):
            km = _to_km(m.group(1), m.group(2))
            radius_spans.append(m.span())
            if zones.radius_km is None or km > zones.radius_km:
                zones.radius_km = km
                zones.radius_sentence = sent

        secs = list(_SECTOR_RE.finditer(sent))
        for i, sec in enumerate(secs):
            # Satu kalimat bisa memuat beberapa sektor: tiap sektor memiliki teks sampai sektor berikutnya.
            seg_start = 0 if i == 0 else sec.start()
            seg_end = secs[i + 1].start() if i + 1 < len(secs) else len(sent)
            seg = sent[seg_start:seg_end]
            dists = [
                _to_km(m.group(1), m.group(2))
                for m in _DIST_RE.finditer(sent, seg_start, seg_end)
                if not any(s <= m.start() < e for s, e in radius_spans)
                and not _NOT_FROM_SUMMIT_RE.search(sent[m.end(): m.end() + 20])
            ]
            arcs = _arcs(sec.group(1))
            if not dists or not arcs:
                continue  # sektor tanpa jarak = imbauan waspada, bukan batas jarak
            label = re.sub(r"\s*-\s*", "–", sec.group(1).lower())
            zones.sectors.append(
                DangerSector(label=label, arcs=arcs, km=max(dists), rivers=_rivers(seg), sentence=sent)
            )

    if zones.radius_km is None and not zones.sectors:
        # Harus berupa larangan ("tidak ... kawah"), bukan deskripsi visual seperti "Asap kawah nihil".
        if any(re.search(r"\b(tidak|jangan|dilarang)\b.*\bkawah\b", x, re.I) for x in _sentences(clean)):
            zones.crater_only = True
            return zones
        return None
    kms = [s.km for s in zones.sectors] + ([zones.radius_km] if zones.radius_km is not None else [])
    zones.max_km = max(kms)
    return zones
