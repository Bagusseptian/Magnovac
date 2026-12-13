# Sirene ESP32 di Wokwi (simulasi, tanpa perangkat fisik)

Backend Magnovac dan ESP32 di Wokwi bertemu di broker MQTT publik **broker.hivemq.com:1883**
dengan awalan topik khusus tim `tukangrongsok-magnovac/`. Tidak perlu memasang Mosquitto atau Docker.

> **Saat ini simulasi Wokwi hanya untuk Gunung Merapi** (`VOLCANO_ID = "merapi"`, perangkat `esp32-dusun-01`).

## 1. Backend
Di `backend/.env`:

```
MQTT_HOST=broker.hivemq.com
MQTT_PORT=1883
MQTT_SERVER_USER=
MQTT_SERVER_PASS=
MQTT_TOPIC_PREFIX=tukangrongsok-magnovac
```

Jalankan ulang `jalankan-dev.bat`, lalu cek `http://localhost:8000/api/health` → `"mqtt_connected": true`.

## 2. Wokwi di browser (wokwi.com)
Proyek siap pakai (sudah berisi kode, rangkaian, dan library): https://wokwi.com/projects/483255877333465089 → tekan ▶.

Membuat dari awal:
1. Buka https://wokwi.com/projects/new/esp32
2. Tab `sketch.ino`: hapus isinya, tempel seluruh isi `firmware/src/main.cpp`.
3. Tab `diagram.json`: ganti dengan isi `firmware/wokwi/diagram.json` (LED Level I–IV, buzzer, 2 tombol, LCD 16x2).
4. Tambah file `libraries.txt` (tombol ▾ di samping tab → New file) berisi isi `firmware/wokwi/libraries.txt`.
5. Klik ▶ Start. Di Serial Monitor tunggu `[MQTT] Terhubung & subscribe QoS 1 aktif.` lalu `[LEVEL] merapi Level ...`.

## Membaca perangkat
- **Semua lampu berkedip bersama** (termasuk LED biru) = belum menerima level dari server. LCD: `GUNUNG MERAPI` +
  status sambungan (`WiFi menyambung` / `MQTT menyambung` / `Tunggu server..`).
- Setelah level tiba: hanya lampu level yang menyala, LED biru tetap menyala, LCD menampilkan `LEVEL III SIAGA` dan
  `Merapi LIVE` / `Merapi LATIHAN` (+ `ACK` setelah tombol ditekan).
- **Sirene:** Level III berbunyi **sekali selama 3 detik** sebagai informasi lalu diam (lampu oranye tetap menyala).
  Level IV berbunyi terus sampai ACK. Mode Latihan hanya bunyi pendek buzzer; relay sirene tidak pernah aktif.

## Serial Monitor (115200)
Log berawalan `[WiFi]`, `[MQTT]` (termasuk arti kode gagal), `[MQTT RX]`, `[LEVEL]`, `[SIRENE]`, `[ACK]`, dan
`[STATUS]` tiap 15 detik. Ketik di kolom Serial Monitor: `s` status sekarang, `a` ACK, `t` uji lampu & bunyi, `h` bantuan.

Waktu tunggu: simulasi Wokwi di browser sering berjalan hanya 5–30% dari kecepatan nyata, jadi Wi-Fi + MQTT bisa
memakan 20–60 detik. Firmware menyebut kanal 6 untuk `Wokwi-GUEST` agar tidak memindai Wi-Fi; setelah tersambung,
server mengirim level terkini dalam ±1 detik.

## Komponen rangkaian (diagram.json)
| Komponen | Pin ESP32 | Fungsi |
|---|---|---|
| LED hijau/kuning/oranye/merah + resistor 220 Ω | GPIO 16/17/18/19 | Level I–IV |
| LED biru + resistor 220 Ω | GPIO 2 | Tersambung ke MQTT |
| Buzzer | GPIO 26 | Nada peringatan |
| Tombol ACK (biru) / TEST (abu) | GPIO 27 / 14 | Diamkan sirene + konfirmasi / uji lokal |
| LCD 16x2 I2C, alamat 0x27 | SDA 21 / SCL 22 | Level, mode, status sambungan |
| Modul relay (transistor `npn`: IN HIGH = NO tersambung; `pnp` justru aktif saat IN LOW) | GPIO 25 | Saklar sirene |
| LED merah "SIRENE 12V (simulasi)" + resistor 220 Ω | lewat relay NO dari 5V | Pengganti sirene 12V |

Di perangkat nyata: relay/MOSFET menggerakkan sirene 12V dengan catu daya terpisah (jangan dari pin ESP32).

## 3. Uji
- Dasbor Admin → **Sirene IoT**: perangkat `esp32-dusun-01` berstatus ONLINE.
- **Smart Alert** dengan centang "Bunyikan sirene dusun" (otomatis tercentang di Mode Simulasi): layar
  darurat muncul di HP warga dan sirene Wokwi berbunyi bersamaan.
- Tekan **Uji notifikasi**, atau putar skenario di **Sumber Data** (Mode Simulasi): LED & buzzer di Wokwi
  mengikuti level (I hijau … IV merah + sirene).
- Tombol biru di Wokwi = ACK (diamkan sirene); konfirmasinya muncul di dasbor.

## Catatan keamanan
Broker publik tanpa sandi: siapa pun yang tahu nama topik bisa membaca/mengirim pesan. Hanya untuk demo
simulasi. Backend hanya menerima status/ACK dari perangkat yang sudah terdaftar di Dasbor Admin → Sirene IoT
(`esp32-dusun-01` sudah terdaftar); ID perangkat lain wajib didaftarkan dulu. Untuk perangkat lapangan pakai Mosquitto sendiri (`docker-compose.yml`, autentikasi + ACL),
isi `MQTT_USER`/`MQTT_PASS` di firmware dan kosongkan `TOPIC_PREFIX`/`MQTT_TOPIC_PREFIX`.

Alternatif: ekstensi **Wokwi for VS Code** memakai `firmware/wokwi/wokwi.toml` dan firmware hasil
`pio run -e esp32dev` (butuh lisensi Wokwi gratis).
