# Magnovac — Kenali Risikonya, Siapkan Responsnya

<p align="center">
  <a href="https://magnovac.onrender.com"><img alt="Coba aplikasi: magnovac.onrender.com" src="https://img.shields.io/badge/COBA_APLIKASI-magnovac.onrender.com-E8720C?style=for-the-badge&labelColor=132B57&logoColor=white&logo=render"></a>
  <a href="https://magnovac.onrender.com/magnovac.apk"><img alt="Unduh APK Android" src="https://img.shields.io/badge/UNDUH_APK-Android-E8720C?style=for-the-badge&labelColor=132B57&logoColor=white&logo=android"></a>
  <a href="https://wokwi.com/projects/483255877333465089"><img alt="Simulasi sirene di Wokwi" src="https://img.shields.io/badge/SIMULASI_SIRENE-Wokwi_ESP32-E8720C?style=for-the-badge&labelColor=132B57&logoColor=white&logo=espressif"></a>
  <a href="#video-penjelasan"><img alt="Tonton video" src="https://img.shields.io/badge/TONTON-Video_Demo-E8720C?style=for-the-badge&labelColor=132B57&logoColor=white&logo=youtube"></a>
</p>

Magnovac mengubah data resmi gunung api dari **MAGMA Indonesia (PVMBG)** menjadi informasi yang bisa langsung dipahami dan dipakai oleh warga di sekitar gunung api, petugas posko, dan sirene dusun.

Dibuat oleh **Tim Tukang Rongsok** (Muhammad Bagus Septian, Gilang, Angelyn) untuk MAGMA API Hack 2026.

> Magnovac adalah alat edukasi dan koordinasi, **bukan kanal peringatan resmi**. Keputusan evakuasi selalu mengikuti PVMBG, BNPB, dan BPBD setempat.

### Video penjelasan

https://github.com/user-attachments/assets/d843dfac-a382-400b-8e54-f17f5b5b2802

Video tidak terputar? Unduh berkasnya: [docs/vidio/magnovac-explained.mp4](docs/vidio/magnovac-explained.mp4).

### Diagram arsitektur

Alur dari warga dan petugas, ke backend, ke sumber data MAGMA/BMKG/Open-Meteo, sampai sirene ESP32 lewat MQTT.

[![Diagram arsitektur Magnovac](docs/diagram.png)](docs/diagram.png)

---

## Untuk juri: menilai dalam ±10 menit

| Yang dinilai | Buka | Yang seharusnya terlihat |
|---|---|---|
| Aplikasi warga (data Live) | **https://magnovac.onrender.com** | Status resmi Merapi, laporan PVMBG lengkap dengan periode & sumber, Kabar Getaran, hujan-lahar, dan zona bahaya bila rekomendasi PVMBG termuat |
| Dasbor petugas | Menu → **Dasbor Admin**, akun dari formulir | 10 menu; ganti ke **Sumber Data → Simulasi** untuk mencoba peringatan |
| Peringatan darurat | Mode Simulasi → skenario **darurat** → Langkah berikutnya sampai Level IV | Layar penuh bertanda **LATIHAN**, pos evakuasi terdekat, suara |
| Sirene dusun | **https://wokwi.com/projects/483255877333465089** → tekan ▶ | ±15 detik: LCD `LEVEL III SIAGA`, lampu oranye, Serial Monitor `[STATUS]` (hanya Gunung Merapi) |
| APK Android | **https://magnovac.onrender.com/magnovac.apk** | Aplikasi yang sama, berikon Magnovac |

Skrip uji langkah demi langkah ada di [`docs/DEMO.md`](docs/DEMO.md). Kembalikan ke **Sumber Data → Live** setelah mencoba Simulasi.

### Galeri fitur

Gambar bertanda "Live" diambil dari server online dengan data MAGMA asli pada 13 Des 2026; yang lain dari mode Simulasi (berlabel LATIHAN dan "contoh data"). Gambar 05 dan 06 diambil pagi hari saat rekomendasi PVMBG dari API MAGMA masih termuat; lihat Batasan. Beberapa gambar dasbor memuat entri sisa uji otomatis (mis. "Alert Uji").

<table>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/01-beranda-hp-live.png"><img src="docs/screenshots/juri/01-beranda-hp-live.png" alt="Beranda di HP — data Live MAGMA" width="220"></a><br><sub>Beranda di HP — data Live MAGMA</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/02-kartu-3-gunung-live.png"><img src="docs/screenshots/juri/02-kartu-3-gunung-live.png" alt="Rumah dekat 3 gunung: tiga kartu sejajar, jarak & batas bahaya"></a><br><sub>Rumah dekat 3 gunung: tiga kartu sejajar, jarak & batas bahaya</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/03-laporan-resmi-live.png"><img src="docs/screenshots/juri/03-laporan-resmi-live.png" alt="Laporan resmi PVMBG: periode, pelapor, foto, sumber"></a><br><sub>Laporan resmi PVMBG: periode, pelapor, foto, sumber</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/04-kabar-getaran-live.png"><img src="docs/screenshots/juri/04-kabar-getaran-live.png" alt="Kabar Getaran: seismogram dalam bahasa sehari-hari"></a><br><sub>Kabar Getaran: seismogram dalam bahasa sehari-hari</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/05-tren-kegempaan-live.png"><img src="docs/screenshots/juri/05-tren-kegempaan-live.png" alt="Tren kegempaan dari laporan harian PVMBG"></a><br><sub>Tren kegempaan dari laporan harian PVMBG</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/06-zona-bahaya-resmi-live.png"><img src="docs/screenshots/juri/06-zona-bahaya-resmi-live.png" alt="Zona bahaya resmi vs posisi rumah"></a><br><sub>Zona bahaya resmi vs posisi rumah</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/07-hujan-lahar-live.png"><img src="docs/screenshots/juri/07-hujan-lahar-live.png" alt="Hujan & lahar 24 jam (prakiraan model, bukan peringatan resmi)"></a><br><sub>Hujan & lahar 24 jam (prakiraan model, bukan peringatan resmi)</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/08-layar-darurat-latihan-hp.png"><img src="docs/screenshots/juri/08-layar-darurat-latihan-hp.png" alt="Layar darurat LATIHAN di HP (mode Simulasi)" width="220"></a><br><sub>Layar darurat LATIHAN di HP (mode Simulasi)</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/mobile-360-rencana-keluarga.png"><img src="docs/screenshots/mobile-360-rencana-keluarga.png" alt="Rencana Siaga Keluarga" width="220"></a><br><sub>Rencana Siaga Keluarga</sub></td><td align="center" valign="top"><a href="docs/screenshots/mobile-360-edukasi.png"><img src="docs/screenshots/mobile-360-edukasi.png" alt="Edukasi & kuis" width="220"></a><br><sub>Edukasi & kuis</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/10-dasbor-ringkasan.png"><img src="docs/screenshots/juri/10-dasbor-ringkasan.png" alt="Dasbor petugas: Ringkasan"></a><br><sub>Dasbor petugas: Ringkasan</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/11-smart-alert.png"><img src="docs/screenshots/juri/11-smart-alert.png" alt="Smart Alert berbasis radius + sirene dusun"></a><br><sub>Smart Alert berbasis radius + sirene dusun</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/12-kondisi-warga.png"><img src="docs/screenshots/juri/12-kondisi-warga.png" alt="Kondisi Warga: jawaban Aman / Menuju pos / Butuh bantuan"></a><br><sub>Kondisi Warga: jawaban Aman / Menuju pos / Butuh bantuan</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/13-korban-pengungsi.png"><img src="docs/screenshots/juri/13-korban-pengungsi.png" alt="Laporan korban & pengungsi (wajib verifikasi)"></a><br><sub>Laporan korban & pengungsi (wajib verifikasi)</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/14-sirene-iot.png"><img src="docs/screenshots/juri/14-sirene-iot.png" alt="Sirene IoT (Wokwi, Merapi)"></a><br><sub>Sirene IoT (Wokwi, Merapi)</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/15-akun-petugas.png"><img src="docs/screenshots/juri/15-akun-petugas.png" alt="Akun petugas per wilayah (sandi di-hash)"></a><br><sub>Akun petugas per wilayah (sandi di-hash)</sub></td></tr>
<tr><td align="center" valign="top"><a href="docs/screenshots/juri/16-sumber-data.png"><img src="docs/screenshots/juri/16-sumber-data.png" alt="Sumber Data: Live ↔ Simulasi"></a><br><sub>Sumber Data: Live ↔ Simulasi</sub></td><td align="center" valign="top"><a href="docs/screenshots/juri/20-wokwi-sirene-level3.png"><img src="docs/screenshots/juri/20-wokwi-sirene-level3.png" alt="Wokwi: ESP32 menerima Level III dari server online, LCD + Serial Monitor"></a><br><sub>Wokwi: ESP32 menerima Level III dari server online, LCD + Serial Monitor</sub></td></tr>
</table>

### Kepatuhan terhadap aturan lomba

| Aturan | Cara Magnovac memenuhinya | Bukti |
|---|---|---|
| Kredensial MAGMA tidak bocor | Hanya di variabel lingkungan server; tidak ada di kode, repo, atau bundel web | `.env` tidak di-commit; bundel web diperiksa tanpa rahasia |
| Login MAGMA maksimal 1× per jam per kredensial | Token disimpan dan dipakai ulang sampai kedaluwarsa; jadwal login disimpan sebelum memanggil; `Retry-After` dihormati; server baru login 1 jam setelah menyala | `backend/tests/test_magma_login_gate.py`, `test_magma_rate_limit.py` |
| Tidak membanjiri server MAGMA | Data di-cache (120–300 detik), polling server tiap 60 detik, jeda antarpanggilan | `backend/app/sources/` |
| Data jujur dan bersumber | Setiap angka menyebut sumber & waktu; bila belum ada ditulis "belum tersedia"; teks rekomendasi PVMBG utuh | Bagian 9 di bawah |
| Bukan kanal peringatan resmi | Penafian di setiap halaman; olahan (tren, zona, hujan) diberi label olahan; tanpa logo/stempel instansi | Footer & kartu |
| Simulasi tidak menyamar sebagai data asli | Mode Simulasi selalu bertanda **LATIHAN**, data contoh bertanda "contoh data" | Gambar 08 |
| Privasi warga | Lokasi dibulatkan ±100 m; jawaban warga tidak dibuka ke publik | `backend/tests/test_targeting_and_incidents.py` |
| Aksi tulis hanya untuk petugas | 20 dari 23 rute tulis menolak tanpa login (401); yang terbuka hanya login, logout, dan konfirmasi warga | Diperiksa 13 Des 2026 dengan TestClient; `backend/tests/test_security_fixes.py` untuk batas wilayah & sesi |
| Dependensi aman | `pip-audit`: 0 celah. `npm audit --omit=dev`: 0 celah (1 temuan `tar` hanya di alat build Android, tidak ikut ke aplikasi) | CI GitHub Actions |
| Lisensi | Kode MIT; data pihak ketiga mengikuti lisensinya | [`docs/OPEN_SOURCE_LICENSES.md`](docs/OPEN_SOURCE_LICENSES.md) |

---

## Daftar isi
0. [Untuk juri: menilai dalam ±10 menit](#untuk-juri-menilai-dalam-10-menit)
1. [Untuk siapa aplikasi ini](#1-untuk-siapa-aplikasi-ini)
2. [Coba langsung tanpa instalasi](#2-coba-langsung-tanpa-instalasi)
3. [Tur singkat: tampilan warga](#3-tur-singkat-tampilan-warga)
4. [Tur singkat: dasbor petugas](#4-tur-singkat-dasbor-petugas)
5. [Simulasi sirene dusun dengan Wokwi](#5-simulasi-sirene-dusun-dengan-wokwi-tanpa-perangkat-fisik)
6. [Aplikasi Android (APK)](#6-aplikasi-android-apk)
7. [Menjalankan di komputer sendiri](#7-menjalankan-di-komputer-sendiri)
8. [Deploy ke Render](#8-deploy-ke-render)
9. [Sumber data dan kejujuran data](#9-sumber-data-dan-kejujuran-data)
10. [Pengujian](#10-pengujian)
11. [Struktur folder](#11-struktur-folder)
12. [Batasan yang diketahui](#12-batasan-yang-diketahui)
13. [Lisensi](#13-lisensi)

---

## 1. Untuk siapa aplikasi ini

| Pengguna | Kebutuhan | Yang disediakan Magnovac |
|---|---|---|
| **Warga di sekitar gunung api**, terutama **lansia** dan keluarga dengan anggota yang perlu dibantu | Tahu apakah rumahnya berbahaya dan apa yang harus dilakukan, tanpa harus paham istilah vulkanologi | Status resmi dalam bahasa sehari-hari, posisi rumah terhadap zona bahaya resmi, tombol **Bacakan** (suara bahasa Indonesia) di setiap kartu, peringatan darurat layar penuh, Rencana Siaga Keluarga |
| **Petugas posko / BPBD / relawan** | Mengirim peringatan tepat sasaran dan tahu warga mana yang butuh bantuan | Dasbor petugas: Smart Alert berbasis radius, rekap jawaban warga ("Aman / Menuju pos / Butuh bantuan"), laporan korban dan pengungsi, tugas mitigasi, sirene IoT |
| **Perangkat dusun** (sirene) | Membunyikan sirene saat ada peringatan, juga untuk warga yang tidak memegang HP | Firmware ESP32 lewat MQTT: lampu per level, sirene, tombol konfirmasi |

Banyak warga di lereng gunung adalah orang tua. Karena itu tampilannya satu untuk semua orang: huruf besar, tombol besar (minimal 44 px), setiap level ditandai warna **dan** ikon **dan** angka Romawi **dan** nama level, serta semua kartu penting bisa dibacakan.

---

## 2. Coba langsung tanpa instalasi

| | |
|---|---|
| **Alamat aplikasi** | **https://magnovac.onrender.com** |
| **Akun petugas** | nama pengguna dan kata sandi ada di formulir pengumpulan |
| **APK Android** | **https://magnovac.onrender.com/magnovac.apk** (juga dari **Menu → Unduh aplikasi Android** di dalam aplikasi) |

Catatan untuk juri:
- Server gratis Render "tidur" bila sepi. Pembukaan pertama bisa makan waktu sekitar 1 menit; setelah itu normal.
- Aplikasi memakai **data Live MAGMA** bila tersedia. Untuk melihat semua fitur peringatan tanpa menunggu gunung naik status, masuk sebagai petugas lalu pilih **Sumber Data → Simulasi**. Semua yang tampil dalam mode ini diberi label **LATIHAN**.

---

## 3. Tur singkat: tampilan warga

1. **Pilih lokasi.** Tekan **Gunakan GPS**, atau buka **Menu** lalu pilih salah satu wilayah contoh (mis. *Desa Tegalmulyo, Kemalang, Klaten*). Aplikasi mencari gunung api dalam radius dampak dari lokasi itu.
2. **Beranda.** Kartu gunung menampilkan level resmi, jarak rumah dari puncak, dan arah angin. Tekan tombol panah kuning untuk membuka detail.
3. **Tab Ringkasan.** Status dalam satu kalimat, tombol besar **Dengarkan ringkasan untuk saya**, dan peringatan pintar bila ada.
4. **Tab Laporan.** Laporan pengamatan resmi PVMBG (teks rekomendasi tampil utuh, tidak diubah).
5. **Tab Seismogram.** Kartu **Kabar Getaran**: jumlah gempa dari laporan PVMBG diterjemahkan ke bahasa sehari-hari ("gempa dari gunung" vs "gempa dari patahan bumi"), ditambah tren 14 hari dan gambar seismogram stasiun dengan panduan cara membacanya.
6. **Tab Zona & Peta.** Posisi rumah terhadap **zona bahaya resmi** (dibaca dari rekomendasi PVMBG), prakiraan **hujan & lahar** 24 jam, dan peta KRB.
7. **Simulasi evakuasi** (tombol di beranda): latihan langkah demi langkah dan kartu **Rencana Siaga Keluarga**. Isi siapa saja di rumah, kendaraan, dan pendamping; aplikasi menyusun rencana yang bisa dibacakan dan dibagikan ke keluarga lewat WhatsApp. Isian hanya disimpan di HP warga.
8. **Peringatan darurat.** Bila petugas mengirim Smart Alert dan rumah warga berada di dalam radiusnya, muncul layar penuh dengan bunyi, getar, dan suara. Warga menjawab **Saya aman / Menuju pos / Butuh bantuan**.

---

## 4. Tur singkat: dasbor petugas

Buka **Menu → Dasbor Admin**, lalu masuk dengan akun petugas.

1. **Ringkasan:** hal yang perlu ditindaklanjuti sekarang (warga yang minta bantuan, tren gempa yang naik).
2. **Sumber Data:** pilih **Live MAGMA** atau **Simulasi**. Di Simulasi pilih skenario *Eskalasi bertahap* dan tekan **Langkah berikutnya** untuk menaikkan level I → IV.
3. **Smart Alert:** pilih level, radius (km), pesan, dan centang **Bunyikan sirene dusun**. Hanya warga di dalam radius yang menerima.
4. **Kondisi Warga:** rekap jawaban warga dan siapa yang butuh dijemput.
5. **Korban & Pengungsi, Tugas Mitigasi, Pos & Zona Aman:** pencatatan lapangan. Laporan korban baru dianggap resmi setelah diverifikasi Admin Pusat.
6. **Sirene IoT:** status perangkat ESP32 (ONLINE/OFFLINE) dan konfirmasi dari tombol di perangkat.
7. **Akun Petugas:** tambah petugas wilayah (hanya bisa melihat gunungnya sendiri), nonaktifkan, atau ganti sandi.

Di HP, menu dasbor ada di navigasi bawah; menu lain di tombol **Lainnya**.

---

## 5. Simulasi sirene dusun dengan Wokwi (tanpa perangkat fisik)

Wokwi adalah simulator ESP32 di browser. ESP32 virtual dan server Magnovac bertemu di broker MQTT publik `broker.hivemq.com` dengan awalan topik `tukangrongsok-magnovac/`. Server deploy di Render sudah memakai broker ini, jadi langkah di bawah langsung tersambung ke aplikasi online.

> **Catatan:** simulasi Wokwi saat ini hanya untuk **Gunung Merapi** (perangkat `esp32-dusun-01`). Gunung lain tetap dipantau di aplikasi, tetapi belum punya sirene simulasi.

**Cara tercepat (untuk juri):** buka proyek yang sudah disimpan, **https://wokwi.com/projects/483255877333465089**, lalu langsung ke langkah 5. Tidak perlu login atau menyalin kode.

Atau buat sendiri dari awal:
1. Buka https://wokwi.com/projects/new/esp32 (boleh tanpa login).
2. Tab **sketch.ino**: hapus isinya, lalu tempel seluruh isi [`firmware/src/main.cpp`](firmware/src/main.cpp).
3. Tab **diagram.json**: ganti isinya dengan [`firmware/wokwi/diagram.json`](firmware/wokwi/diagram.json).
4. Tambah library: klik tab **Library Manager** → tombol **+** → cari dan pilih **PubSubClient**, **ArduinoJson**, dan **LiquidCrystal I2C**. (Atau buat file `libraries.txt` berisi isi [`firmware/wokwi/libraries.txt`](firmware/wokwi/libraries.txt).)
5. Tekan **▶ Start**. Selama menunggu, **semua lampu berkedip bersama** dan LCD menulis `GUNUNG MERAPI`. Begitu level dari server tiba, hanya lampu level yang menyala, LED biru menyala tetap, dan LCD menampilkan level (mis. `LEVEL III SIAGA` / `Merapi LIVE`). Serial Monitor mencatat setiap langkah (`[WiFi]`, `[MQTT]`, `[LEVEL]`, `[SIRENE]`, `[STATUS]` tiap 15 detik); ketik `s` untuk status, `a` untuk ACK, `t` untuk uji, `h` untuk bantuan.
6. Di https://magnovac.onrender.com → dasbor petugas → **Sirene IoT**, perangkat `esp32-dusun-01` berubah menjadi **ONLINE**.
7. Kirim **Smart Alert** dengan centang **Bunyikan sirene dusun** (atau naikkan level di Simulasi). LED di Wokwi mengikuti level: hijau (I), kuning (II), oranye (III), merah (IV). Di mode Simulasi lampu selalu berkedip, buzzer hanya berbunyi pendek di Level III–IV, dan sirene (LED merah besar lewat relay) tetap mati. Di mode Live sirene berbunyi **sekali selama 3 detik** di Level III (sebagai informasi, lampu oranye tetap menyala) dan terus-menerus di Level IV sampai tombol ACK ditekan.
8. Tekan tombol **biru (ACK)** di Wokwi dan tahan sebentar. Buzzer diam, dan dasbor mencatat "Konfirmasi diterima dari Pos Dusun Kaliadem".

| Komponen | Pin ESP32 | Fungsi |
|---|---|---|
| LED hijau, kuning, oranye, merah | GPIO 16, 17, 18, 19 | Level I–IV |
| LED biru | GPIO 2 | Tersambung ke MQTT |
| Buzzer | GPIO 26 | Nada peringatan |
| Tombol biru (ACK) / abu (TEST) | GPIO 27 / 14 | Diamkan sirene dan kirim konfirmasi / uji lokal |
| Modul relay (NPN) | GPIO 25 | Saklar sirene 12V (disimulasikan LED merah) |
| LCD 16x2 I2C (alamat 0x27) | SDA 21 / SCL 22 | Layar informasi: level, mode, status koneksi |

Catatan:
- Simulasi Wokwi gratis berjalan lebih lambat dari waktu nyata, sehingga koneksi MQTT kadang tersambung ulang. Firmware langsung menyambung lagi dan pesan tetap diterima.
- Broker publik tanpa sandi hanya untuk demo. Backend hanya menerima status dari perangkat yang terdaftar di **Sirene IoT**. Untuk perangkat lapangan pakai Mosquitto sendiri dengan sandi dan ACL (`docker-compose.yml`, folder `mosquitto/`).
- Perangkat nyata: jangan sambungkan sirene 12V/220V ke pin ESP32. Pakai relay atau MOSFET dengan catu daya terpisah.

Panduan lebih teknis ada di [`firmware/wokwi/README.md`](firmware/wokwi/README.md).

---

## 6. Aplikasi Android (APK)

- Unduh APK dari https://magnovac.onrender.com/magnovac.apk (atau **Menu → Unduh aplikasi Android**), buka di HP Android 6 atau lebih baru, dan izinkan *Instal dari sumber tidak dikenal*.
- APK membuka server https://magnovac.onrender.com (tidak ada data atau kredensial di dalam APK). Suara peringatan memakai mesin suara bawaan Android.
- Alternatif tanpa APK: buka alamat aplikasi di Chrome HP, lalu **⋮ → Tambahkan ke layar utama**.
- GPS hanya diminta saat warga menekan **Gunakan GPS**, dan hanya bekerja bila server memakai HTTPS.

Membangun APK sendiri (butuh JDK 21 dan Android SDK platform 35):
```bash
cd frontend
npm run build
CAP_SERVER_URL=https://alamat-aplikasi-anda npx cap sync android
cd android
./gradlew assembleDebug        # hasil: app/build/outputs/apk/debug/app-debug.apk
```

---

## 7. Menjalankan di komputer sendiri

Butuh **Python 3.11+** dan **Node.js 20+**.

1. Salin `.env.example` menjadi `backend/.env`. Isi `MAGMA_APP_ID` dan `MAGMA_SECRET_KEY` bila punya kredensial MAGMA Open API (tanpa kredensial aplikasi tetap jalan dalam mode Simulasi).
2. **Windows, cara cepat:** setelah dependensi terpasang (langkah 3, sekali saja), klik ganda `jalankan-dev.bat`. Skrip menghentikan server lama lalu membuka backend dan frontend.
3. **Manual (semua OS):**
   ```bash
   # Terminal 1: backend
   cd backend
   python -m venv .venv
   .venv\Scripts\activate          # Linux/macOS: source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn app.main:app --port 8000 --reload

   # Terminal 2: frontend
   cd frontend
   npm install
   npm run dev
   ```
4. Buka http://localhost:5173. Akun petugas lokal: `petugas` / `magnovac-posko-2026` (hanya untuk lokal; backend menolak sandi ini saat `APP_ENV=production`).

Dengan Docker: `docker compose up --build` menjalankan Mosquitto (dengan sandi dan ACL), backend, dan frontend.

---

## 8. Deploy ke Render

Repositori ini punya `Dockerfile` dan `render.yaml`: satu layanan web berisi backend dan frontend sekaligus, dengan HTTPS otomatis.

1. Buat akun di https://render.com dan sambungkan akun GitHub yang memiliki repositori ini.
2. **New → Blueprint**, pilih repositori `Magnovac`, cabang `main`. Render membaca `render.yaml`.
3. Isi variabel yang diminta:
   - `ADMIN_PASSWORD`: sandi akun `petugas` (buat yang panjang dan baru; jangan pakai sandi bawaan).
   - `MAGMA_APP_ID` dan `MAGMA_SECRET_KEY`: kredensial MAGMA Open API.
   - `SESSION_SECRET` dibuat otomatis oleh Render.
4. **Apply**. Build pertama sekitar 5–10 menit. Setelah status **Live**, buka `https://<nama-layanan>.onrender.com/api/health`; harus muncul `"status":"ok"` dan `"mqtt_connected":true`.
5. Bangun ulang APK dengan alamat tersebut (bagian 6) dan unggah ke Releases.

Catatan versi gratis: layanan tidur setelah 15 menit tanpa pengunjung, dan basis data SQLite kembali ke data awal setiap layanan dijalankan ulang (akun dari variabel lingkungan tetap ada).

---

## 9. Sumber data dan kejujuran data

| Data | Sumber |
|---|---|
| Level gunung, laporan pengamatan (VAR), rekomendasi, jumlah gempa, gambar seismogram, VONA, notifikasi erupsi, CCTV | **MAGMA Indonesia (PVMBG)**: Open API v2 lewat backend (kredensial hanya di server); bila API menolak, level, laporan, dan jumlah gempa dibaca dari halaman laporan publik MAGMA |
| Gempa bumi terkini | **BMKG** |
| Angin puncak dan prakiraan hujan | **Open-Meteo** (model, CC BY 4.0); bila Open-Meteo menolak, hujan dari **MET Norway** (CC BY 4.0) dan arah abu tetap dari laporan PVMBG |
| Pos evakuasi, perangkat, laporan korban | Input petugas dan warga |

Prinsip yang dipegang:
- Angka hanya ditampilkan bila berasal dari sumber di atas, lengkap dengan sumber dan waktunya. Bila belum termuat, aplikasi menulis **"belum tersedia"**, bukan angka perkiraan.
- Teks rekomendasi PVMBG ditampilkan utuh. Olahan aplikasi (tren gempa, posisi terhadap zona, rencana keluarga) selalu ditulis sebagai olahan, bukan status resmi.
- Mode Simulasi selalu bertanda **LATIHAN** dan tidak pernah tercampur dengan data Live.
- Login ke MAGMA paling banyak sekali per jam, data di-cache, dan ada jeda antarpanggilan.
- Lokasi warga dibulatkan (±100 m) sebelum dikirim ke server.

Rincian sumber setiap angka: [`docs/PRD.md`](docs/PRD.md) bagian 6b. Lisensi pihak ketiga: [`docs/OPEN_SOURCE_LICENSES.md`](docs/OPEN_SOURCE_LICENSES.md).

---

## 10. Pengujian

| Perintah | Yang diuji |
|---|---|
| `cd backend && .venv\Scripts\python -m pytest` | Backend: aturan anti-alarm palsu, akses petugas per wilayah, zona bahaya, tren gempa, cuaca |
| `cd frontend && npm run build` | Pemeriksaan tipe TypeScript dan build |
| `cd frontend && npm run test:logic` | Pengucapan suara, zona bahaya, hujan-lahar, kabar getaran, rencana keluarga |
| `cd frontend && npx playwright test` | Alur lengkap warga dan petugas, audit aksesibilitas axe-core (desktop dan HP 360 px), semua menu dasbor petugas |

Uji E2E butuh backend dan frontend sudah berjalan. Bila sandi petugas lokal bukan bawaan, isi `E2E_ADMIN_PASSWORD`. CI GitHub Actions menjalankan pytest, build, cek logika, dan `npm audit` di setiap push.

---

## 11. Struktur folder

```
backend/      FastAPI + SQLite: klien MAGMA, aturan level, Smart Alert, MQTT
frontend/     React + Vite: tampilan warga dan dasbor petugas; android/ = proyek APK (Capacitor)
firmware/     ESP32 (PlatformIO) dan berkas Wokwi
mosquitto/    Konfigurasi broker MQTT untuk perangkat lapangan
docs/         PRD, desain, skrip demo, lisensi, tangkapan layar
Dockerfile, render.yaml   Deploy satu layanan ke Render
```

---

## 12. Batasan yang diketahui

- Nama pos pengungsian, rute dusun, dan perangkat sirene di basis data awal adalah **contoh data** (berlabel "contoh data") dan harus diganti sesuai dokumen BPBD sebelum dipakai di lapangan.
- Gambar seismogram tergantung ketersediaan dari MAGMA per stasiun. Merapi tidak punya helicorder di MAGMA (dipantau BPPTKG).
- Rekomendasi PVMBG, zona bahaya, dan tren kegempaan butuh API MAGMA (login, dibatasi sekali per jam). Per 13 Des 2026 API itu menolak kredensial server, jadi kartu zona menulis "belum termuat" alih-alih menebak; level, laporan, dan Kabar Getaran tetap dari halaman laporan publik MAGMA.
- Kualitas suara tergantung suara bahasa Indonesia yang terpasang di HP atau komputer.
- APK belum diuji di semua merek HP; sudah diuji di emulator Android 15.

---

## 13. Lisensi

Kode Magnovac berlisensi **MIT** ([`LICENSE`](LICENSE)). Data MAGMA Indonesia (PVMBG), BMKG, Open-Meteo (CC BY 4.0), MET Norway (CC BY 4.0), dan OpenStreetMap (ODbL) mengikuti ketentuan pemiliknya.
