from pathlib import Path

import pytest

from app.photo_time import _tesseract, parse_stamp, read_stamp


def test_parse_stamp():
    assert parse_stamp("noise 2026-12-13 00:50:01 x") == "2026-12-13T00:50:01"
    assert parse_stamp("2026-13-40 99:99") is None
    assert parse_stamp("") is None


@pytest.mark.skipif(_tesseract() is None, reason="Tesseract tidak terpasang")
def test_reads_stamp_from_real_merapi_photo():
    img = Path(__file__).parent / "fixtures" / "merapi_babadan_20261213_0050.jpg"
    assert read_stamp(img.read_bytes()) == "2026-12-13T00:50:01"
