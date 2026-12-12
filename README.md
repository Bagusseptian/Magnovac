# Magnovac — Platform Mitigasi, Koordinasi Respons & Peringatan Dini Gunung Api

Aplikasi web dan middleware IoT untuk membantu warga sekitar gunung api memahami status terkini, melakukan latihan evakuasi, mempelajari mitigasi kesehatan dan pertanian/peternakan, serta menerima peringatan melalui perangkat ESP32 berbasis MQTT.

Dikembangkan oleh **Tim Tukang Rongsok** (Muhammad Bagus Septian, Gilang, Angelyn) untuk MAGMA API Hack 2026.

> **Kejujuran data:** semua angka gunung api (level, gempa, VONA, angin) hanya ditampilkan bila berasal dari MAGMA Indonesia/PVMBG, BMKG, atau model Open-Meteo, lengkap dengan sumber & waktunya. Bila belum termuat, aplikasi menulis "belum tersedia", tidak mengisi angka perkiraan. Mode Simulasi selalu diberi label latihan.

> **Keterangan resmi:** Aplikasi ini adalah alat edukasi dan simulasi. Keputusan evakuasi resmi selalu mengikuti **PVMBG**, **BNPB**, dan **BPBD** setempat.

---

## Arsitektur & Fitur Utama
- **Sumber Data & Ketahanan (`VolcanoDataSource`):**
  - `MagmaSource`: mengambil laporan publik terbaru dari portal resmi MAGMA Indonesia (`https://magma.esdm.go.id/v1/gunung-api/laporan`). Jika gagal atau timeout, state terakhir dipertahankan dengan label `"Data terakhir diperbarui X menit lalu"` tanpa memicu alarm palsu.
  - `ReplaySource`: memutar skenario `normal.json`, `eskalasi_bertahap.json`, dan `darurat.json` dengan kontrol putar/jeda/langkah dan kecepatan `1x`, `10x`, `60x`.
  - **Anti-alarm palsu:** kenaikan level wajib terbaca konsisten pada 2 siklus berturut-turut; penurunan level memakai histeresis; lonjakan tunggal dicatat sebagai anomali.
  - **Pemisahan data `LIVE` vs `SIMULATION`:** terpisah pada tingkat basis data dan setiap payload MQTT.
- **Notifikasi IoT (MQTT + Mosquitto Auth/ACL):**
  - Topik: `gunung/{id}/notif`, `gunung/{id}/device/{device_id}/status` (retained + LWT `OFFLINE`), `gunung/{id}/device/{device_id}/ack`.
  - Autentikasi user/password dan pembatasan ACL per topik di `mosquitto/acl`.
- **Satu Tampilan untuk Semua (Inklusif):**
  - Tidak ada pilihan profil: satu tampilan untuk semua warga — anak, dewasa, lansia, dan penyandang disabilitas — tanpa perlu memilih profil.
  - Aksesibilitas aktif untuk semua orang: target sentuh minimum `44 px`, ikon geometris per level, ARIA live region, navigasi keyboard penuh, tombol **Putar suara** / **Bacakan** (Web Speech API `id-ID`), peringatan darurat yang ikut dibacakan, getar (`Vibration API`) saat level berubah, dan takarir ringkas video.
  - Materi edukasi, evakuasi, dan kuis memuat langkah inklusif (pendamping tetap, peluit, alat bantu & baterai cadangan, jalur bebas hambatan).
- **Fokus Agri, Simulasi Evakuasi, dan Gamifikasi Opsional:**
  - Sakelar khusus untuk dampak pertanian/ternak/pompa irigasi, latihan evakuasi berurutan, dan kuis lokal tanpa papan peringkat publik.

---

## Akun Petugas, Cakupan Wilayah & Sumber Data (v2.2)
- **Admin Pusat Nasional:** `ADMIN_USERNAME` / `ADMIN_PASSWORD` di `backend/.env`. Melihat seluruh Indonesia dan satu-satunya yang dapat memverifikasi laporan korban.
- **Petugas Posko Wilayah:** tambahkan dari **Dasbor Petugas → Akun Petugas** (sandi disimpan sebagai hash PBKDF2), atau lewat `.env` dengan `OFFICER_ACCOUNTS=user:sandi:KODE;user2:sandi2:KODE2` (KODE = kode gunung MAGMA, mis. `MER` Merapi, `SMR` Semeru). Petugas wilayah hanya melihat dan mengelola alert, konfirmasi warga, dan laporan untuk gunungnya.
- **Peringatan darurat layar penuh:** warga di dalam radius alert langsung melihat layar peringatan (bunyi, getar, notifikasi HP bila diizinkan lewat Menu → "Aktifkan notifikasi peringatan darurat"). Alert mode Simulasi selalu bertanda **LATIHAN**.
- **Smart Alert berbasis lokasi:** setiap alert punya titik pusat (koordinat puncak dari MAGMA) dan radius km. Warga hanya menerima alert yang radiusnya mencakup lokasinya.
- **Sumber setiap angka di layar** dirinci di `docs/PRD.md` bagian 6b dan `docs/OPEN_SOURCE_LICENSES.md` (MAGMA Indonesia PVMBG, BMKG TEWS, Open-Meteo CC BY 4.0, serta input petugas/warga).

---

## Mengunggah ke GitHub & Kerja Tim
- **Yang tidak ikut terunggah** (diatur `.gitignore`): `backend/.env` (kredensial MAGMA & sandi), basis data `*.db`, `.venv/`, `node_modules/`, `dist/`, dan hasil uji. Kredensial hanya ada di `.env` lokal; contoh isiannya di `.env.example`.
- **Sandi bawaan hanya untuk lokal:** `ADMIN_PASSWORD` dan `SESSION_SECRET` bawaan ada di kode publik. Backend menolak menyala bila nilai bawaan ini dipakai dengan `APP_ENV=production`.
- **CI otomatis** (`.github/workflows/ci.yml`): setiap *push*/*pull request* menjalankan `pytest` backend, `npm run build` (type-check + build) frontend, dan `npm audit`.
- **Langkah pertama kali:**
  ```bash
  git checkout main
  git merge fitur/magnovac-v2.4
  git remote add origin https://github.com/<akun-anda>/magnovac.git
  git push -u origin main
  ```
- **Uji E2E tanpa internet:** `E2E_OFFLINE=1 npx playwright test` (backend & frontend harus sudah berjalan) Bila sandi admin di `.env` bukan bawaan, isi `E2E_ADMIN_PASSWORD` saat menjalankan uji.
- **Sirene ESP32 di Wokwi (demo MQTT):** lihat `firmware/wokwi/README.md`; skrip demo ada di `docs/DEMO.md`.

---

## Cara Menjalankan

### 0. Paling Cepat di Windows (`jalankan-dev.bat`)
Klik ganda `jalankan-dev.bat` di folder proyek. Skrip membuka dua jendela: backend FastAPI (dengan `--reload`, jadi perubahan kode langsung terpakai) dan frontend Vite. Bila muncul spanduk oranye "Server backend masih versi lama", tutup jendela backend lama lalu jalankan skrip ini lagi.

### 1. Dengan Satu Perintah (`docker compose up`)
1. Salin berkas lingkungan dan isi kredensial MQTT Anda:
   ```bash
   cp .env.example .env
   ```
2. Jalankan Mosquitto, Backend FastAPI, dan Frontend React/Nginx:
   ```bash
   docker compose up --build
   ```
3. Buka browser ke `http://localhost:5173`.

### 2. Menjalankan Secara Lokal Tanpa Docker (Mode Pengembangan)
1. **Backend:**
   ```bash
   cd backend
   python -m venv .venv
   # Windows: .venv\Scripts\activate | Linux/macOS: source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
2. **Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
3. Buka `http://localhost:5173`.

---

## Cara Mengganti ke Data Live MAGMA PVMBG
1. Pastikan variabel `MAGMA_BASE_URL=https://magma.esdm.go.id` aktif di `.env`.
2. Pada bilah kontrol global di dashboard, klik **Live PVMBG**.
3. Scheduler backend akan memeriksa `https://magma.esdm.go.id/v1/gunung-api/laporan` setiap `LIVE_POLL_SECONDS` detik (default `60`), atau klik **Periksa laporan terbaru sekarang** pada Blok 1.
4. Untuk mengganti ke API JSON resmi PVMBG di masa depan, cukup ubah implementasi `MagmaSource` di `backend/app/sources/magma.py` tanpa mengubah `RuleEngine` maupun frontend.

---

## Cara Merakit Perangkat ESP32 & Simulasi Tanpa Hardware

### Opsi A: Simulator Perangkat Virtual (Python)
Jika broker Mosquitto berjalan, jalankan perangkat virtual di terminal baru:
```bash
python firmware/virtual_device.py --device-id esp32-dusun-01 --auto-ack
```

### Opsi B: Simulasi Wokwi / Hardware ESP32
- Proyek PlatformIO tersedia di `firmware/platformio.ini` dan `firmware/src/main.cpp`.
- Proyek Wokwi tersedia di `firmware/wokwi/diagram.json` dan `firmware/wokwi/wokwi.toml`.
- **Pinout:**
  - `GPIO 16, 17, 18, 19`: LED Level I (Hijau), II (Kuning), III (Oranye), IV (Merah)
  - `GPIO 2`: LED indikator koneksi MQTT
  - `GPIO 25`: Driver MOSFET / Relay sirine eksternal
  - `GPIO 26`: Buzzer PWM lokal
  - `GPIO 27`: Tombol `ACK` (ke GND, `INPUT_PULLUP`)
  - `GPIO 14`: Tombol `TEST` lokal (ke GND, `INPUT_PULLUP`)
- **Peringatan Keselamatan Catu Daya:** Jangan menghubungkan sirine 12V/220V langsung ke pin GPIO 3.3V ESP32. Gunakan modul MOSFET N-channel atau relay berisolasi optocoupler dengan catu daya eksternal terpisah.

---

## Pengujian Otomatis
- **Backend (`pytest`):**
  ```bash
  backend\.venv\Scripts\pytest.exe backend\tests -v
  ```
- **Frontend E2E & Aksesibilitas (`Playwright` + `axe-core`):**
  ```bash
  cd frontend
  npx playwright test
  ```
- **Pelafalan suara bahasa Indonesia:** `cd frontend && npm run test:speech`

---

## Memasang di Handphone (PWA)
Setelah aplikasi di-deploy dengan HTTPS, buka alamatnya di Chrome (Android) lalu pilih **Tambahkan ke layar utama**; di iPhone pakai Safari → **Bagikan → Tambahkan ke Layar Utama**. Aplikasi terbuka layar penuh dengan ikon Magnovac. Aplikasi HP tetap memanggil backend Magnovac, bukan MAGMA langsung, jadi kredensial MAGMA tidak pernah masuk ke perangkat.

### APK Android (Capacitor)
APK membuka server Magnovac yang ditentukan saat build (API dan WebSocket tetap di server), jadi tidak ada data atau kredensial di dalam APK. Butuh JDK 21 dan Android SDK (platform 35).
```bash
cd frontend
npm run build
CAP_SERVER_URL=https://domain-anda npx cap sync android    # uji di Wi-Fi yang sama: http://IP-laptop:5173 (vite --host 0.0.0.0)
cd android && ./gradlew assembleDebug                        # hasil: app/build/outputs/apk/debug/app-debug.apk
```
Setiap alamat server berubah, jalankan ulang `cap sync` lalu build. APK debug hanya untuk uji dan demo; untuk Play Store perlu build rilis yang ditandatangani.

---

## Batasan yang Diketahui
- Gambar seismogram helicorder diambil dari MAGMA per stasiun. Bila server MAGMA belum menyediakan gambar (respons "image source unavailable"), panel menulis "belum tersedia", bukan menggambar gelombang. Merapi tidak memiliki stasiun helicorder di MAGMA (dipantau BPPTKG).
- MAGMA Indonesia (`magma.esdm.go.id`) tidak mengekspos REST JSON publik pada `/api/v1/home/vona` (mengembalikan `404`); adapter `MagmaSource` mem-parsing halaman HTML `/v1/gunung-api/laporan` dan dapat terpengaruh bila struktur HTML portal berubah.
- Angka radius zona bahaya khusus, nama pos pengungsian, rute dusun, dan nomor darurat adalah **contoh data** yang wajib diganti sesuai dokumen BPBD setempat sebelum dipakai di lapangan.
- Web Speech API memilih suara Indonesia terbaik yang terpasang (suara *Natural*/online di Edge, lalu Google Bahasa Indonesia); kualitas tetap bergantung pada suara bahasa Indonesia di sistem operasi dan peramban pengguna. Vibration API juga bergantung pada peramban.

---

## Lisensi
Kode sumber Magnovac dirilis dengan **Lisensi MIT** — lihat [`LICENSE`](LICENSE). Data MAGMA Indonesia (PVMBG), BMKG, Open-Meteo (CC BY 4.0), dan peta OpenStreetMap (ODbL) tetap mengikuti ketentuan pemiliknya; rincian di [`docs/OPEN_SOURCE_LICENSES.md`](docs/OPEN_SOURCE_LICENSES.md).
