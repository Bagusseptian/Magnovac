# Kepatuhan Lisensi Open Source, Sumber Data & Transparansi AI — Magnovac

> **Lisensi proyek:** kode sumber Magnovac dirilis dengan **Lisensi MIT** (lihat berkas [`LICENSE`](../LICENSE)), © 2026 Muhammad Bagus Septian, Gilang, dan Angelyn. Lisensi ini **tidak** mencakup data/layanan pihak ketiga di bagian 1 — data tersebut tetap milik dan mengikuti ketentuan pemiliknya.
>
> Versi dan lisensi di bawah dibaca langsung dari paket yang terpasang di lingkungan pengembangan (`backend/.venv`, `frontend/node_modules`) pada 11 Desember 2026.

Dokumen ini mencatat kepatuhan lisensi perangkat lunak sumber terbuka (*open source*), sumber data resmi pemerintah, serta penggunaan alat AI dalam pengembangan aplikasi **Magnovac — *Kenali Risikonya, Siapkan Responsnya***.

---

## 1. Atribusi Sumber Data Resmi Pemerintah
1. **MAGMA Indonesia — Pusat Vulkanologi dan Mitigasi Bencana Geologi (PVMBG), Badan Geologi, Kementerian ESDM**
   - Base URL: `https://vsi.esdm.go.id/data` & `https://magma.esdm.go.id`
   - Endpoint terintegrasi:
     - `/api/login/stakeholder` (server-only, token cached di SQLite <= 1x/jam)
     - `/api/v2/volcano/list`, `/api/v2/volcano/list/status-date`, `/api/v2/volcano/var/{code}`, `/api/v2/volcano/var/filter`, `/api/v2/volcano/visual`, `/api/v2/volcano/helicorder`
     - `/api/v2/volcano/ven`, `/api/v2/volcano/ven/latest`, `/api/v2/volcano/vona/latest`
     - `/api/v2/earthquake-tsunami`, `/api/v2/earthquake-tsunami/filter`
     - `/api/v2/ground-movement`, `/api/v2/press-release`, `/api/v2/geohazard-dashboard/statistics`, `/api/v2/geohazard-dashboard/rektek`
     - `/api/public/geohazard/my-location`, `/api/public/geohazard/map-layer/wms`, `/api/public/cap/feed`
   - Atribusi tampilan UI: `"Sumber: MAGMA Indonesia, PVMBG"` beserta waktu pembaruan dan indikator *stale/cache*. Tidak menggunakan logo/stempel instansi resmi PVMBG/ESDM/Badan Geologi serta tidak melakukan perubahan makna status maupun prediksi erupsi mandiri.
2. **BMKG TEWS Open Data (Pelengkap Gempa Terkini & Dirasakan)**
   - Endpoint publik: `https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json` & `gempaterkini.json`
   - Atribusi tampilan UI: `"Sumber: BMKG TEWS"` (terpisah dan jelas pada daftar/peta gempa).
3. **Open-Meteo Forecast API (arah & kecepatan angin puncak)**
   - Endpoint: `https://api.open-meteo.com/v1/forecast` (variabel `wind_speed_700hPa`, `wind_direction_700hPa`, `wind_speed_850hPa`, `wind_direction_850hPa`), tanpa API key, cache server 30 menit.
   - Lisensi data: **CC BY 4.0**. Atribusi tampilan UI: "Data angin: Open-Meteo.com (CC BY 4.0)" beserta jam model.
   - Catatan: nilai ini adalah **model prakiraan**, bukan observasi PVMBG. Kalimat klimatologi asli PVMBG tetap ditampilkan terpisah.
   - **Cadangan hujan: MET Norway Locationforecast** (`https://api.met.no/weatherapi/locationforecast/2.0/compact`), lisensi **CC BY 4.0**, dipakai hanya untuk prakiraan hujan bila Open-Meteo menolak permintaan server. Angin permukaannya tidak dipakai sebagai angin puncak. Atribusi UI: "Data cuaca: MET Norway (api.met.no, CC BY 4.0)".
4. **Data Lapangan dari Petugas & Warga (bukan data pemerintah)**
   - Konfirmasi warga (nama/sebutan, wilayah, kondisi, lokasi dibulatkan ±100 m) dan laporan korban/pengungsi diisi oleh pengguna Magnovac. Laporan korban wajib mencantumkan sumber dan baru dihitung sebagai angka utama setelah diverifikasi Admin Pusat Nasional.
5. **Peta Dasar OpenStreetMap**
   - Ubin peta `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, dirender oleh **Leaflet** dengan atribusi `© OpenStreetMap contributors`.
   - Lisensi data peta: **Open Database License (ODbL) 1.0**; penggunaan ubin mengikuti *Tile Usage Policy* OpenStreetMap Foundation.

---

## 2. Dependensi Open Source — Backend (Python, `backend/requirements.txt`)

| Paket | Versi terpasang | Lisensi | Fungsi |
|---|---|---|---|
| `fastapi` | 0.165.2 | MIT | Framework REST & SSE API |
| `starlette` | 1.10.0 | BSD-3-Clause | Routing, middleware, streaming |
| `uvicorn` | 0.56.0 | BSD-3-Clause | Server ASGI |
| `pydantic` / `pydantic-core` | 2.14.4 / 2.50.5 | MIT | Validasi skema |
| `pydantic-settings` | 2.16.4 | MIT | Pembaca konfigurasi `.env` |
| `SQLAlchemy` | 2.1.10 | MIT | ORM SQLite (cache, alert, ack, laporan, akun petugas) |
| `httpx` / `httpcore` | 0.29.0 / 1.0.9 | BSD-3-Clause | Klien HTTP ke MAGMA, BMKG, Open-Meteo |
| `APScheduler` | 3.11.3 | MIT | Penjadwal sinkronisasi |
| `paho-mqtt` | 2.2.0 | EPL-2.0 OR BSD-3-Clause (dipakai di bawah BSD-3-Clause) | Penerbit perintah sirene MQTT |
| `beautifulsoup4` / `soupsieve` | 4.15.0 / 4.1.4 | MIT | Parser HTML cadangan portal MAGMA |
| `python-dotenv` | 1.2.4 | BSD-3-Clause | Membaca `.env` lokal |
| `pytest` (+ `pluggy`, `iniconfig`) | 9.2.0 | MIT | Pengujian backend |

Dependensi tidak langsung yang ikut terpasang: `anyio` (MIT), `h11` (MIT), `idna` (BSD-3-Clause), `certifi` (**MPL-2.0**, berkas sertifikat CA — tidak diubah), `click` (BSD-3-Clause), `websockets` (BSD-3-Clause), `httptools` (MIT), `watchfiles` (MIT), `PyYAML` (MIT), `typing_extensions` (PSF-2.0), `typing-inspection` (MIT), `annotated-types` (MIT), `tzdata` (Apache-2.0), `tzlocal` (MIT), `colorama` (BSD), `packaging` (Apache-2.0 OR BSD-2-Clause), `Pygments` (BSD-2-Clause), `opentelemetry-api` (Apache-2.0).

---

## 3. Dependensi Open Source — Frontend (`frontend/package.json`)

| Paket | Versi terpasang | Lisensi | Jenis | Fungsi |
|---|---|---|---|---|
| `react` / `react-dom` | 18.3.1 | MIT | runtime | Antarmuka pengguna |
| `leaflet` | 1.9.4 | BSD-2-Clause | runtime | Peta KRB, gempa, warga, evakuasi |
| `@types/leaflet` | 1.9.23 | MIT | tipe | Definisi tipe TypeScript Leaflet |
| `vite` | 6.4.6 | MIT | dev | Bundler & server pengembangan |
| `@vitejs/plugin-react` | 4.7.0 | MIT | dev | Integrasi React untuk Vite |
| `typescript` | 5.9.3 | Apache-2.0 | dev | Pemeriksaan tipe |
| `@playwright/test` | 1.65.2 | Apache-2.0 | dev | Uji end-to-end |
| `@axe-core/playwright` / `axe-core` | 4.14.1 | **MPL-2.0** | dev | Audit aksesibilitas (hanya dipakai saat uji, tidak ikut dibundel) |

**Huruf (Google Fonts, dimuat dari CDN):** Montserrat, Archivo, DM Sans, Atkinson Hyperlegible Next — semuanya **SIL Open Font License 1.1**.

`npm audit --omit=dev --audit-level=high` dijalankan otomatis pada setiap *push* lewat GitHub Actions (`.github/workflows/ci.yml`).

---

## 3b. Firmware & Infrastruktur

| Komponen | Lisensi | Keterangan |
|---|---|---|
| `knolleary/PubSubClient` ^2.8 | MIT | Klien MQTT ESP32 (`firmware/platformio.ini`) |
| `bblanchon/ArduinoJson` ^7.2.0 | MIT | Parsing payload JSON di ESP32 |
| Arduino-ESP32 core (platform `espressif32`) | LGPL-2.1 | Diunduh PlatformIO saat kompilasi; tidak disertakan di repositori |
| Image Docker `eclipse-mosquitto:2` | EPL-2.0 / EDL-1.0 | Broker MQTT (`docker-compose.yml`); tidak disertakan di repositori |
| Wokwi (`firmware/wokwi/`) | Layanan simulasi pihak ketiga | Hanya berkas diagram rangkaian buatan tim |

**Kesimpulan kompatibilitas:** seluruh dependensi berlisensi permisif (MIT, BSD, Apache-2.0, PSF-2.0) atau *weak copyleft* tingkat berkas (MPL-2.0 untuk `certifi` dan `axe-core`, EPL-2.0 opsional untuk `paho-mqtt`) yang dipakai tanpa modifikasi, sehingga kompatibel dengan rilis kode Magnovac di bawah Lisensi MIT.

---

## 4. Pernyataan Kepatuhan & Transparansi Penggunaan AI
- Pengembangan antarmuka, integrasi klien API, dan penyusunan tes otomatis dibantu oleh asisten AI (Google Antigravity dengan model Gemini dan Claude Opus 5.5 dari Anthropic) sebagai alat bantu produktivitas di bawah arahan langsung tim pengembang Magnovac (Muhammad Bagus Septian, Gilang, Angelyn).
- Seluruh logika bisnis, kredensial `.env`, token caching, dan keluaran data telah diuji serta diverifikasi secara mandiri menggunakan `pytest`, `tsc -b`, `playwright`, dan `axe-core`.
- **Perlindungan Rahasia:** Tidak ada `MAGMA_APP_ID`, `MAGMA_SECRET_KEY`, `SESSION_SECRET`, maupun sandi produksi di dalam kode sumber atau riwayat Git.
