# Spesifikasi Desain & Token (`docs/DESAIN.md`)

> **Catatan (11 Des 2026):** dokumen ini rancangan awal. Acuan desain yang berlaku ada di `docs/DESIGN_SYSTEM.md`. Bagian tentang tiga profil (*Anak/Dewasa/Disabilitas*) sudah tidak berlaku: aplikasi kini memakai satu tampilan inklusif untuk semua pengguna.

Arah visual aplikasi bertumpu pada dunia nyata **pos pengamatan gunung api, laporan PVMBG, rambu peringatan bencana, serta material abu vulkanik dan basalt**.

---

## 1. Design Tokens (CSS Variables)

Seluruh warna, tipografi, spasi, dan radius dikendalikan terpusat dari `frontend/src/styles/tokens.css`. Variabel semantik siap untuk tema gelap (`[data-theme="dark"]`) walaupun fase awal memakai mode terang sebagai tampilan aktif utama.

### 1.1 Token Warna & Hasil Audit Kontras (WCAG 2.1)

| Token CSS | Nilai Hex | Peran | Pasangan Teks & Rasio Kontras Terhitung |
| :--- | :--- | :--- | :--- |
| `--color-bg` | `#E3E6E5` | Abu Pagi (latar utama) | Teks `--color-text` (`#1E2A2F`): **11,71 : 1** (AAA) |
| `--color-surface` | `#F6F7F6` | Kertas Abu (permukaan tabel/panel) | Teks `--color-text` (`#1E2A2F`): **13,70 : 1** (AAA) |
| `--color-surface-muted` | `#D7DCDA` | Permukaan sekunder baris/batas tenang | Teks `#1E2A2F`: **10,59 : 1** (AAA) |
| `--color-border` | `#AEB7B4` | Garis pemisah struktural | — |
| `--color-text` | `#1E2A2F` | Basalt (teks utama, bukan hitam murni) | — |
| `--color-text-muted` | `#435258` | Teks pendukung/keterangan | Pada `#F6F7F6`: **7,35 : 1** (AAA) |
| `--color-action` | `#1F5F7A` | Biru Kawah (tombol aksi & cincin fokus) | Teks `#FFFFFF`: **7,06 : 1** (AAA); pada `#F6F7F6`: **6,57 : 1** (AA, AAA-Large) |
| `--color-action-text` | `#174B61` | Tautan & teks aksi khusus profil Disabilitas | Pada `#F6F7F6`: **8,59 : 1** (AAA normal) |
| `--color-level-1` | `#2E7D4F` | Level I — Normal | Teks `#FFFFFF`: **5,05 : 1** (AA normal, **AAA-Large** `>=19px bold`) |
| `--color-level-2` | `#E0B000` | Level II — Waspada | Teks `#1E2A2F` (Basalt): **7,27 : 1** (AAA). *Dilarang pakai teks putih (2,02:1 gagal)* |
| `--color-level-3` | `#E8720C` | Level III — Siaga | Teks `#1E2A2F` (Basalt): **4,79 : 1** (AA normal, **AAA-Large** `>=19px bold`). *Teks putih hanya 3,07:1 (gagal teks kecil)* |
| `--color-level-4` | `#C62828` | Level IV — Awas | Teks `#FFFFFF`: **5,62 : 1** (AA normal, **AAA-Large** `>=19px bold`) |
| `--color-sim` | `#5B4B8A` | Ungu Tinta (mode Simulasi + pola diagonal) | Teks `#FFFFFF`: **7,45 : 1** (AAA) |

**Penyesuaian Profil `disabilitas` (Wajib WCAG AAA untuk teks utama & kontrol):**
- Teks isi dan label menggunakan `#1E2A2F` di atas `#F6F7F6` (**13,70:1**) atau `#E3E6E5` (**11,71:1**).
- Teks pada pita level menggunakan ukuran besar tebal (`>= 1.25rem / 20px bold`) sehingga rasio `4,79:1`–`7,27:1` memenuhi **WCAG AAA Large (`>= 4,5:1`)** tanpa mengubah hex palet wajib, ditambah ikon bentuk geometris unik per level (lingkaran=I, segitiga=II, belah ketupat=III, oktagon=IV) sehingga informasi tidak pernah bergantung pada warna.

### 1.2 Token Tipografi

| Token | Nilai | Penggunaan |
| :--- | :--- | :--- |
| `--font-display` | `'Archivo', sans-serif` (semi-condensed `font-stretch: semi-condensed`) | Judul blok, angka data status, label level |
| `--font-body-default` | `'Atkinson Hyperlegible Next', sans-serif` | Profil Dewasa & Disabilitas |
| `--font-body-child` | `'Andika', sans-serif` | Profil Anak |
| `--text-measure` | `68ch` (di bawah batas 80 karakter) | Panjang baris teks panjang |
| `--leading-body` | `1.55` (Dewasa), `1.8` (Anak), `1.7` (Disabilitas) | Keterbacaan sesuai profil |
| `--text-base` | `1rem` (Dewasa), `1.125rem` (Anak), `1.1875rem` (Disabilitas) | Ukuran dasar |

### 1.3 Token Spasi, Radius, Target Sentuh & Gerak

| Token | Nilai | Keterangan |
| :--- | :--- | :--- |
| `--space-1` .. `--space-8` | `4px, 8px, 12px, 16px, 24px, 32px, 48px, 64px` | Skala 4px konsisten |
| `--radius-none` / `--radius-sm` / `--radius-md` | `0px` (pita penuh), `4px` (tabel/input/tombol rambu), `6px` (panel) | Sudut tegas bergaya rambu bencana, tidak bulat seragam |
| `--tap-min` | `44px` (Dewasa), `56px` (Anak & Disabilitas) | Target sentuh minimum |
| `--focus-ring` | `3px solid #1F5F7A` + `outline-offset: 2px` | Fokus keyboard selalu jelas |
| `--transition-level` | `220ms ease-out` (atau `0ms` bila `prefers-reduced-motion: reduce`) | Satu-satunya gerak terencana pada transisi pita level |

---

## 2. Prinsip Desain & Tiga Profil

1. **Satu momen utama:** Pita level penuh lebar di puncak halaman mengambil warna level aktif, menampilkan bentuk ikon level + kalimat status resmi warga (contoh: `"Gunung Merapi berstatus Siaga (Level III) sejak 12.00 WIB."`).
2. **Penanda permanen mode Simulasi:** Saat mode `SIMULATION` aktif, muncul pita pola garis diagonal `#5B4B8A` selebar penuh di atas bilah kontrol + latar tepi bilah bertanda `[SIMULASI]` sehingga pengguna tidak dapat keliru dengan kejadian nyata.
3. **Kontras antar-profil bukan sekadar ukuran huruf:**
   - **Anak:** font `Andika`, maksimal ~12 kata per kalimat, satu langkah per layar pada alur panduan, ikon SVG besar, tanpa istilah teknis.
   - **Dewasa:** font `Atkinson Hyperlegible Next`, ringkas namun lengkap (tabel parameter set, panel Kondisi terkini, daftar perangkat IoT, jalur evakuasi, mitigasi rumah tangga).
   - **Disabilitas:** target sentuh minimum `56px`, teks tautan `#174B61` (AAA), pemutar suara Web Speech API (`id-ID`) dengan tombol putar/jeda dan pengatur kecepatan (`0.8x`, `1.0x`, `1.25x`), pengumuman perubahan level otomatis lewat `aria-live="assertive"`, navigasi keyboard penuh (`Skip to content`, urutan tab logis), dukungan `navigator.vibrate`, dan takarir pada pemutar video.
   - Berpindah profil memperbarui state React/URL secara langsung **tanpa memuat ulang halaman** dan mempertahankan blok aktif serta posisi gulir pengguna.

---

## 3. Wireframe ASCII (Desktop & Seluler)

### 3.1 Desktop (`>= 1024px`) — Rel Navigasi Kiri + Area Utama Dua Kolom

```text
+======================================================================================+
| [/// POLA DIAGONAL UNGU TINTA #5B4B8A (HANYA SAAT SIMULASI) ///] MODE SIMULASI AKTIF |
+======================================================================================+
| [Lencana Mode: LIVE/SIM] | Data: 2 mnt lalu | IoT: Terhubung (2 online)              |
| Profil: [Anak][Dewasa][Disabilitas] | Sakelar: [Fokus Agri] [Evakuasi] [Gamifikasi]  |
+======================================================================================+
| [IKON BENTUK] GUNUNG MERAPI BERSTATUS SIAGA (LEVEL III) SEJAK 12.00 WIB   [SUARA TTS]|
+------------------+-----------------------------------+-------------------------------+
| NAVIGASI (4 BLOK)| KOLOM KIRI (KONDISI & PENJELASAN) | KOLOM KANAN (TINDAKAN)        |
|                  |                                   |                               |
| > Pantauan gunung| [Blok 1: Pantauan gunung]         | [Kontrol Sumber & Replay]     |
|   Simulasi evak. |  Tabel Parameter Set:             |  Skenario: [eskalasi_bertahap]|
|   Edukasi & mit. |  - Radius aman: 5 km (contoh data)|  [Putar] [Jeda] [1x|10x|60x]  |
|   (Gamifikasi)   |  - Arah angin: Tenggara           |                               |
|                  |                                   | [Perangkat IoT & Uji]         |
|                  |  Kondisi terkini:                 |  [Uji notifikasi (Simulasi)]  |
|                  |  - Pembaruan: 14:20 WIB           |  Daftar Perangkat:            |
|                  |  - Selisih level: +1 (II -> III)  |  - Pos Dusun A | ONLINE | ACK |
|                  |  - Dampak abu: Sektor tenggara    |  - Pos Dusun B | OFFLINE      |
|                  |  - Ambang IoT: Aktif (Level III)  |                               |
|                  |  - Peringatan Agri: Aktif         | [Catatan Kejadian Terbaru]    |
+------------------+-----------------------------------+-------------------------------+
```

**Blok 2 — Simulasi Evakuasi (Desktop):**
```text
+------------------+-----------------------------------+-------------------------------+
| > Simulasi evak. | [Pilih Skenario Latihan]          | [Titik Kumpul & Jalur Aman]   |
|                  | 1. Kenali tanda bahaya di dusun   |  Tabel Pos (Contoh Data BPBD) |
|                  | 2. Matikan listrik, tutup jendela |  [Checklist Kesiapan Tas]     |
|                  | 3. Menuju titik kumpul aman       |  [Hasil Latihan & Ringkasan]  |
+------------------+-----------------------------------+-------------------------------+
```

**Blok 3 — Edukasi dan Mitigasi (Desktop):**
```text
+------------------+-----------------------------------+-------------------------------+
| > Edukasi & mit. | [Dampak Utama]                    | [Langkah Penanggulangan]      |
|                  | - Lingkungan, Kesehatan,          | Tab Fase: Sebelum|Saat|Sesudah|
|                  |   Infrastruktur, Sumber air       | (Bahasa sesuai profil aktif)  |
|                  | [+ Jika Fokus Agri Aktif:]        |                               |
|                  | - Tanaman pangan & hortikultura   | [Galeri Video Edukasi]        |
|                  | - Pakan & air minum ternak        | Daftar video + takarir /      |
|                  | - Mesin/pompa irigasi & lahan     | tanda "Video belum tersedia"  |
+------------------+-----------------------------------+-------------------------------+
```

**Blok 4 — Gamifikasi (Muncul hanya jika sakelar aktif):**
```text
+------------------+-----------------------------------+-------------------------------+
| > Gamifikasi     | [Tantangan Skenario & Kuis]       | [Skor Lokal & Lencana]        |
|                  | Pertanyaan pilihan ganda          | Poin tersimpan di perangkat   |
|                  | dengan umpan balik langsung       | (Tanpa papan peringkat publik)|
+------------------+-----------------------------------+-------------------------------+
```

### 3.2 Seluler (`360px` – `767px`) — Pita Menempel + Satu Kolom + Navigasi Bawah

```text
+----------------------------------+
| [/// POLA SIMULASI ///]          |
| Mode: SIM | IoT: 2 Online        |
| Profil: [Anak][Dewasa][Disab.]   |
+----------------------------------+
| [PITA LEVEL MENEMPEL]            |
| [IKON] Siaga (Level III)         |
| Gunung Merapi sejak 12.00 WIB    |
+----------------------------------+
| [Isi Blok Aktif — 1 Kolom]       |
| - Kondisi terkini                |
| - Tabel parameter                |
| - Tombol tindakan (tinggi >=56px)|
| - Daftar perangkat IoT           |
| - Konten edukasi / latihan       |
|                                  |
+----------------------------------+
| [Keterangan resmi PVMBG/BNPB]    |
+----------------------------------+
| [Pantau] [Evakuasi] [Edukasi]    |
+----------------------------------+
```

---

## 4. Tinjauan Rencana Desain terhadap Daftar "Hindari"

| Butir Daftar "Hindari" | Status Rencana Kita & Penyesuaian yang Dilakukan |
| :--- | :--- |
| Latar krem hangat + serif kontras tinggi + aksen terakota / hitam + hijau/merah menyala / tata letak koran garis tipis | **Ditolak.** Menggunakan palet dingin mineral vulkanik: Abu Pagi `#E3E6E5`, Kertas Abu `#F6F7F6`, Basalt `#1E2A2F`, Biru Kawah `#1F5F7A`, plus sans-serif keterbacaan tinggi (`Atkinson Hyperlegible Next` / `Andika` / `Archivo`). |
| Kartu bulat seragam dengan bayangan abu yang sama, gradasi hiasan | **Dihindari.** Tidak memakai *drop shadow* kartu seragam maupun gradasi. Panel memakai batas rata `1px solid`, radius tegas (`4px`/`6px`), dan struktur mengikuti isi (tabel untuk parameter, daftar bernomor hanya untuk urutan evakuasi). |
| Label kapital berjarak di atas tiap judul (`TRACKING-WIDEST`), string meta bertitik tengah (`"A · B · C"`), label `"KATA — fragmen"`, panah `"→"` di tombol, monospace untuk semua label kecil, emoji, penomoran `01/02/03` non-urutan | **Dihindari total.** Label memakai kalimat biasa (*sentence case*), kontrol tanpa panah `"→"` dan tanpa ikon emoji (diganti ikon SVG sederhana yang punya makna level/aksi), tanpa string bertitik tengah, dan penomoran hanya muncul pada langkah evakuasi berurutan. |
| Menonjolkan satu kata di judul dengan italik atau warna lain | **Dihindari.** Judul ditulis utuh dengan satu gaya dan bobot yang konsisten. |
| Animasi masuk *fade-and-slide* tiap bagian & hover berlebihan | **Dihindari.** Satu-satunya transisi terencana adalah perubahan pita level (yang menghormati `prefers-reduced-motion`). |
| *Apakah ada elemen desain yang bisa dihasilkan generik untuk topik lain?* | **Tinjauan kritis:** Wireframe awal panel kontrol dan tombol uji sempat berisiko tampak seperti dashboard SaaS generik jika dibiarkan berupa deretan kartu metrik. Oleh karena itu, tata letak diubah mengikuti **struktur buletin pos pengamatan PVMBG**: pita status penuh di atas, tabel parameter semi-statis di kiri, panel tindakan & perangkat dusun di kanan, serta daftar kejadian tanpa kartu-kartu seragam. |
