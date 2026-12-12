"""Tren kegempaan harian dari laporan VAR PVMBG: 3 hari terakhir dibanding hari-hari sebelumnya.

Olahan Magnovac, bukan status resmi. Tidak mengubah level dan tidak memicu alert atau sirene.
Hari tanpa laporan lengkap tidak ada di deret (bukan dianggap nol), jadi rata-rata dihitung per hari laporan.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

MIN_REPORT_DAYS = 7
RECENT_DAYS = 3
RISE_RATIO = 2.0
MIN_DIFF_PER_DAY = 3.0

# Jenis gempa yang berkaitan langsung dengan aktivitas gunung (tektonik tidak dihitung).
VOLCANIC_CATEGORIES: list[tuple[str, str, str]] = [
    ("vulkanik_dalam", "Gempa vulkanik dalam", "Batuan retak karena tekanan magma di kedalaman."),
    ("vulkanik_dangkal", "Gempa vulkanik dangkal", "Aktivitas magma di kedalaman dangkal, dekat permukaan."),
    ("low_freq", "Gempa frekuensi rendah", "Pergerakan fluida (magma atau gas) di saluran gunung."),
    ("hybrid", "Gempa hybrid/fase banyak", "Gabungan retakan batuan dan pergerakan fluida."),
    ("guguran", "Gempa guguran", "Runtuhan material dari kubah lava atau dinding kawah."),
    ("hembusan", "Gempa hembusan", "Pelepasan gas dari kawah."),
]

DISCLAIMER = (
    "Olahan Magnovac dari laporan harian PVMBG (VAR). Bukan status resmi dan tidak mengubah level; "
    "selalu ikuti rekomendasi resmi PVMBG dan arahan BPBD."
)

ACTIONS_RISING = [
    "Siapkan tas siaga: masker, senter, obat pribadi, dokumen penting, dan air minum.",
    "Pastikan seluruh anggota keluarga tahu jalur evakuasi dan titik kumpul terdekat.",
    "Pantau pengumuman resmi PVMBG dan BPBD, lalu ikuti arahan petugas setempat.",
]
ACTIONS_STEADY = [
    "Tetap ikuti rekomendasi resmi PVMBG untuk level saat ini.",
    "Simpan tas siaga di dekat pintu dan kenali jalur evakuasi terdekat.",
]

Direction = Literal["NAIK", "TURUN", "STABIL"]
Status = Literal["MENINGKAT", "STABIL", "MENURUN", "DATA_KURANG"]


class QuakeTrendCategory(BaseModel):
    key: str
    label: str
    meaning: str
    recent_avg: float
    baseline_avg: float
    ratio: Optional[float] = None  # None bila rata-rata pembanding 0
    direction: Direction


class QuakeTrend(BaseModel):
    status: Status
    headline: str
    report_days: int = Field(ge=0)
    recent_dates: list[str] = Field(default_factory=list)
    baseline_from: str = ""
    baseline_to: str = ""
    baseline_days: int = 0
    categories: list[QuakeTrendCategory] = Field(default_factory=list)
    actions: list[str] = Field(default_factory=list)
    disclaimer: str = DISCLAIMER


def _avg(values: list[int]) -> float:
    return sum(values) / len(values) if values else 0.0


def _fmt(x: float) -> str:
    return f"{x:.1f}".replace(".", ",")


def analyze_quake_trend(series: list[Any]) -> QuakeTrend:
    """`series`: titik harian berurutan (atribut `date` + jumlah per jenis gempa), seperti DailyQuakePoint."""
    points = sorted((p for p in series if getattr(p, "date", "")), key=lambda p: p.date)
    if len(points) < MIN_REPORT_DAYS:
        return QuakeTrend(
            status="DATA_KURANG",
            headline=(
                f"Baru ada {len(points)} hari laporan lengkap; tren butuh minimal {MIN_REPORT_DAYS} hari laporan."
            ),
            report_days=len(points),
            actions=ACTIONS_STEADY,
        )

    recent = points[-RECENT_DAYS:]
    baseline = points[:-RECENT_DAYS]
    cats: list[QuakeTrendCategory] = []
    for key, label, meaning in VOLCANIC_CATEGORIES:
        r_avg = _avg([int(getattr(p, key, 0) or 0) for p in recent])
        b_avg = _avg([int(getattr(p, key, 0) or 0) for p in baseline])
        diff = r_avg - b_avg
        if diff >= MIN_DIFF_PER_DAY and r_avg >= RISE_RATIO * b_avg:
            direction: Direction = "NAIK"
        elif -diff >= MIN_DIFF_PER_DAY and r_avg <= b_avg / RISE_RATIO:
            direction = "TURUN"
        else:
            direction = "STABIL"
        if r_avg == 0 and b_avg == 0:
            continue  # jenis gempa ini tidak tercatat sama sekali
        cats.append(
            QuakeTrendCategory(
                key=key,
                label=label,
                meaning=meaning,
                recent_avg=round(r_avg, 1),
                baseline_avg=round(b_avg, 1),
                ratio=round(r_avg / b_avg, 1) if b_avg > 0 else None,
                direction=direction,
            )
        )

    order = {"NAIK": 0, "TURUN": 1, "STABIL": 2}
    cats.sort(key=lambda c: (order[c.direction], -(c.recent_avg - c.baseline_avg)))
    rising = [c for c in cats if c.direction == "NAIK"]
    falling = [c for c in cats if c.direction == "TURUN"]
    n_base = len(baseline)

    if rising:
        top = rising[0]
        change = f"naik {_fmt(top.ratio)}×" if top.ratio is not None else "muncul"
        others = f" dan {len(rising) - 1} jenis gempa lain" if len(rising) > 1 else ""
        status: Status = "MENINGKAT"
        headline = (
            f"{top.label}{others} {change} dalam {RECENT_DAYS} hari laporan terakhir "
            f"(rata-rata {_fmt(top.recent_avg)}/hari, sebelumnya {_fmt(top.baseline_avg)}/hari)."
        )
        actions = ACTIONS_RISING
    elif falling:
        status = "MENURUN"
        headline = (
            f"{falling[0].label} turun dalam {RECENT_DAYS} hari laporan terakhir dibanding {n_base} hari sebelumnya. "
            "Jumlah gempa yang turun belum berarti aman; status resmi tetap berlaku."
        )
        actions = ACTIONS_STEADY
    else:
        status = "STABIL"
        headline = (
            f"Jumlah gempa vulkanik {RECENT_DAYS} hari laporan terakhir masih sebanding dengan {n_base} hari sebelumnya."
        )
        actions = ACTIONS_STEADY

    return QuakeTrend(
        status=status,
        headline=headline,
        report_days=len(points),
        recent_dates=[p.date for p in recent],
        baseline_from=baseline[0].date,
        baseline_to=baseline[-1].date,
        baseline_days=n_base,
        categories=cats,
        actions=actions,
    )
