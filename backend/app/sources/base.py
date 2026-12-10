from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime
from typing import Optional

from pydantic import BaseModel

from app.models import DataMode, ParameterSet, SeismographReading


class SourceObservation(BaseModel):
    """Satu pengamatan terstruktur dari sumber data gunung api."""

    volcano_id: str
    volcano_name: str
    mode: DataMode
    report_id: str
    observed_at: datetime
    level: int
    activity_summary: str
    wind_status: str
    ash_impact_status: str
    agri_warning_active: bool = False
    seismograph: Optional[SeismographReading] = None
    parameter_set: ParameterSet


class FetchResult(BaseModel):
    """Hasil eksekusi pengambilan data yang eksplisit menangani sukses/gagal."""

    ok: bool
    observation: Optional[SourceObservation] = None
    error_message: Optional[str] = None


class VolcanoDataSource(ABC):
    """Antarmuka sumber data gunung api (LIVE atau SIMULASI)."""

    @abstractmethod
    async def fetch_latest(self, volcano_id: str) -> FetchResult:
        """Ambil pengamatan terbaru tanpa melempar pengecualian yang memicu alarm."""
        raise NotImplementedError
