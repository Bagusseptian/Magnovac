# Skrip Demo 3 Menit — Magnovac v2.4 (Kenali Risikonya, Siapkan Responsnya) (`docs/DEMO.md`)

Alur utama: **level naik → layar darurat di HP warga + sirene dusun → warga menjawab → petugas melihat rekap → latihan diakhiri**.

## Persiapan (sebelum merekam)
1. Jalankan backend + frontend (`jalankan-dev.bat` di Windows, atau `docker compose up`). Cek `http://localhost:8000/api/health` → `"mqtt_connected": true`.
2. Jalankan sirene ESP32 di **Wokwi** (langkah di `firmware/wokwi/README.md`) sampai Serial Monitor menulis `[MQTT] Terhubung` dan LED biru "MQTT" menyala. Alternatif tanpa Wokwi: `python firmware/virtual_device.py --device-id esp32-dusun-01 --auto-ack`.
3. (Opsional) Buka **HiveMQ WebSocket Client** (`https://www.hivemq.com/demos/websocket-client/`), *subscribe* `tukangrongsok-magnovac/#` untuk menampilkan pesan MQTT yang mengalir. Jangan memakai bagian *Publish*.
4. Siapkan dua jendela: **Tampilan Warga** (ukuran HP 360px, lokasi *Pakem, Sleman*) dan **Dasbor Petugas** (login).
5. Dasbor → **Sumber Data** → pastikan **Simulasi** aktif, lalu klik **Ulang dari awal** agar mulai dari Level I. Izinkan suara di jendela warga (klik sekali di halaman, 🔔 Bunyi aktif).

---

## 0:00 – 0:25 | Kenali risikonya (warga)
- Beranda warga: nama gunung, level, jarak lokasi ke puncak, batas KRB, dan **"Sumber: MAGMA Indonesia, PVMBG"** + waktu pembaruan.
- Tekankan: Magnovac **bukan kanal peringatan resmi PVMBG**; data resmi ditampilkan apa adanya. Label **Simulasi** terlihat jelas.

## 0:25 – 0:45 | Petugas memutar skenario latihan
- Dasbor Petugas → **Sumber Data** → skenario **"Skenario darurat cepat (Level III ke Level IV)"** → **Putar skenario**.
- Jelaskan validasi **2 siklus**: level baru dikonfirmasi setelah dua pembacaan berturut-turut, tidak dari satu lonjakan.

## 0:45 – 1:30 | Siapkan responsnya: layar darurat + sirene dusun
- Saat Level IV terkonfirmasi, jendela warga otomatis menampilkan layar darurat **"LATIHAN · SEGERA MENGUNGSI"**: nada peringatan, suara pembaca yang diulang, jarak ke pusat peringatan, dan **pos evakuasi terdekat** beserta arahnya.
- Di Wokwi, **LED merah Level IV berkedip dan buzzer berbunyi** (pola latihan `SIM_BLINK_RAPID_CHIRP_L4`; relay sirene besar sengaja tidak menyala saat latihan). Bila HiveMQ dibuka, tunjukkan pesan `.../gunung/merapi/notif`.
- Tekan **tombol ACK** di Wokwi → dasbor menampilkan konfirmasi dari `esp32-dusun-01`.

## 1:30 – 2:00 | Warga menjawab, petugas melihat rekap
- Di layar darurat warga, tekan **Butuh Bantuan** (atau **Saya Aman**). Layar dan tombol 🔔 hilang, notifikasi "konfirmasi tercatat" muncul.
- Dasbor (HP: tombol **Warga** di navigasi bawah, berlencana merah) → **Kondisi Warga**: rekap Aman / Menuju pos / Butuh bantuan, nama, wilayah, jarak, dan titik di peta. Lokasi warga dibulatkan ±100 m.

## 2:00 – 2:30 | Smart Alert manual + sirene (satu tombol)
- Dasbor → **Smart Alert** → **Latihan Level III**, radius 20 km, centang **"Bunyikan sirene dusun"** → **Kirim Smart Alert + Sirene**.
- Tunjukkan bahwa di **Mode Live** pilihan sirene **tidak tercentang otomatis** dan ada peringatan "sirene di lapangan benar-benar berbunyi".

## 2:30 – 2:50 | Peringatan tepat sasaran (geo-targeting)
- Di jendela warga, ganti lokasi ke **Kota Magelang** (±26 km dari puncak Merapi): **tidak ada** perintah mengungsi karena di luar radius 20 km, dan Kota Magelang justru menjadi tempat tujuan mengungsi (GOR Samapta).

## 2:50 – 3:00 | Latihan selesai
- Dasbor → **Sumber Data** → **Ulang dari awal**: status kembali Level I, alert latihan ditutup, layar warga bersih, dan **LED Wokwi kembali ke Level I (hijau)**.
- Penutup: "Magnovac — Kenali Risikonya, Siapkan Responsnya."

---

**Catatan jujur untuk juri**
- Demo sirene memakai broker MQTT publik tanpa sandi (khusus simulasi). Perangkat lapangan memakai Mosquitto sendiri dengan sandi dan ACL (`docker-compose.yml`, `mosquitto/`).
- Peringatan web tidak dapat menembus mode senyap HP (berbeda dengan *cell broadcast*); karena itu sirene dusun tetap penting.
