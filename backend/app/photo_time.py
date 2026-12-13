"""Jam pengambilan foto pengamatan PVMBG, dibaca dari cap waktu yang tercetak di gambar (OCR Tesseract).

MAGMA tidak mengirim jam pengambilan foto sebagai data; nama file hanya memuat jam laporan.
Bila Tesseract tidak terpasang atau cap waktu tidak terbaca, hasilnya None (tidak ditebak).
"""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import subprocess
from datetime import datetime
from typing import Optional

_STAMP = re.compile(r"(20\d{2})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?")
_cache: dict[str, Optional[str]] = {}


def _tesseract() -> Optional[str]:
    found = shutil.which("tesseract")
    win = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
    return found or (win if os.path.exists(win) else None)


def parse_stamp(text: str) -> Optional[str]:
    """Cap waktu pertama yang valid, mis. '2026-12-13 00:50:01' -> '2026-12-13T00:50:01'."""
    for m in _STAMP.finditer(text or ""):
        y, mo, d, h, mi, s = m.groups()
        try:
            return datetime(int(y), int(mo), int(d), int(h), int(mi), int(s or 0)).isoformat()
        except ValueError:
            continue
    return None


def read_stamp(image: bytes) -> Optional[str]:
    exe = _tesseract()
    if not exe or not image:
        return None
    try:
        out = subprocess.run(
            [exe, "stdin", "stdout", "--psm", "11"], input=image, capture_output=True, timeout=20
        ).stdout.decode("utf-8", "ignore")
    except (OSError, subprocess.SubprocessError):
        return None
    return parse_stamp(out)


async def photo_taken_at(url: str, image: bytes) -> Optional[str]:
    if url not in _cache:
        if len(_cache) > 64:
            _cache.clear()
        _cache[url] = await asyncio.to_thread(read_stamp, image)
    return _cache[url]
