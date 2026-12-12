from pathlib import Path

from app.sources.magma_v2 import is_magma_placeholder_image

FIX = Path(__file__).parent / "fixtures"


def test_magma_placeholder_is_not_a_recording():
    # Gambar asli dari MAGMA (stasiun TPUP, 13 Des 2026): "Data helicorder tidak tersedia".
    assert is_magma_placeholder_image((FIX / "helicorder_placeholder_magma.png").read_bytes())


def test_real_helicorder_passes():
    # Rekaman asli stasiun TPCR Tangkuban Parahu: tenang, tapi tetap rekaman.
    assert not is_magma_placeholder_image((FIX / "helicorder_real_TPCR_thumb.png").read_bytes())
