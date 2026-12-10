# Rencana Arsitektur & Kontrak Teknis (`docs/RENCANA.md`)

Platform Edukasi dan Kesiapsiagaan Erupsi Gunung Api dengan Notifikasi IoT (**MAGMA-Bridge / Siaga Merapi-Edukasi**).

---

## 1. Arsitektur Sistem

```
+-----------------------+        +---------------------------+
|  MAGMA ESDM (HTML)    |        |  Replay JSON Scenarios    |
|  https://magma...     |        |  normal / eskalasi /      |
+-----------+-----------+        |  darurat (.json)          |
            |                    +-------------+-------------+
            v                                  |
   +--------+----------------------------------+--------+
   |           VolcanoDataSource (Interface)            |
   |      MagmaSource          |      ReplaySource      |
   +---------------------------+------------------------+
                               |
                               v
   +----------------------------------------------------+
   |  RuleEngine & Hysteresis Validator (mode-isolated) |
   |  - 2 siklus fetch berturut-turut untuk naik level  |
   |  - Histeresis penurunan level                      |
   |  - Anomali tunggal dicatat tanpa alarm             |
   |  - Fetch gagal -> pertahankan state & tandai stale |
   +--------+------------------------+------------------+
            |                        |
            v                        v
   +--------+--------+      +--------+------------------+
   | SQLite Database |      | IoT Notification Dispatcher|
   | (mode-separated)|      | (MQTT QoS 1 + pattern)    |
   +--------+--------+      +--------+------------------+
            |                        |
            v                        v
   +--------+--------+      +--------+------------------+
   | FastAPI + SSE/  |      | Mosquitto Broker          |
   | WebSocket Push  |      | (User/Pass + ACL Topik)   |
   +--------+--------+      +--------+------------------+
            |                        |
            v                        v
   +--------+--------+      +--------+------------------+
   | Vite + React TS |      | ESP32 / Wokwi / Virtual   |
   | 3 Profil + Agri |      | Node (LED, Sirine, ACK)   |
   +-----------------+      +---------------------------+
```

---

## 2. Skema Data Inti (Pydantic v2 & SQLite)

### 2.1 `parameter_set` (Data Semi-Statis per Gunung / Skenario)
| Field | Tipe | Keterangan |
| :--- | :--- | :--- |
| `id` | `str` | Pengenal unik parameter set (mis. `merapi-default`) |
| `volcano_id` | `str` | Kode/slug gunung api (mis. `merapi`) |
| `volcano_name` | `str` | Nama gunung api (mis. `Gunung Merapi`) |
| `region` | `str` | Provinsi/kabupaten (contoh data) |
| `level` | `int` (`1..4`) | 1=Normal, 2=Waspada, 3=Siaga, 4=Awas |
| `level_label` | `str` | `"Normal" \| "Waspada" \| "Siaga" \| "Awas"` |
| `hazard_zones` | `list[HazardZone]` | Radius aman & rekomendasi per level (contoh data BPBD) |
| `evacuation_posts` | `list[EvacuationPost]` | Titik kumpul, jalur aman, kapasitas (contoh data) |
| `wind_direction_deg` | `int` (`0..359`) | Arah angin dominan (derajat) |
| `wind_direction_label` | `str` | Arah mata angin (mis. `Tenggara`) |
| `ash_dispersion_sectors` | `list[str]` | Sektor wilayah terdampak sebaran abu |
| `agri_thresholds` | `AgriThreshold` | Ambang ketebalan abu (mm) & status peringatan pertanian/ternak |

### 2.2 `current_state` (Kondisi Terkini Berjalan — di UI: "Kondisi terkini")
Kunci komposit unik: `(volcano_id, mode)`. Mode `LIVE` dan `SIMULATION` tidak pernah saling menimpa.

| Field | Tipe | Keterangan |
| :--- | :--- | :--- |
| `volcano_id` | `str` | Pengenal gunung api |
| `mode` | `"LIVE" \| "SIMULATION"` | Pemisahan tingkat data |
| `report_id` | `str` | ID laporan sumber atau langkah skenario |
| `confirmed_level` | `int` (`1..4`) | Level tervalidasi setelah aturan 2 siklus & histeresis |
| `pending_level` | `int \| null` | Kandidat level baru yang sedang menunggu validasi siklus ke-2 |
| `pending_streak` | `int` | Jumlah siklus berturut-turut kandidat terbaca |
| `previous_level` | `int \| null` | Level terkonfirmasi sebelumnya |
| `level_delta` | `int` | Selisih `confirmed_level - previous_level` |
| `observed_at` | `datetime` | Waktu pengamatan resmi pada laporan sumber |
| `fetched_at` | `datetime` | Waktu sukses fetch terakhir |
| `stale_minutes` | `int` | Selisih menit sejak `fetched_at` terakhir yang sukses |
| `is_stale` | `bool` | `true` jika fetch gagal / timeout |
| `fetch_error` | `str \| null` | Pesan galat ramah warga bila fetch gagal |
| `activity_summary` | `str` | Ringkasan aktivitas terkini |
| `wind_status` | `str` | Status arah dan kecepatan angin terkini |
| `ash_impact_status` | `str` | Status dampak abu saat ini |
| `iot_trigger_active` | `bool` | Apakah ambang pemicu notifikasi IoT terpenuhi (Level >= 3 atau transisi tervalidasi) |
| `agri_warning_active` | `bool` | Apakah ambang peringatan pertanian/ternak terpenuhi |
| `anomaly_flag` | `bool` | `true` bila terdeteksi lonjakan tunggal yang tidak terulang |
| `updated_at` | `datetime` | Waktu pembaruan record |

### 2.3 `event` (Event Notifikasi & Audit Sistem)
| Field | Tipe | Keterangan |
| :--- | :--- | :--- |
| `event_id` | `str` (UUID) | ID unik event |
| `volcano_id` | `str` | Pengenal gunung api |
| `mode` | `"LIVE" \| "SIMULATION"` | Mode kejadian |
| `event_type` | `str` | `LEVEL_CONFIRMED`, `ANOMALY_SINGLE_SPIKE`, `FETCH_FAILED`, `IOT_TEST`, `DEVICE_ACK`, `DEVICE_STATUS` |
| `urgency` | `str` | `INFO`, `ADVISORY`, `ALERT`, `CRITICAL` |
| `level` | `int` (`1..4`) | Level terkait event |
| `pattern` | `str` | Pola perangkat IoT (mis. `SIM_PULSE_L3`, `LIVE_CONTINUOUS_L4`) |
| `message` | `str` | Deskripsi kejadian berbahasa warga |
| `issued_at` | `datetime` | Waktu event diterbitkan |
| `expires_at` | `datetime` | Waktu kedaluwarsa payload notifikasi |

### 2.4 `device` (Perangkat IoT Lapangan / Virtual)
| Field | Tipe | Keterangan |
| :--- | :--- | :--- |
| `device_id` | `str` | ID perangkat (mis. `esp32-dusun-01`) |
| `volcano_id` | `str` | Gunung api yang dipantau |
| `location_label` | `str` | Lokasi dusun/pos (contoh data) |
| `status` | `"ONLINE" \| "OFFLINE"` | Status LWT retained dari broker MQTT |
| `last_ack_at` | `datetime \| null` | Waktu ACK terakhir dari perangkat |
| `last_ack_event_id` | `str \| null` | ID event terakhir yang di-ACK |
| `last_mode` | `"LIVE" \| "SIMULATION"` | Mode notifikasi terakhir yang diterima |
| `last_level` | `int` | Level indikator aktif di perangkat |
| `rssi` | `int \| null` | Kekuatan sinyal Wi-Fi (dBm) |
| `last_seen_at` | `datetime \| null` | Waktu heartbeat/status terakhir |

---

## 3. Kontrak API Backend (FastAPI)

Seluruh endpoint REST berada di prefix `/api`:

| Method & Path | Fungsi |
| :--- | :--- |
| `GET /api/health` | Status backend, koneksi MQTT, status scheduler, dan jumlah perangkat online |
| `GET /api/dashboard?mode=LIVE\|SIMULATION` | Mengambil `parameter_set`, `current_state`, daftar `device`, dan `event` terbaru sesuai `mode` (terpisah mutlak) |
| `POST /api/mode` | Mengganti mode tampilan/operasional aktif (`LIVE` atau `SIMULATION`) |
| `POST /api/live/poll` | Memicu pengambilan data `MagmaSource` secara manual (untuk uji ketahanan) |
| `GET /api/replay/scenarios` | Daftar skenario mock (`normal.json`, `eskalasi_bertahap.json`, `darurat.json`) |
| `POST /api/replay/control` | Kontrol Replay Engine: `action` (`load \| play \| pause \| step \| reset`), `scenario`, `speed` (`1 \| 10 \| 60`) |
| `POST /api/iot/test` | Mengirim uji notifikasi. Default wajib `mode="SIMULATION"`. Jika `mode="LIVE"`, wajib menyertakan `confirmed_live=true` setelah dialog konfirmasi pengguna |
| `GET /api/content?profile=anak\|dewasa\|disabilitas` | Mengambil materi terstruktur (dampak, mitigasi sebelum/saat/sesudah, agri, video, skenario evakuasi, kuis) dengan fallback/struktur tervalidasi |
| `GET /api/stream` (SSE) | Stream real-time perubahan `current_state`, `event`, status `replay`, dan status `device` ke dashboard (disertai dukungan fallback polling) |

---

## 4. Kontrak Topik MQTT, Payload & Autentikasi Mosquitto

### 4.1 Topik Wajib
1. `gunung/{id}/notif` (**Server → Perangkat**, QoS 1)
   ```json
   {
     "event_id": "evt-8a2b10c4",
     "mode": "SIMULATION",
     "level": 3,
     "pattern": "SIM_BLINK_CHIRP_L3",
     "issued_at": "2026-12-08T14:55:00Z",
     "expires_at": "2026-12-08T15:10:00Z"
   }
   ```
2. `gunung/{id}/device/{device_id}/status` (**Perangkat → Server**, QoS 1, `retained=true`)
   - Payload teks atau JSON ringkas: `"ONLINE"` saat terhubung, dan `"OFFLINE"` sebagai **Last Will and Testament (LWT)** bila perangkat putus mendadak.
3. `gunung/{id}/device/{device_id}/ack` (**Perangkat → Server**, QoS 1)
   ```json
   {
     "device_id": "esp32-dusun-01",
     "event_id": "evt-8a2b10c4",
     "mode": "SIMULATION",
     "level": 3,
     "ack_source": "BUTTON_ACK",
     "rssi": -62,
     "acked_at": "2026-12-08T14:55:08Z"
   }
   ```

### 4.2 Pola Perangkat per Level & Pemisahan Mode
- **Mode `SIMULATION`:** LED level berkedip putus-putus (`SIM_BLINK_*`) dan buzzer **hanya bunyi pendek (*chirp* lembut 100 ms tiap 3 detik atau diam pada Level 1–2)** agar latihan warga tidak pernah dikira kejadian nyata.
- **Mode `LIVE`:**
  - Level 1 (Normal): `LIVE_STEADY_L1` — LED hijau menyala tenang, sirine mati.
  - Level 2 (Waspada): `LIVE_PULSE_L2` — LED kuning menyala/berdenyut pelan, sirine mati.
  - Level 3 (Siaga): `LIVE_SIREN_INTERMITTENT_L3` — LED oranye menyala, sirine/buzzer bunyi terputus (500 ms ON / 500 ms OFF).
  - Level 4 (Awas): `LIVE_SIREN_CONTINUOUS_L4` — LED merah strobe cepat, sirine/buzzer bunyi beruntun dua nada sampai tombol ACK ditekan.

### 4.3 Autentikasi & ACL Mosquitto
- `allow_anonymous false` dengan `password_file /mosquitto/config/passwd` (dibuat otomatis saat bootstrap/container startup dari variabel `.env` tanpa menyimpan rahasia di Git).
- `acl_file /mosquitto/config/acl`:
  - User backend (`magma_server`): `readwrite gunung/#`
  - User perangkat (`magma_device`): `read gunung/+/notif`, `write gunung/+/device/+/status`, `write gunung/+/device/+/ack`

---

## 5. Struktur Folder Target

```text
Magma-Bridge/
├── .env.example
├── .gitignore
├── docker-compose.yml
├── README.md
├── docs/
│   ├── ASUMSI.md
│   ├── RENCANA.md
│   ├── DESAIN.md
│   └── DEMO.md
├── mosquitto/
│   ├── mosquitto.conf
│   ├── acl
│   └── docker-entrypoint.sh
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── models.py
│   │   ├── database.py
│   │   ├── sources/
│   │   │   ├── base.py          # VolcanoDataSource interface
│   │   │   ├── magma.py         # MagmaSource (HTML adapter + safe fallback)
│   │   │   └── replay.py        # ReplaySource + ReplayEngine
│   │   ├── rule_engine.py       # 2-cycle validation + hysteresis + anomaly
│   │   ├── mqtt_dispatcher.py   # QoS 1 publisher + status/ack listener
│   │   └── content_loader.py    # Loader berkas konten 3 profil
│   ├── data/
│   │   ├── scenarios/
│   │   │   ├── normal.json
│   │   │   ├── eskalasi_bertahap.json
│   │   │   └── darurat.json
│   │   └── content/
│   │       ├── edukasi.json
│   │       ├── evakuasi.json
│   │       └── kuis.json
│   └── tests/
│       ├── test_rule_engine.py
│       ├── test_sources_resilience.py
│       └── test_api.py
├── firmware/
│   ├── platformio.ini
│   ├── src/
│   │   └── main.cpp             # Firmware non-blocking ESP32/ESP32-S3
│   ├── wokwi/
│   │   ├── diagram.json
│   │   └── wokwi.toml
│   └── virtual_device.py        # Simulator MQTT perangkat virtual
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── styles/tokens.css    # Seluruh design tokens CSS variables
        ├── types/index.ts
        ├── hooks/
        ├── components/
        └── tests/               # Playwright + axe-core E2E specs
```

---

## 6. Daftar Asumsi Ringkas
Lihat rincian penuh di [ASUMSI.md](file:///d:/Kuliah/2.Project/Magma-Bridge/docs/ASUMSI.md) mengenai penafsiran `"Curen"` → `current_state` / `"Kondisi terkini"`, temuan respons HTML aktual dari `magma.esdm.go.id`, aturan validasi 2 siklus pada simulasi, serta pemisahan catu daya MOSFET/relay pada perangkat keras.
