# Kepatuhan Lisensi Open Source, Sumber Data & Transparansi AI — Magnovac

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
4. **Data Lapangan dari Petugas & Warga (bukan data pemerintah)**
   - Konfirmasi warga (nama/sebutan, wilayah, kondisi, lokasi dibulatkan ±100 m) dan laporan korban/pengungsi diisi oleh pengguna Magnovac. Laporan korban wajib mencantumkan sumber dan baru dihitung sebagai angka utama setelah diverifikasi Admin Pusat Nasional.
5. **Peta Dasar OpenStreetMap & Basemap CARTO**
   - Render peta interaktif oleh **Leaflet** dengan atribusi `© OpenStreetMap contributors`.

---

## 2. Daftar Dependensi Open Source — Backend (Python)
Seluruh pustaka Python di lingkungan backend menggunakan lisensi *open source* permisif yang kompatibel dengan distribusi proyek:

| Paket | Versi Terpasang | Lisensi | Fungsi |
|---|---|---|---|
| `fastapi` | `0.165.2` | MIT | Framework REST & SSE API backend |
| `uvicorn` | `0.56.0` | BSD-3-Clause | Server ASGI berkecepatan tinggi |
| `starlette` | `1.10.0` | BSD-3-Clause | Routing, middleware & streaming response |
| `pydantic` / `pydantic-settings` | `2.14.4` / `2.16.4` | MIT | Validasi skema & pembaca `.env` |
| `SQLAlchemy` | `2.1.10` | MIT | ORM SQLite cache, alert, ack, & tugas |
| `httpx` | `0.29.0` | BSD-3-Clause | Klien HTTP asinkron ke MAGMA & BMKG |
| `beautifulsoup4` | `4.15.0` | MIT | Parser fallback HTML |
| `APScheduler` | `3.11.3` | MIT | Penjadwal sinkronisasi aman (`>= 60s`) |
| `paho-mqtt` | `2.2.0` | EPL-2.0 OR BSD-3-Clause | Penerbit perintah sirine dusun (opsional) |
| `python-dotenv` | `1.2.4` | BSD-3-Clause | Manajemen variabel `.env` lokal |
| `pytest` | `9.2.0` | MIT | Pengujian unit & integrasi backend |

---

## 3. Daftar Dependensi Open Source — Frontend (Node / React / UI)
Seluruh paket frontend teraudit menggunakan `npm audit --omit=dev` (0 *vulnerabilities*):

| Paket | Lisensi Umum | Fungsi |
|---|---|---|
| `react` / `react-dom` | MIT | Antarmuka pengguna responsif |
| `leaflet` | BSD-2-Clause | Pemetaan interaktif KRB, gempa, poligon, WMS & evakuasi |
| `vite` / `typescript` | MIT / Apache-2.0 | Bundler & pengecekan tipe statis |
| `@playwright/test` | Apache-2.0 | Pengujian end-to-end otomatis |
| `@axe-core/playwright` | MPL-2.0 | Audit aksesibilitas otomatis WCAG 2.0/2.1 AA |

---

## 4. Pernyataan Kepatuhan & Transparansi Penggunaan AI
- Pengembangan antarmuka, integrasi klien API, dan penyusunan tes otomatis dibantu oleh asisten AI (Google Antigravity dengan model Gemini dan Claude Opus 5.5 dari Anthropic) sebagai alat bantu produktivitas di bawah arahan langsung tim **Kang Rongsok**.
- Seluruh logika bisnis, kredensial `.env`, token caching, dan keluaran data telah diuji serta diverifikasi secara mandiri menggunakan `pytest`, `tsc -b`, `playwright`, dan `axe-core`.
- **Perlindungan Rahasia:** Tidak ada `MAGMA_APP_ID`, `MAGMA_SECRET_KEY`, `SESSION_SECRET`, maupun sandi produksi di dalam kode sumber atau riwayat Git.
