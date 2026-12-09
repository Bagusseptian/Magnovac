# Asumsi Proyek — Platform Edukasi & Peringatan Dini Erupsi Gunung Api

Dokumen ini mencatat seluruh penafsiran istilah, hasil pemeriksaan sumber data nyata, kondisi lingkungan lokal, serta batasan yang memengaruhi arsitektur sistem sebelum kode aplikasi ditulis.

---

## 1. Penafsiran Istilah Domain

1. **Parameter Set (`parameter_set`)**
   - Ditafsirkan sebagai konfigurasi semi-statis per gunung api atau per skenario latihan yang jarang berubah antar-menit.
   - Atribut inti: `volcano_id`, `volcano_name`, `province`, `level` (`1` Normal, `2` Waspada, `3` Siaga, `4` Awas), `level_label`, `hazard_zones` (radius sektoral KRB III/II/I dan rekomendasi per level), `evacuation_posts` (titik kumpul & jalur aman — ditandai jelas sebagai contoh data), `wind_direction_deg`, `wind_direction_label`, `ash_dispersion_sectors`, `agri_thresholds` (ambang ketebalan abu & kekeruhan air ternak).
2. **"Curen" → Kondisi Terkini (`current_state`)**
   - Kata `"Curen"` pada catatan proyek ditafsirkan sebagai *current state* (kondisi berjalan terkini).
   - Di kode dan skema basis data, entitas ini dinamai `current_state`.
   - Di seluruh antarmuka pengguna (UI), label yang digunakan adalah **"Kondisi terkini"**. Kata `"Curen"` tidak pernah ditampilkan di antarmuka.
   - Atribut inti: `state_id`, `volcano_id`, `mode` (`LIVE` | `SIMULATION`), `report_id`, `observed_at`, `fetched_at`, `level`, `previous_level`, `level_delta`, `activity_summary`, `wind_status`, `ash_impact_status`, `iot_trigger_threshold_met`, `agri_warning_active`, `is_stale`, `stale_minutes`, `consecutive_escalation_count`, `anomaly_flag`.

---

## 2. Hasil Pemeriksaan Sumber Data Nyata MAGMA Indonesia (PVMBG)

Pemeriksaan HTTP langsung ke `https://magma.esdm.go.id` dilakukan pada 8 Desember 2026:

1. `GET https://magma.esdm.go.id/api/v1/home/vona` mengembalikan **HTTP 404 Not Found** (`text/html`). MAGMA Indonesia tidak menyediakan endpoint JSON REST publik tanpa autentikasi di jalur tersebut.
2. `GET https://magma.esdm.go.id/v1/gunung-api/tingkat-aktivitas` mengembalikan **HTTP 200 OK** (`text/html; charset=UTF-8`, ~48,7 KB) berisi ringkasan jumlah gunung per level (`Level IV (Awas)`, `Level III (Siaga)`, `Level II (Waspada)`, `Level I (Normal)`) serta daftar gunung dan tautan laporan bertanda tangan (`.../v1/gunung-api/laporan/<id>?signature=...`).
3. `GET https://magma.esdm.go.id/v1/gunung-api/laporan` mengembalikan **HTTP 200 OK** (`text/html; charset=UTF-8`) berisi daftar `.timeline-item` laporan aktivitas gunung api (nama gunung, badge level, periode pengamatan WIB/WITA, pembuat laporan, tanggal, ringkasan visual/cuaca/arah angin).

**Keputusan Arsitektur `MagmaSource`:**
- Karena tidak tersedia API JSON publik resmi yang terdokumentasi dan stabil, implementasi `MagmaSource` (di balik antarmuka abstrak `VolcanoDataSource`) akan mengambil halaman HTML resmi `/v1/gunung-api/tingkat-aktivitas` dan `/v1/gunung-api/laporan` secara sopan (interval fetch wajar, `User-Agent` jelas, timeout ketat) dan mem-parsing elemen HTML yang teramati.
- Apabila struktur HTML MAGMA berubah, jaringan terputus, atau server mengembalikan status bukan `200`, `MagmaSource` **gagal secara aman**: state terakhir tetap dipertahankan, `is_stale = true` ditandai ("Data terakhir diperbarui X menit lalu"), dan **tidak pernah memicu alarm**.
- Jika di masa depan pengelola memperoleh akses API JSON resmi PVMBG/ESDM, hanya kelas `MagmaSource` yang perlu diganti tanpa mengubah `RuleEngine`, `ReplaySource`, atau frontend.

---

## 3. Pemisahan Mode LIVE vs SIMULASI & Anti-Alarm Palsu

1. **Isolasi Data:** Mode `LIVE` dan `SIMULATION` dipisahkan pada tingkat baris basis data (`mode` adalah bagian dari kunci state dan setiap `event`). Replay atau uji coba tidak pernah menulis atau menimpa baris `mode = 'LIVE'`.
2. **Validasi 2 Siklus (Anti-False-Alarm) & Histeresis:**
   - **Naik level (`new_level > confirmed_level`):** Kenaikan level harus terbaca konsisten pada **2 siklus fetch berturut-turut** sebelum `confirmed_level` berubah dan notifikasi IoT dikirim. Kenaikan tunggal yang langsung turun kembali pada siklus berikutnya dicatat sebagai **anomali** (`ANOMALY_SINGLE_SPIKE`) di log, bukan alarm.
   - **Turun level (`new_level < confirmed_level`):** Menggunakan histeresis — penurunan level baru dikonfirmasi setelah bertahan stabil pada **2 siklus berturut-turut** (atau masa tenang minimal yang dapat dikonfigurasi pada skenario replay) agar perangkat sirine tidak berkedip naik-turun (*flapping*) di batas transisi.
   - **Pengecualian eksplisit untuk mode `SIMULATION` (Replay Engine):** Pada pemutaran skenario simulasi/edukasi (`normal.json`, `eskalasi_bertahap.json`, `darurat.json`), setiap langkah skenario sudah mewakili urutan waktu yang disengaja. Agar demo eskalasi 1x/10x/60x dapat didemonstrasikan secara deterministik, dataset skenario menyediakan minimal 2 titik pengamatan berurutan per kenaikan level (atau engine replay menyalurkan sampel berurutan yang memenuhi aturan 2 siklus tanpa mem-bypass `RuleEngine`), sehingga logika validasi 2 siklus tetap teruji penuh bahkan saat simulasi.

---

## 4. Kondisi Perangkat, Lingkungan Lokal, dan Penggantian Prototipe Lama

1. **Keberadaan Prototipe Sebelumnya di Workspace:**
   - Sebelum permintaan spesifikasi bertahap ini diberikan, terdapat berkas prototipe awal (`backend/`, `frontend/index.html`, `firmware/esp32_edge_node.ino`, `docker-compose.yml`, `mosquitto.conf`) yang memakai pendekatan berbeda (tanpa `Vite + React + TypeScript`, tanpa ACL Mosquitto, tanpa 3 profil pengguna `anak`/`dewasa`/`disabilitas`, dan tanpa `VolcanoDataSource` / `ReplaySource`).
   - **Asumsi:** Pada Fase 1–4, berkas aplikasi lama akan diganti/direstrukturisasi penuh agar memenuhi arsitektur baru secara bersih dan satu perintah `docker compose up`.
2. **Lingkungan Eksekusi Saat Ini:**
   - Terverifikasi terpasang di host lokal: `Python 3.13.7`, `Node.js v24.15.0`, `npm 11.12.1`.
   - Tidak terpasang di host lokal: `docker` CLI dan `pio` (PlatformIO CLI). Oleh karena itu, konfigurasi `docker-compose.yml`, `mosquitto.conf` (+ password/ACL), serta `firmware/` (`platformio.ini` + Wokwi `diagram.json`) akan ditulis lengkap dan divalidasi secara sintaks/statis, sedangkan eksekusi `docker compose up` penuh dan kompilasi PlatformIO/Wokwi akan dicatat sebagai item yang perlu dijalankan pada mesin dengan Docker & PlatformIO/Wokwi (selain pengujian unit `pytest`, Playwright, `axe-core`, dan skrip simulator MQTT virtual yang dijalankan langsung di mesin lokal).
3. **Keselamatan & Data Placeholder:**
   - Seluruh angka jarak aman khusus dusun, nama pos pengungsian, jalur evakuasi, nomor kontak darurat lokal, dan video placeholder menggunakan data tiruan yang ditandai eksplisit: `"Contoh data — ganti dengan data BPBD/PVMBG setempat"`.
   - Seluruh konten kesehatan dan keselamatan (masker N95/kain basah, pembersihan abu, perlindungan air bersih & ternak) bersumber secara konservatif dari panduan resmi BNPB, PVMBG, dan Kemenkes RI.
   - Perangkat keras sirine/buzzer tegangan atau arus tinggi diasumsikan menggunakan **catu daya terpisah** yang diisolasi melalui MOSFET/optocoupler relay agar tidak merusak pin GPIO 3.3V ESP32/ESP32-S3.
