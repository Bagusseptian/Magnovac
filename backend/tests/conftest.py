"""Dimuat pytest sebelum file tes mana pun.

Semua tes wajib memakai database tes terpisah. Tanpa ini, file tes yang diimpor lebih dulu (urutan
abjad) membuat pengaturan aplikasi ter-cache dengan database pengembangan backend/data/magnovac.db,
sehingga tes menulis alert & konfirmasi warga uji ke data yang dipakai saat demo.
"""

from __future__ import annotations

import os
from pathlib import Path

TEST_DB = Path(__file__).resolve().parent / "test_phase1.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ.setdefault("APP_ENV", "test")
# Tes tidak boleh mengirim notif ke broker sungguhan (mis. broker publik demo Wokwi membunyikan sirene).
os.environ["MQTT_HOST"] = "127.0.0.1"
os.environ["MQTT_PORT"] = "1"
os.environ["MQTT_TOPIC_PREFIX"] = "magnovac-test"
