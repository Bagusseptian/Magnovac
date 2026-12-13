# Product Requirements Document (PRD) — Magnovac

> **Versi:** 2.4 (Sirene ESP32 via MQTT/Wokwi, Smart Alert + Sirene, Alert Latihan Otomatis Level IV, Layar Darurat Gaya Jepang, Navigasi Bawah HP)  
> **Diperbarui:** 12 Desember 2026  
> **Tagline:** *Kenali Risikonya, Siapkan Responsnya*  
> **Tim Pengembang:** Tukang Rongsok (Bagus, Gilang, Angelyn)  
> **Nama Produk:** **Magnovac** *(Volcano Monitoring, Smart Alert, Acknowledgement & Mitigation Coordination)*  
> **Sumber Data Utama:** **MAGMA Indonesia — PVMBG, Badan Geologi, Kementerian ESDM**  
> **Batas Akhir Submission:** Minggu, 13 Desember 2026 pukul 23.59 WIB

> [!IMPORTANT]
> **Keterangan Resmi & Kepatuhan Data:**  
> Magnovac adalah aplikasi koordinasi respons lokal dan edukasi kebencanaan — **bukan kanal peringatan resmi PVMBG**. Seluruh status aktivitas gunung api, laporan pengamatan, titik gempa, dan rekomendasi resmi bersumber langsung dari **MAGMA Indonesia, PVMBG**, disajikan apa adanya tanpa mengubah makna maupun melakukan prakiraan erupsi mandiri, selalu menyertakan waktu pembaruan, serta menggunakan komponen berlisensi *open source*.

---

## 1. Latar Belakang & Perumusan Masalah

- **Pernyataan Masalah:** Informasi resmi aktivitas gunung api dan geohazard telah tersedia lengkap melalui portal dan API MAGMA Indonesia (PVMBG). Namun tantangan utama di tingkat lokal adalah menerjemahkan informasi teknis tersebut menjadi **koordinasi tindakan nyata** yang mudah dipahami masyarakat beragam latar belakang, terkonfirmasi telah diterima, serta terpantau penyelesaian tindak lanjut mitigasinya dalam satu alur terpadu.
- **Konteks Kejadian:**
  1. **Pra-erupsi / Perubahan Status:** Warga dan petugas posko memantau status aktivitas (Level I–IV), laporan pengamatan (VAR), gempa terkini, dan kesiapan logistik/jalur evakuasi.
  2. **Saat Informasi / Peringatan Resmi Terbit:** Pembaruan status/VEN/VONA/gempa didistribusikan ke kelompok warga terdampak sesuai lokasi, lalu penerima memberikan **konfirmasi penerimaan (*acknowledgement*)**.
  3. **Pasca-Penerimaan:** Petugas BPBD/desa/posko mencatat pembagian tugas mitigasi dan memantau progres penyelesaiannya hingga tuntas.
- **Rumusan Nilai Usulan (*Value Proposition*):**  
  *Untuk masyarakat di kawasan rawan dan petugas pengelola respons yang membutuhkan koordinasi informasi kebencanaan, **Magnovac** adalah platform web responsif mitigasi bencana geologi yang menghubungkan data resmi MAGMA Open API v2 dengan peringatan terarah (Smart Alert), konfirmasi penerimaan warga (Acknowledgement), dan pelacakan tugas mitigasi (Mitigation Tracker) — melengkapi portal MAGMA Indonesia melalui alur koordinasi respons lokal yang dapat direkap.*

---

## 2. Pengguna Sasaran & Persona

| Kategori | Pengguna | Kebutuhan & Kendala Utama |
|---|---|---|
| **Pengguna Utama (Warga)** | Masyarakat tinggal/beraktivitas di kawasan rawan gunung api (termasuk anak-anak & penyandang disabilitas) | Mengakses via HP pada jaringan seluler tidak stabil; butuh satu tampilan berbahasa sederhana yang bisa dipakai semua orang tanpa memilih profil, status + rekomendasi asli PVMBG + waktu update jelas, kesadaran zona lokasi (KRB/longsor), peta mudah dibaca, serta tombol 1-ketuk untuk mengonfirmasi penerimaan info/peringatan. |
| **Pengguna Utama (Operasional)** | Petugas BPBD, perangkat desa/kelurahan, pengelola posko, relawan | Membutuhkan dasbor terproteksi login untuk mengirim peringatan terarah, memantau rasio & waktu konfirmasi warga, mengelola daftar tugas mitigasi (*Belum / Proses / Selesai*), mengelola pos pengungsian, serta memantau perangkat sirine/IoT dusun. |
| **Pengguna Sekunder** | Sekolah, guru, pengelola kawasan wisata, pendaki, pemerintah kecamatan | Membutuhkan materi edukasi/mitigasi (termasuk pertanian & peternakan), kuis kesiapsiagaan lokal, dan pemantauan kondisi lokasi wisata. |

---

## 3. Arsitektur Integrasi MAGMA Open API v2 & Batas Keamanan

Berdasarkan dokumentasi **MAGMA Open API v2** (`https://vsi.esdm.go.id/data`) dan peraturan teknis panitia:

```mermaid
flowchart LR
    API["MAGMA Open API v2 (vsi.esdm.go.id)"] -->|"POST /api/login/stakeholder (max 1x/jam, server-only)"| AUTH["Backend Token Manager + Cache (SQLite/Memory)"]
    AUTH -->|"Bearer Token (/api/v2/volcano, /earthquake-tsunami, /ground-movement)"| BE["Backend FastAPI (Magnovac Server)"]
    PUB["Public API (CAP Feed XML, my-location, WMS Layer)"] -->|"No Auth + Cache >= 30s"| BE
    BE -->|"REST + SSE (/api/dashboard, /api/alerts, /api/mitigation)"| FE["Frontend React + Leaflet OSM (HTTPS)"]
    BE -->|"MQTT TLS/Auth (gunung/id/notif) — demo: broker publik + awalan topik"| IOT["Perangkat Sirine ESP32 / Wokwi / Simulator"]
    OM["Open-Meteo Forecast API (CC BY 4.0)"] -->|"Angin 700/850 hPa, cache 30 mnt"| BE
    BMKG["BMKG TEWS (gempaterkini/dirasakan)"] -->|"Cache >= 60s"| BE
```

### Aturan Teknis & Keamanan Wajib (Bobot Penilaian Keamanan = 7%)
1. **Isolasi Kredensial Server-Only:** `MAGMA_APP_ID`, `MAGMA_SECRET_KEY`, password admin, dan secret MQTT **hanya disimpan di `.env` backend** (tidak pernah masuk kode sumber, frontend bundle, maupun riwayat Git). Sertakan `.env.example` bersih.
2. **Token Reuse & Rate Limiting Guard:**
   - Endpoint `POST /data/api/login/stakeholder` hanya dipanggil **maksimal 1 kali per jam** (token disimpan bersama timestamp kadaluarsa; hanya re-login jika `403 Unauthorized` atau kedaluwarsa).
   - Terapkan cache server-side per endpoint (`TTL >= 30-60 detik`, **dilarang polling < 3 detik**; patuhi batas `60 req/menit` dan `5.000 req/hari` reset `07.00 WIB`).
3. **Integritas & Atribusi Data PVMBG:**
   - **Zero Mutation:** Data status level, angka seismik, dan waktu publikasi tidak boleh diubah atau ditafsirkan ulang sebagai prediksi erupsi.
   - **Teks Rekomendasi Asli Wajib Utuh:** Visualisasi/kartu ringkasan diperbolehkan hanya sebagai pendamping; **teks rekomendasi asli PVMBG wajib tampil lengkap**.
   - **Atribusi & Penafian:** Wajib menampilkan `"Sumber: MAGMA Indonesia, PVMBG"`, waktu pembaruan terakhir + label kedaluwarsa saat data berasal dari cache/stale, penafian *"Aplikasi bukan kanal peringatan resmi PVMBG"*, dan **dilarang memakai stempel/logo resmi PVMBG/KESDM/Badan Geologi** agar tidak menimbulkan kesan layanan resmi instansi.
4. **Autentikasi Admin Wajib:** Seluruh aksi tulis admin (mengirim alert, menambah/hapus perangkat IoT, pos evakuasi, zona aman, tugas mitigasi, ganti mode Simulasi/Live) **wajib dilindungi login & session token/JWT** (tidak ada endpoint admin terbuka tanpa login).
5. **Privasi Data Warga:** Konfirmasi warga hanya menyimpan nama/sebutan, wilayah, kondisi, dan lokasi yang **dibulatkan 3 desimal (±100 m)**. Endpoint publik `GET /api/alerts` tidak pernah mengembalikan daftar konfirmasi warga lain (`recent_acks` kosong); data rinci hanya untuk petugas yang login dan sesuai cakupan wilayahnya.
6. **Kepatuhan Open Source & Git:** Seluruh dependency backend/frontend/map (OpenStreetMap + Leaflet) berlisensi open source teraudit (`pip-audit` & `npm audit`), dan pengembangan tercatat dalam riwayat Git progresif sejak awal.

---

## 4. Spesifikasi Fitur Inti & Tambahan

### 4.1 Fitur Inti Wajib (P0 — Selesai Sempurna untuk Demo 2–3 Menit)

| ID | Fitur | Deskripsi & Sumber API | Status Saat Ini vs Target Pengembangan |
|---|---|---|---|
| **F1** | **Volcano Monitoring Lengkap** | Integrasi penuh seluruh endpoint Gunung Api MAGMA v2: `/api/v2/volcano/list`, `/list/status-date` (rekap nasional Normal/Waspada/Siaga/Awas), `/var/:code` (status, rekomendasi asli verbatim, validasi foto histori `200 OK` + proxy aman `/api/proxy/image`), `/visual` (galeri CCTV/IRCAM real-time stasiun pos), `/helicorder` (grafik seismogram aktual), `/ven` & `/ven/latest` (Volcano Eruption Notice), `/vona/latest` (VONA), `/press-release` & `/home/esdm`, `/geohazard-dashboard/statistics` & `/rektek`, serta `/api/public/cap/feed`. Default startup otomatis sinkron ke **LIVE** jika kredensial `.env` aktif. | *Selesai di v2.1:* Validasi foto `200` across VAR history, CCTV real-time, Helicorder, VEN/VONA/Press Release, statistik nasional, tanpa lencana stempel `MAGMA`. |
| **F2** | **Location Awareness & Geospatial Map** | Menggunakan `/api/public/geohazard/my-location?lat=...&lng=...` untuk deteksi otomatis poligon KRB gunung api & kerentanan gerakan tanah, `/api/v2/ground-movement` (pin kejadian gerakan tanah), serta layer WMS `/api/public/geohazard/map-layer/wms` (`/layers`) di atas peta Leaflet OpenStreetMap (`EvacRoute`, shelter aman, & pin lokasi pengguna). | *Selesai di v2.1:* Terintegrasi poligon KRB/gerakan tanah, pin longsor, & layer peta geohazard. |
| **F3** | **Earthquake & Tsunami Monitoring** | Menggunakan `/api/v2/earthquake-tsunami` & `/filter` (`lokasi`, `kota_terdekat`, `magnitude`, `kedalaman`, `intensitas`, `berpotensi_tsunami`, `rekomendasi` verbatim) yang dilengkapi umpan terbuka **BMKG TEWS** (`gempadirasakan.json` & `gempaterkini.json`) dengan atribusi terpisah (*MAGMA Indonesia, PVMBG* vs *BMKG TEWS*), plot Leaflet Map, filter pencarian/tanggal, dan tombol **Reset Filter**. | *Selesai di v2.1:* Kajian geologi PVMBG + gempa dirasakan BMKG real-time terpetakan penuh. |
| **F4** | **Smart Alert Engine** | Memantau pembaruan VEN, VONA, VAR, Gerakan Tanah, & Gempa dari backend; admin dapat membuat alert terarah (atau mengisi otomatis dari VEN/VONA/Gempa/Gerakan Tanah terbaru) dengan teks rekomendasi asli PVMBG utuh. | *Selesai di v2.1:* Terhubung ke semua sumber feed resmi + SSE + MQTT sirine opsional. |
| **F5** | **Idempotent Acknowledgement System** | Warga mengonfirmasi penerimaan dengan tombol 1-ketuk yang memakai `client_token` persisten perangkat sehingga **idempoten** (1 warga tidak dihitung ganda jika menekan ulang, melainkan memperbarui status kondisi `AMAN` / `SIAGA_EVAKUASI` / `BUTUH_BANTUAN`). | *Selesai di v2.1:* Deduplikasi `(alert_id, client_token)` di SQLite + status terkonfirmasi di UI. |
| **F2b** | **Smart Alert Berbasis Lokasi (Geo-Targeting)** | Setiap alert menyimpan titik pusat (koordinat puncak dari `/api/v2/volcano/list`: `ga_lat_gapi`, `ga_lon_gapi`) dan radius sasaran (km). Frontend mengirim koordinat warga ke `GET /api/alerts?lat=&lng=`; backend menghitung jarak haversine dan menandai `is_targeted_to_you`. Warga **hanya** melihat alert yang radiusnya mencakup lokasinya. VEN baru disinkronkan otomatis menjadi alert dengan radius = jarak terbesar di teks rekomendasi PVMBG + 2 km (minimal 5/8/15/20 km untuk Level I–IV). | *Selesai di v2.2:* targeting, sinkronisasi VEN otomatis, jarak warga ke pusat alert tampil di kartu. |
| **F6** | **Mitigation Tracker & Response Dashboard** | Halaman terproteksi login petugas (`ADMIN_USERNAME` / `ADMIN_PASSWORD` di `.env`) dengan metrik KPI respons, log konfirmasi warga, *Smart Alert Broadcaster*, *Mitigation Tracker* (`BELUM` / `PROSES` / `SELESAI`), kendali mode `LIVE`/`SIMULATION`, registry IoT, pos evakuasi, dan zona berlindung. | *Selesai di v2.1:* Terproteksi sesi HMAC-SHA256 & siap audit. |

| **F7** | **Dasbor Nasional & Dasbor Petugas Wilayah** | Akun utama `.env` (`ADMIN_USERNAME`) berperan **Admin Pusat Nasional** (melihat seluruh Indonesia). Akun tambahan `OFFICER_ACCOUNTS=user:sandi:KODE` (mis. `posko-merapi:...:MER`) berperan **Petugas Posko Wilayah** dan hanya melihat/mengirim alert, konfirmasi warga, dan laporan untuk kode gunungnya (ditegakkan di backend, HTTP 403 bila di luar cakupan). Dasbor menampilkan: rekap kondisi warga (Aman / Menuju pos / Butuh bantuan), peta titik warga, daftar prioritas "Butuh bantuan" (nama, wilayah, jarak ke puncak, koordinat, catatan), tabel konfirmasi terbaru, serta (nasional) daftar gunung berstatus di atas Normal dan panel CCTV/VEN/VONA/gerakan tanah/siaran pers. | *Selesai di v2.2* |
| **F9** | **Peringatan Darurat Layar Penuh (EWS)** | Terinspirasi peringatan dini di Jepang: saat warga berada di dalam radius alert yang belum ia jawab (terbit < 24 jam), layar penuh muncul dengan piktogram gunung hitam-kuning, nama gunung + level, kalimat tindakan singkat sesuai level, jarak warga ke pusat peringatan, **teks rekomendasi resmi PVMBG utuh**, dan 3 tombol besar (Saya Aman / Menuju Pos Evakuasi / Saya Butuh Bantuan, tinggi 56 px). Disertai nada dua-nada (Web Audio), getar, notifikasi sistem (Notification API, bila diizinkan), dan suara pembaca untuk semua pengguna (mengikuti pengaturan Bunyi). **Pelajaran dari kasus salah kirim peringatan:** mode Simulasi selalu bertanda "LATIHAN • SIMULASI — BUKAN KEJADIAN NYATA" dengan warna berbeda, setiap layar menyebut sumber, waktu terbit, dan bahwa Magnovac bukan kanal resmi PVMBG. Jawaban warga tersimpan per perangkat (`you_acknowledged`) sehingga layar tidak muncul lagi setelah dijawab, juga setelah halaman dimuat ulang. | *Selesai di v2.3* |
| **F10** | **Manajemen Akun Petugas dari Dasbor** | Admin Pusat Nasional dapat menambah petugas (nama tampilan, username, cakupan: Nasional atau kode gunung MAGMA), menonaktifkan/mengaktifkan, mengganti sandi, dan menghapus akun. Sandi disimpan sebagai hash PBKDF2-SHA256 (210.000 iterasi, salt acak) di tabel `officer_accounts`; token akun yang dinonaktifkan/dihapus langsung ditolak (HTTP 401). Akun dari `.env` tetap ada dan ditandai "Terkunci (.env)". Petugas wilayah tidak dapat membuka menu ini (HTTP 403). | *Selesai di v2.3* |
| **F11** | **Sirene Dusun ESP32 (MQTT, Wokwi)** | Node sirene berlangganan `[awalan/]gunung/{id}/notif` (QoS 1) dan membalas `status` (LWT ONLINE/OFFLINE) serta `ack` (tombol fisik). Pola per level & mode: Simulasi hanya LED berkedip + bunyi singkat buzzer (relay sirene tidak pernah aktif), Live Level III berbunyi sekali 3 detik sebagai informasi & Level IV menyala terus sampai ACK. Smart Alert dapat sekaligus membunyikan sirene (pilihan **"Bunyikan sirene dusun"**: tercentang di Simulasi, wajib dicentang manual di Live). Reset simulasi / pindah ke Live mengembalikan sirene ke Level I. Demo memakai simulator **Wokwi** + broker publik `broker.hivemq.com` dengan `MQTT_TOPIC_PREFIX`; perangkat lapangan memakai Mosquitto ber-sandi & ACL. Rangkaian & langkah uji: `firmware/wokwi/README.md`. | *Selesai di v2.4* |
| **F12** | **Alert Latihan Otomatis Level IV** | Saat skenario simulasi naik dan terkonfirmasi (2 siklus) ke **Level IV (Awas)**, backend membuat satu alert latihan otomatis (radius 20 km dari puncak, bertanda LATIHAN, mode `SIMULATION`). Level II–III hanya menggerakkan sirene, tanpa alert ke HP. Reset simulasi atau pindah ke Live menutup alert latihan yang masih terbuka (`closed_at`) sehingga warga tidak lagi diminta menjawab; riwayat & jawaban tetap tersimpan. | *Selesai di v2.4* |
| **F8** | **Laporan Korban, Pengungsi & Warga Selamat** | Petugas mengisi laporan lapangan per dusun: meninggal, hilang, luka, mengungsi, selamat, lokasi pengungsian, **sumber laporan (wajib)**. Status awal `BELUM_TERVERIFIKASI`; hanya Admin Pusat Nasional yang dapat menetapkan `TERVERIFIKASI`. KPI menampilkan angka terverifikasi sebagai angka utama dan total semua laporan sebagai pembanding. MAGMA/PVMBG tidak menerbitkan data korban, sehingga data ini berasal dari input petugas dan ditandai demikian. | *Selesai di v2.2* |

### 4.2 Fitur Tambahan (P1 — Nilai Tambah UI/UX & Fungsional)
- **Satu Tampilan Inklusif untuk Semua & Edukasi Agri:** Pilihan profil (*Anak/Dewasa/Disabilitas*) dihapus; semua orang memakai tampilan yang sama. Fitur aksesibilitas aktif untuk semua (tombol Putar suara/Bacakan Web Speech API `id-ID`, getar saat level berubah, peringatan darurat dibacakan), materi edukasi/evakuasi/kuis digabung menjadi satu versi dengan langkah inklusif (pendamping, peluit, alat bantu), plus panduan pertanian/peternakan dan kuis kesiapsiagaan lokal.
- **Ash Track & Klimatologi Arah Angin:** Arah tiupan angin di puncak diambil dari **Open-Meteo** (model prakiraan, lapisan 700 hPa ±3.000 m untuk gunung ≥ 2.000 mdpl, 850 hPa untuk yang lebih rendah), dikonversi dari "arah asal" menjadi "arah tiupan menuju" (+180°). Kalimat klimatologi asli di laporan PVMBG tetap ditampilkan apa adanya. Bila tidak ada data, aplikasi menulis "belum tersedia" — **tidak ada angka kecepatan angin karangan**.
- **Pantauan Gunung Api Indonesia untuk Warga (bahasa sederhana):** Warga dan petugas sama-sama melihat panel "Pantauan Gunung Api Indonesia Hari Ini": jumlah gunung per level, foto kamera pos (gunung terdekat lebih dulu), kabar letusan, tanah longsor, dan siaran pers. Tidak ada istilah teknis seperti nama endpoint API di layar.
- **Dasbor Petugas Bergaya WordPress (v2.3):** Menu samping (Ringkasan, Smart Alert, Kondisi Warga, Korban & Pengungsi, Tugas Mitigasi, Pemantauan Gunung, Pos & Zona Aman, Sirene IoT, Akun Petugas, Sumber Data) dengan lencana jumlah yang perlu ditindaklanjuti (warga butuh bantuan, laporan belum diverifikasi, tugas belum dikerjakan). Halaman Ringkasan berisi kotak "Sekilas", "Perlu Tindakan Sekarang", "Aktivitas Terbaru", dan "Gunung di Atas Normal". Di HP (v2.4) menu menjadi **navigasi bawah 4 tombol** (Ringkasan, Smart Alert, Warga dengan lencana "butuh bantuan", Lainnya) yang selalu terlihat, sehingga tindakan darurat cukup 1 ketukan; menu lain dibuka dari panel "Lainnya".
- **Layar Darurat Gaya Jepang (v2.4):** Perintah besar sesuai level di bagian atas (I: PANTAU INFORMASI RESMI, II: TINGKATKAN KEWASPADAAN, III: BERSIAP MENGUNGSI, IV: SEGERA MENGUNGSI), suara pembaca diulang tiap 20 detik sampai warga menjawab, dan pos evakuasi terdekat (hanya pos berkoordinat nyata) dengan jarak & arah. Di mode Simulasi, layar bertanda LATIHAN dan catatan kakinya menyatakan teks adalah skenario latihan, bukan rekomendasi resmi PVMBG. Kartu & tombol "Peringatan untuk Wilayah Anda" hanya muncul untuk alert yang belum dijawab dan hilang setelah dijawab.
- **Ketahanan Tampilan:** Pesan error validasi dari server (HTTP 422) diubah menjadi kalimat yang jelas — sebelumnya objek error dirender langsung sehingga layar menjadi kosong saat mengirim Smart Alert. Ada *error boundary* global (layar pemulihan, bukan layar kosong) dan spanduk peringatan bila server backend yang berjalan masih versi lama (`/api/health` → `api_version`).
- **Waktu Laporan Sesuai Data Asli:** Jam laporan dibaca dari `noticenumber` VAR (mis. `202612101800` → periode 12:00–18:00, `…2400` → laporan 24 jam) dan zona waktu gunung (WIB/WITA/WIT dari bujur), bukan dari jam sinkronisasi server. Waktu sinkronisasi ditampilkan terpisah.
- **Filter Waktu, Pencarian Wilayah & Pengaturan Notifikasi:** Filter rentang tanggal (`YYYY-MM-DD` UTC) pada gempa, laporan aktivitas (VAR), dan riwayat alert; pengaturan notifikasi suara/getar warga.

### 4.3 Di Luar Cakupan (*Out of Scope*)
- Prediksi waktu/kepastian letusan atau penetapan status bahaya mandiri di luar penetapan resmi PVMBG.
- Penjaminan penuh keselamatan rute navigasi lapangan *real-time* atau pengendalian komando operasi darurat.
- Pemodelan dispersi atmosferik abu vulkanik kompleks tanpa data meteorologi tervalidasi.

---

## 5. Alur Pengguna Utama (*End-to-End Flow*)

```mermaid
sequenceDiagram
    actor W as "Warga (HP / Browser)"
    actor P as "Petugas Posko / BPBD"
    participant FE as "Magnovac Frontend (HTTPS)"
    participant BE as "Magnovac Backend + Cache"
    participant MAGMA as "MAGMA Open API v2"

    BE->>MAGMA: "POST /login/stakeholder (maks 1x/jam)"
    MAGMA-->>BE: "Bearer Token + ExpiredAt"
    BE->>MAGMA: "GET /volcano/var & /earthquake-tsunami & /cap/feed (cached)"
    MAGMA-->>BE: "Data Resmi PVMBG + Timestamp"

    W->>FE: "Buka Magnovac + Beri/Pilih Lokasi"
    FE->>BE: "GET /api/dashboard & /api/geohazard/check?lat&lng"
    BE-->>FE: "Status Resmi, Rekomendasi Asli, Zona Poligon, Gempa, Active Alert"
    FE-->>W: "Tampilkan Kartu Gunung + Alert Terarah + Sumber MAGMA PVMBG"

    W->>FE: "Klik Konfirmasi Penerimaan Alert (Saya Terima & Paham)"
    FE->>BE: "POST /api/alerts/{id}/ack"
    BE-->>FE: "Simpan timestamp & perbarui rasio konfirmasi (SSE)"

    P->>FE: "Login Dasbor Petugas"
    FE->>BE: "POST /api/auth/login -> Session Token"
    P->>FE: "Pantau Rasio Konfirmasi & Kelola Tugas Mitigasi"
    FE->>BE: "POST/PATCH /api/mitigation/tasks"
    BE-->>FE: "Update Mitigation Tracker & Response Dashboard"
```

---

## 6. Model Data Inti Tambahan (Backend SQLite / Pydantic)

1. **`MagmaTokenCache`:** `token`, `issued_at`, `expires_at`, `last_login_at` (penegakan batas maksimal 1x login/jam).
2. **`SmartAlert`:** `id`, `source_type` (`STATUS_CHANGE` | `VEN` | `VONA` | `EARTHQUAKE` | `MANUAL_ADMIN`), `source_ref` (mis. `VEN:<id>` agar tidak dobel), `volcano_id`, `volcano_code`, `title`, `official_recommendation`, `target_area`, `target_recipients`, `target_lat`, `target_lon`, `target_radius_km`, `issued_at`, `mode` (`LIVE` | `SIMULATION`).
3. **`AlertAcknowledgement`:** `id`, `alert_id`, `client_token` (unik per perangkat → idempoten), `recipient_name`, `area_label`, `condition_status` (`AMAN` | `SIAGA_EVAKUASI` | `BUTUH_BANTUAN`), `notes`, `lat`, `lon` (dibulatkan 3 desimal), `acknowledged_at`, `response_time_sec`.
4. **`MitigationTask`:** `id`, `volcano_id`, `title`, `assignee`, `target_area`, `priority` (`TINGGI` | `SEDANG` | `RENDAH`), `status` (`BELUM` | `PROSES` | `SELESAI`), `notes`, `updated_at`.
5. **`IncidentReport`:** `id`, `volcano_code`, `area_label`, `deaths`, `missing`, `injured`, `evacuated`, `safe_count`, `shelter_name`, `notes`, `source_note` (wajib), `verification` (`BELUM_TERVERIFIKASI` | `TERVERIFIKASI`), `reported_by`, `reported_at`, `updated_at`.
6. **`OperatorSession`:** token HMAC-SHA256 berisi `sub`, `role`, `scope` (`NASIONAL` atau kode gunung seperti `MER`), `exp` 12 jam.
7. **`OfficerAccount`:** `username` (PK), `display_name`, `scope`, `password_hash`, `password_salt` (PBKDF2-SHA256), `active`, `created_by`, `created_at`.
8. **Autentikasi (rincian):** Autentikasi petugas berbasis hashing aman (`PBKDF2`/`bcrypt` atau HMAC signed token + `ADMIN_PASSWORD` di `.env`) untuk melindungi seluruh rute tulis admin (`POST/PATCH/DELETE`).

---

## 6b. Sumber Data & Tanggung Jawab Setiap Angka di Layar

| Data yang tampil | Sumber | Catatan tanggung jawab |
|---|---|---|
| Status/level gunung api (Level I–IV) | MAGMA Open API v2 `/api/v2/volcano/list/status-date` & `/var/{code}` | Ditampilkan apa adanya, tanpa prediksi. |
| Rekomendasi resmi, pengamatan visual, pelapor, periode laporan | MAGMA `/api/v2/volcano/var/{code}` | Teks rekomendasi utuh; jam dari `noticenumber` + zona waktu gunung. |
| Grafik kegempaan 14 hari | MAGMA `/api/v2/volcano/var/filter` (riwayat VAR) | Bila gagal, grafik diberi label ilustrasi. |
| Foto visual & CCTV | MAGMA `/var` (foto laporan) & `/api/v2/volcano/visual` via proxy gambar aman | Hanya host resmi yang diizinkan proxy. |
| VEN / VONA / siaran pers / gerakan tanah / statistik | MAGMA `/ven`, `/vona/latest`, `/press-release`, `/ground-movement`, `/geohazard-dashboard/*` | Panel lengkap hanya di dasbor petugas. |
| Zona KRB lokasi pengguna & layer peta | MAGMA publik `/api/public/geohazard/my-location` & WMS | — |
| Gempa bumi | MAGMA `/earthquake-tsunami` + BMKG TEWS | Atribusi dipisah per sumber. |
| Arah & kecepatan angin puncak | Open-Meteo Forecast API (CC BY 4.0) | Model prakiraan, bukan observasi; jam model ditampilkan. Kalimat angin PVMBG tetap ditampilkan. |
| Koordinat puncak untuk radius alert | MAGMA `/api/v2/volcano/list` (`ga_lat_gapi`, `ga_lon_gapi`) | — |
| Konfirmasi & lokasi warga | Input warga di Magnovac | Dibulatkan ±100 m; hanya untuk petugas. |
| Korban, pengungsi, warga selamat | Input petugas (BPBD/posko/kepala dusun) | Sumber wajib diisi; angka utama hanya yang terverifikasi. |
| Pos evakuasi & zona berlindung | Input petugas + data contoh | Data contoh diberi label "contoh data". |

---

## 7. Rencana Sprint & Kesiapan Pengumpulan (11–13 Des 2026)

| Hari | Target Utama | Kriteria Selesai (*Definition of Done*) |
|---|---|---|
| **Status 12 Des 21.00 WIB** | v2.4 selesai: sirene ESP32 via MQTT + Wokwi, Smart Alert + sirene, alert latihan otomatis Level IV, layar darurat gaya Jepang, navigasi bawah HP untuk petugas, putar ulang skenario & sambung ulang otomatis SSE, perbaikan batas login MAGMA saat gagal. | `pytest` 24/24, `tsc` bersih, `vite build` berhasil, E2E Playwright + axe-core lolos, `npm audit` 0 celah, firmware ESP32 ter-compile. |
| **Status 11 Des 04.30 WIB** | v2.3 selesai: peringatan darurat layar penuh, dasbor petugas bergaya WordPress, akun petugas dari dasbor, jam laporan dari nomor laporan VAR, perbaikan layar kosong saat kirim alert, panel pantauan ramah warga. | `pytest` 12/12, `tsc` bersih, `vite build` berhasil, E2E Playwright lolos (mode tanpa jaringan `E2E_OFFLINE=1`), axe-core tanpa isu serius pada layar peringatan & dasbor. |
| **Status 11 Des 03.30 WIB** | v2.2 selesai: geo-targeting alert, dasbor nasional/wilayah, laporan korban, angin Open-Meteo, jam laporan sesuai `noticenumber`, panel teknis dipindah ke dasbor petugas. | `pytest` 10/10 lolos, `tsc` bersih, `vite build` berhasil. |
| **Hari 1 (11 Des)** | Integrasi Backend API v2 + Auth Admin + Git Init | `MagmaApiClient` dengan token cache 1x/jam, response cache, endpoint publik `my-location` & `cap/feed`, endpoint `earthquake-tsunami`, login admin di `.env`, unit test lolos, commit Git teratur. |
| **Hari 2 (12 Des)** | Fitur Inti Koordinasi & Pemetaan Gempa/Geohazard | **Smart Alert + Acknowledgement Warga**, **Mitigation Tracker & Response Dashboard**, **Earthquake Point Monitoring** di peta OSM Leaflet, atribusi PVMBG + teks rekomendasi asli utuh terpasang di semua layar, uji responsif HP 360px & desktop. |
| **Hari 3 (13 Des)** | *Feature Freeze*, Audit Keamanan, SBOM & Video Demo | `npm audit` & `pip-audit` bebas isu kritis, `.env` terisolasi + `.env.example` lengkap, dokumen lisensi komponen open source + daftar AI lengkap, deploy HTTPS siap, rekam video demo 2–3 menit, submit sebelum `23.59 WIB`. |

---

## 8. Indikator Keberhasilan untuk Presentasi Juri
1. **Kinerja Integrasi:** Waktu sinkronisasi data dari sumber resmi MAGMA terukur beserta timestamp cache dan rasio request berhasil.
2. **Kinerja Diseminasi & Konfirmasi:** Jumlah alert tersalurkan, **rasio konfirmasi penerimaan warga (%)**, dan waktu rata-rata konfirmasi tampil langsung di *Response Dashboard*.
3. **Kinerja Tindak Lanjut Mitigasi:** Persentase penyelesaian tugas mitigasi (`Mitigation Tracker`) terekap jelas per wilayah.
4. **Kepatuhan & Aksesibilitas:** 100% lolos audit aksesibilitas `axe-core`, bebas horizontal clipping di layar HP, zero secret leak, dan status resmi 100% identik dengan API MAGMA PVMBG.
