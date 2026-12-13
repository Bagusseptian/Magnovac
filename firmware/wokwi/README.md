# Sirene ESP32 di Wokwi (simulasi, tanpa perangkat fisik)

Backend Magnovac dan ESP32 di Wokwi bertemu di broker MQTT publik **broker.hivemq.com:1883**
dengan awalan topik khusus tim `tukangrongsok-magnovac/`. Tidak perlu memasang Mosquitto atau Docker.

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
3. Tab `diagram.json`: ganti dengan isi `firmware/wokwi/diagram.json` (LED Level I–IV, buzzer, 2 tombol).
4. Tambah file `libraries.txt` (tombol ▾ di samping tab → New file) berisi isi `firmware/wokwi/libraries.txt`.
5. Klik ▶ Start. Di Serial Monitor tunggu `[MQTT] Terhubung & subscribe QoS 1 aktif.`

## Komponen rangkaian (diagram.json)
| Komponen | Pin ESP32 | Fungsi |
|---|---|---|
| LED hijau/kuning/oranye/merah + resistor 220 Ω | GPIO 16/17/18/19 | Level I–IV |
| LED biru + resistor 220 Ω | GPIO 2 | Tersambung ke MQTT |
| Buzzer | GPIO 26 | Nada peringatan |
| Tombol ACK (biru) / TEST (abu) | GPIO 27 / 14 | Diamkan sirene + konfirmasi / uji lokal |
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
