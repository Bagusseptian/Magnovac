# Skrip Demo 5 Menit — Magnovac (Kenali Risikonya, Siapkan Responsnya) (`docs/DEMO.md`)

**Persiapan sebelum demo dimulai:**
1. Jalankan seluruh stack (`docker compose up`) atau backend + frontend lokal + simulator perangkat virtual:
   `python firmware/virtual_device.py --device-id esp32-dusun-01 --auto-ack`
2. Buka `http://localhost:5173` di peramban. Pastikan bilah atas menunjukkan **Mode Simulasi** dengan pita garis diagonal ungu tinta dan perangkat `esp32-dusun-01` berstatus **Terhubung**.

---

## Menit 0:00 – 1:00 | Orientasi Warga & Pemisahan Mode
- Tunjukkan pita status penuh lebar di bagian atas halaman dan jelaskan bahwa keterangan resmi tetap merujuk PVMBG, BNPB, dan BPBD setempat.
- Tunjukkan bahwa saat **Mode Simulasi** aktif, pita ungu bergaris diagonal tetap menempel di tepi atas dan seluruh data terpisah dari mode Live.
- Perlihatkan panel **Parameter set** dan **Kondisi terkini** pada Blok 1 (*Pantauan gunung*), termasuk arah angin serta ambang notifikasi IoT.

## Menit 1:00 – 2:30 | Eskalasi Bertahap (Level I → IV) & Perangkat IoT + ACK
- Pada **Kendali skenario simulasi**, pilih *Eskalasi bertahap (Level I ke Level IV)*, kecepatan **10x**, lalu klik **Putar skenario**.
- Amati validasi 2 siklus: pembacaan pertama naik level menahan status pada siklus ke-1, dan baru mengonfirmasi perubahan pada siklus ke-2.
- Saat mencapai **Level III (Siaga)** dan **Level IV (Awas)**:
  - Pita puncak halaman berubah warna (Oranye lalu Merah) dengan bentuk ikon berbeda (belah ketupat → oktagon).
  - Pada terminal `virtual_device.py` (atau perangkat ESP32/Wokwi), notifikasi MQTT QoS 1 masuk dengan pola `SIM_BLINK_CHIRP_L3` dan `SIM_BLINK_RAPID_CHIRP_L4` (berkedip putus-putus tanpa sirine penuh).
  - Setelah `virtual_device.py` mengirim ACK (atau tombol fisik ACK ditekan), kolom **ACK terakhir** pada tabel *Perangkat peringatan warga* di dashboard langsung memperbarui jam konfirmasi.

## Menit 2:30 – 3:30 | Ganti Profil (Anak, Dewasa, Disabilitas)
- Klik profil **Anak**: perhatikan font berganti ke *Andika*, kalimat pendek sehari-hari, tanpa istilah teknis, dan tidak memuat ulang halaman.
- Klik profil **Disabilitas**: perhatikan target sentuh menjadi lebih besar (`56 px`), tombol **Putar suara** (Web Speech API `id-ID`) dengan kontrol jeda dan kecepatan (`0.8x / 1.0x / 1.25x`), serta pengumuman otomatis saat level berubah.
- Klik kembali **Dewasa** untuk tampilan tabel parameter ringkas dan lengkap.

## Menit 3:30 – 4:15 | Latihan Evakuasi
- Masuk ke blok **Simulasi evakuasi**, pilih skenario *Latihan evakuasi cepat darurat di Level IV (Awas)*.
- Klik **Mulai latihan** (toast `"Latihan dimulai"` muncul), centang butir tas siaga pada **Checklist kesiapan**, lalu klik **Simpan hasil latihan** untuk melihat ringkasan hasil latihan tanpa menyentuh data live.

## Menit 4:15 – 5:00 | Mode Fokus Agri & Uji Ketahanan
- Nyalakan sakelar **Fokus Agri** di bilah kontrol global, lalu buka blok **Edukasi dan mitigasi**.
- Tunjukkan bagian **Fokus pertanian dan peternakan** (dampak ke tanaman pangan/hortikultura, pakan dan air minum ternak, mesin/pompa irigasi, serta langkah pembersihan lahan pasca-abu).
- Tutup demo dengan beralih ke **Live PVMBG** dan menekan **Uji notifikasi** untuk menunjukkan dialog konfirmasi pengaman sebelum sinyal live dikirim.
