# Design System Specification — Magnovac

> **Sistem:** Three-Layer Design Token Architecture (`Primitive -> Semantic -> Component`)  
> **Versi:** 2.3 (11 Des 2026)  
> **Sumber Token Kode:** `frontend/src/styles/tokens.css` & `frontend/src/styles/app.css`  
> **Target Standar:** WCAG 2.1 AA (`>= 4.5:1` teks normal) hingga AAA (`>= 7:1` pada Profil Disabilitas), responsif tanpa overflow dari `320px` (HP sempit) hingga `1920px+` (Desktop lebar).

---

## 1. Prinsip Desain & Kepatuhan Kebencanaan

1. **Kejelasan Mengalahkan Hiasan (*Clarity Over Decoration*):** Warga dalam kondisi darurat harus menangkap **Nama Gunung**, **Status PVMBG**, **Jarak Lokasi vs Batas KRB**, dan **Tindakan Konkret** dalam `<= 3 detik`.
2. **Multi-Sinyal Status Bahaya (*Never Color Alone*):** Setiap Level PVMBG selalu dikombinasikan dari **4 sinyal serempak**: Warna Semantik + Ikon Geometris Unik (`LevelShapeIcon`) + Label Angka Romawi (`I–IV`) + Nama Resmi (`Normal`, `Waspada`, `Siaga`, `Awas`).
3. **Atribusi Terlihat & Jujur:** Setiap kartu data gunung, laporan, gempa, maupun peringatan menyertakan label sumber **`MAGMA Indonesia, PVMBG`** beserta waktu pembaruan terakhir (`WIB`), tanpa menggunakan logo resmi instansi agar tidak menyerupai kanal resmi pemerintah.
4. **Reflow Nyata untuk Ponsel (`Mobile-First Reflow`):** Kolom berdampingan desktop (`minmax(0, 1fr)`) runtuh menjadi tumpukan vertikal rapi di `<= 960px`, tabel bertransformasi menjadi baris kartu bertumpuk di `<= 767px`, dan setiap halaman menyisakan `env(safe-area-inset-bottom)`.

---

## 2. Arsitektur Token 3 Lapis (*Three-Layer Tokens*)

```text
Layer 1: Primitive Tokens   --> Nilai mentah hex, ukuran px/rem, kurva bezier
            ↓
Layer 2: Semantic Tokens    --> Peran fungsional (permukaan, teks, batas aman/bahaya, fokus)
            ↓
Layer 3: Component Tokens   --> Variabel spesifik komponen (kartu status, alert, task, pin gempa)
```

### 2.1 Layer 1 — Primitive Tokens

#### A. Palet Warna Dasar & Atmosfer Pos Pengamatan
| Token | Nilai Hex | Peran Dasar |
|---|---|---|
| `--prim-navy-900` | `#132B57` | Tinta utama pada permukaan terang, tombol aktif navigasi |
| `--prim-slate-600` | `#4C5870` | Teks isi netral pada permukaan terang (`>= 7:1` di atas `#FFFFFF`) |
| `--prim-cloud-50` | `#F4F6FB` | Permukaan halus sekunder (kartu fakta & kotak informasi) |
| `--prim-cloud-100` | `#E5EAF3` | Hover permukaan halus & garis pemisah lembut |
| `--prim-white` | `#FFFFFF` | Permukaan kartu utama & teks kontras tinggi di latar gelap |
| `--prim-gold-500` | `#F7B917` | Aksen CTA utama & fokus interaktif pada tema gelap |
| `--prim-gold-600` | `#E39F05` | Status hover CTA emas |
| `--prim-cyan-400` | `#32C5FF` | Indikator lokasi pengguna & komponen telemetri |

#### B. Warna Fungsional Tingkat Aktivitas PVMBG & Kontras Tercapai
| Level | Nama Resmi | Token Aksen Utama | Warna Langit Beranda *(Top -> Bottom)* | Ikon Bentuk (`LevelShapeIcon`) |
|---|---|---|---|---|
| **Level I** | `Normal` | `--prim-level-1` (`#167B48` / `#127A43`) | `#0C4854 -> #106253 -> #136B49` | Lingkaran (`○`) |
| **Level II** | `Waspada` | `--prim-level-2-ink` (`#8A5E00`) / `#E0B000` | `#163974 -> #2D3D63 -> #6D4F12` | Segitiga (`△`) |
| **Level III** | `Siaga` | `--prim-level-3-ink` (`#B84D00`) / `#E8720C` | `#1D2552 -> #42253E -> #8C3810` | Belah Ketupat (`◇`) |
| **Level IV** | `Awas` | `--prim-level-4` (`#C62828` / `#B31D1D`) | `#1A112A -> #4B1520 -> #93191C` | Oktagon (`⯃`) |

> [!NOTE]
> Penggunaan teks putih (`#FFFFFF`) di atas lencana Level II memakai `--prim-level-2-ink` (`#8A5E00`) alih-alih kuning cerah agar rasio kontras tetap memenuhi WCAG AA (`>= 4.5:1`).

#### C. Skala Tipografi, Spasi, Radius & Gerak
| Kategori | Token | Nilai | Penggunaan |
|---|---|---|---|
| **Display Font** | `--font-display` | `'Montserrat', 'Archivo', system-ui, sans-serif` | Nama gunung, angka watermark, heading kartu |
| **Body Font** | `--font-body` | `'DM Sans', 'Atkinson Hyperlegible Next', system-ui, sans-serif` | Paragraf, tabel laporan, formulir, badge |
| **Child Font** | `--font-body` (`[data-profile='anak']`) | `'Andika', 'DM Sans', sans-serif` | Langkah pendek mudah baca untuk anak |
| **Fluid Scale** | `--text-sm` / `base` / `lg` / `xl` | `0.875rem` / `1rem` / `1.15rem` / `1.375rem` | Skala baca utama dengan `line-height: 1.55` |
| **Spacing** | `--space-1` s.d. `--space-10` | `4px, 8px, 12px, 16px, 20px, 24px, 32px, 40px` | Kelipatan konsisten `4px` / `8px` |
| **Radius** | `card` / `media` / `control` / `sm` | `26px` / `20px` / `12px` / `8px` | Kartu utama bulat lembut hingga kontrol presisi |
| **Motion** | `--ease-spring` / `--dur-med` | `cubic-bezier(0.22, 1, 0.36, 1)` / `320ms` | Transisi layar & drawer (hormat `prefers-reduced-motion` & tombol jeda) |

---

### 2.2 Layer 2 — Semantic Tokens

| Token Semantik | Nilai Pemetaan | Peran Fungsional |
|---|---|---|
| `--surface-card` | `var(--prim-white)` | Latar kartu utama beranda, detail, laporan, & panel tracker |
| `--surface-subtle` | `var(--prim-cloud-50)` | Latar sub-kartu fakta cepat, kotak pengamatan visual, daftar tugas |
| `--ink-strong` | `var(--prim-navy-900)` | Judul utama, label kolom, angka metrik |
| `--ink-body` | `var(--prim-slate-600)` | Teks penjelasan & deskripsi sekunder |
| `--ink-ok` / `--bg-ok` | `#0E5832` / `#EBF9F1` | Status aman luar KRB, konfirmasi diterima (`Ack`), tugas selesai |
| `--ink-warn` / `--bg-warn` | `#823C00` / `#FFF5EA` | Status waspada / dalam pengawasan / tugas dalam proses |
| `--ink-danger` / `--bg-danger` | `#B31D1D` / `#FEF2F2` | Status di dalam KRB merah, peringatan erupsi/VEN, tugas prioritas tinggi |
| `--ink-info` / `--bg-info` | `#075985` / `#F0F9FF` | Info kajian gempa bumi, zona poligon `my-location`, badge sumber |
| `--color-border` | `#C5D0E3` | Garis tepi panel dan pembatas baris |
| `--tap-min` | `44px` (`56px` di mode `Anak`/`Disabilitas`) | Ukuran minimum area sentuh seluruh tombol & tab |

---

### 2.3 Layer 3 — Component Tokens *(Termasuk Komponen Baru Magnovac)*

```css
:root {
  /* Kartu Status & Telemetri */
  --card-shadow: 0 22px 38px -14px rgba(15, 23, 68, 0.42);
  --cta-shadow: 0 10px 22px -6px rgba(199, 134, 0, 0.55);

  /* Smart Alert Banner & Acknowledgement Card */
  --alert-banner-bg: linear-gradient(135deg, rgba(19, 43, 87, 0.94), rgba(11, 24, 58, 0.96));
  --alert-banner-border: rgba(247, 185, 23, 0.65);
  --ack-btn-bg: #127A43;
  --ack-btn-bg-hover: #0E6135;
  --ack-done-bg: #EBF9F1;
  --ack-done-ink: #0E5832;

  /* Mitigation Tracker Task Status Badges */
  --task-todo-bg: #F1F5F9;
  --task-todo-ink: #334155;
  --task-prog-bg: #FEF3C7;
  --task-prog-ink: #8A5E00;
  --task-done-bg: #DCFCE7;
  --task-done-ink: #14532D;

  /* Earthquake Point Marker (Peta Leaflet OSM) */
  --eq-shallow-color: #DC2626;   /* Kedalaman < 60 km */
  --eq-mid-color: #EA580C;       /* Kedalaman 60-300 km */
  --eq-deep-color: #2563EB;      /* Kedalaman > 300 km */

  /* Atribusi Resmi PVMBG Strip */
  --attrib-bar-bg: rgba(15, 23, 68, 0.06);
  --attrib-bar-ink: #334155;
}
```

---

## 3. Spesifikasi Komponen Utama & State Interaktif

### A. Matriks State Kontrol Interaktif (`Button`, `Ack CTA`, `Task Action`)

| State | Primary Gold CTA (`--accent-cta`) | Confirm Ack Button (`--ack-btn-bg`) | Secondary Pill / Outline | Disabled |
|---|---|---|---|---|
| **Default** | Latar `#F7B917`, teks `#132B57`, shadow `--cta-shadow` | Latar `#127A43`, teks `#FFFFFF`, radius `999px` | Latar `#F4F6FB`, border `#8EA3C7`, teks `#132B57` | Opacity `0.55`, kursor `not-allowed` |
| **Hover** | Latar `#FFCB37`, naik `translateY(-1px)` | Latar `#0E6135`, naik `translateY(-1px)` | Latar `#E5EAF3` | Tidak berubah |
| **Focus-Visible** | Outline `3px solid #132B57` (di terang) / `#F7B917` (di gelap), offset `2px` | Outline `3px solid #F7B917`, offset `2px` | Outline `3px solid #132B57`, offset `2px` | N/A |
| **Active** | `scale(0.97)` | `scale(0.97)` -> beralih ke badge `--ack-done-bg` | `scale(0.97)` | N/A |

### B. Komponen Baru Ekosistem **Magnovac**
1. **Official Attribution & Freshness Bar (`AttributionBar`):**
   - Diletakkan di bagian bawah setiap panel data MAGMA (Laporan Gunung, Gempa, Peta Geohazard, Smart Alert).
   - Format wajib: `Sumber: MAGMA Indonesia, PVMBG • Diperbarui: {waktu} WIB` + pill badge `Data Cache` / `Kedaluwarsa ({X} mnt lalu)` jika bukan live baru + teks *disclaimer* bukan layanan peringatan resmi PVMBG.
2. **Smart Alert & Acknowledgement Card (`SmartAlertAckCard`):**
   - Muncul menonjol di atas/dalam kartu pemantauan saat ada alert aktif untuk gunung atau wilayah pengguna.
   - Menampilkan: **Judul Peringatan Resmi**, **Teks Rekomendasi Asli PVMBG (utuh tanpa parafrase)**, waktu terbit, dan kontrol aksi warga:
     - Pilihan singkat status warga (`Aman`, `Menuju Pos`, `Butuh Bantuan`) + input opsional nama/dusun.
     - Tombol **`✓ Konfirmasi Saya Terima & Pahami`** (`min-height: 44px`), langsung berubah menjadi kartu hijau konfirmasi tercatat beserta stempel waktu (`Terkonfirmasi pukul HH:MM WIB`).
3. **Earthquake Point Layer & Panel (`EarthquakePanel`):**
   - Titik gempa di peta Leaflet menggunakan lingkaran terukur (*scale-by-magnitude*, warna berdasarkan kedalaman `--eq-shallow/mid/deep`), popup menampilkan waktu UTC/WIB, koordinat, magnitudo, kedalaman, judul kajian geologi PVMBG, serta atribusi sumber.
   - Daftar & filter pencarian berdasarkan rentang tanggal (`YYYY-MM-DD`) & kata kunci wilayah.
4. **Mitigation Tracker & Response Dashboard (`MitigationDashboard` — Khusus Login Petugas):**
   - **KPI Strip (4 Kartu):** Total Alert Terkirim, Rasio Konfirmasi Warga (`%` + progress bar), Rata-Rata Waktu Konfirmasi, serta Progres Tugas Mitigasi (`X / Y Selesai`).
   - **Papan/Tabel Tugas Mitigasi:** Filter status (`Semua`, `Belum`, `Proses`, `Selesai`), penanggung jawab (regu/relawan), lokasi dusun target, dan tombol cepat ganti status (1-klik maju status).
5. **Operator Login Gate (`AdminLoginCard`):**
   - Mengunci seluruh akses tab Dasbor Petugas/Admin sebelum terautentikasi: input *Username/Role* & *Passphrase*, pesan error jelas pada gagal login (`role="alert"`), tombol *Logout*, serta zero token di `localStorage` jika memungkinkan atau token sesi singkat tervalidasi backend.

6. **Peringatan Darurat Layar Penuh (`EmergencyAlertOverlay`) — v2.3:**
   - `role="alertdialog"`, `aria-modal`, fokus awal ke tombol "Saya Aman", tombol `Esc` = "ingatkan nanti".
   - Struktur: bilah garis miring hitam-kuning (`#111` / `#FFD400`) → kepala merah `#B91C1C` (nyata) atau biru `#1D4ED8` bertuliskan **"LATIHAN • SIMULASI — BUKAN KEJADIAN NYATA"** (simulasi) → piktogram gunung hitam di kotak kuning 112 px (76 px di HP) → nama gunung + lencana level → kalimat tindakan sesuai level → jarak warga → kotak rekomendasi resmi PVMBG (latar `#FFF7D6`) → 3 tombol 56 px (`#127A43` aman, `#C2410C` menuju pos, `#B91C1C` butuh bantuan) → tautan sekunder (peta, bunyi, notifikasi HP, ingatkan nanti) → catatan sumber.
   - Gerak: `ewsPop` 360 ms + denyut bingkai kuning 3× + goyang piktogram 2×; seluruhnya dimatikan pada `prefers-reduced-motion`.
   - Sinyal tambahan: nada dua-nada 988/740 Hz ×3 (Web Audio, bisa dimatikan), getar `[400,160,400,160,800]`, notifikasi sistem dengan awalan `[LATIHAN]` pada mode simulasi.
7. **Dasbor Petugas Bergaya WordPress (`wp-admin`) — v2.3:**
   - Grid `248px | 1fr`; menu samping `#0A1330`, item 44 px dengan ikon garis 20 px, item aktif = latar emas transparan + garis kiri `#F7B917`; lencana angka merah (`#DC2626`, butuh bantuan) dan oranye (`#D97706`, perlu tindak lanjut).
   - Kepala halaman: remah roti kecil → judul `Montserrat` 1,4–1,9 rem → deskripsi satu kalimat → tombol utama "+ Smart Alert".
   - Ringkasan: kotak "Sekilas" (6 ubin angka yang bisa diklik menuju bagian terkait), "Perlu Tindakan Sekarang", "Aktivitas Terbaru", "Gunung di Atas Normal".
   - `<= 960px`: menu menjadi bilah geser horizontal yang menempel di atas dengan garis bawah emas pada item aktif; tombol Keluar & Tampilan Warga tetap tampil di HP.
8. **Kartu Akun Petugas (`officer-row`):** avatar inisial bulat emas 38 px, nama + `@username` + cakupan + asal akun; aksi Nonaktifkan / Ganti sandi / Hapus (dua langkah "Yakin hapus?"); akun `.env` diberi label garis putus "Terkunci (.env)".

---

## 4. Breakpoint & Aturan Responsif

| Rentang Lebar | Nama Breakpoint | Tata Letak Grid | Aturan Kontainer & Overflow |
|---|---|---|---|
| `>= 1024px` | **Desktop / Posko** | Beranda terpusat (`max-width: min(1220px, 94vw)`); Detail & Admin 2 kolom (`minmax(0, 1.04fr)`). | Kartu dan panel penuh sejajar tepi kiri-kanan; peta ketinggian `340px–420px`. |
| `768px – 1023px` | **Tablet / Laptop Kecil** | Grid `two-col-grid` & `detail-layout` runtuh bertahap di `<= 960px` menjadi `minmax(0, 1fr)`. | Carousel gunung multi-lokasi tetap tergeser mulus dengan panah tepi. |
| `<= 767px` | **Mobile / HP Warga** | 1 kolom tunggal (`minmax(0, 1fr)`), `min-width: 0` di seluruh child grid/flex, `fieldset`, & `.select-input` (`width: 100%; text-overflow: ellipsis`). | `.data-table` bertumpuk vertikal per baris; `padding-bottom` menyertakan `env(safe-area-inset-bottom)` untuk iPhone Safari; target sentuh minimal `44px`. |

---

## 5. Daftar Aset & Audit Open Source (Kesiapan Submission)
Seluruh komponen visual dan library UI pada Design System ini menggunakan paket open source terlisensi jelas:
- **React (`18.x/19.x`) & TypeScript** — MIT License
- **Leaflet (`1.9.x`) + OpenStreetMap Tiles** — BSD-2-Clause & ODbL
- **Font Google Fonts (`Montserrat`, `Archivo`, `DM Sans`, `Atkinson Hyperlegible Next`, `Andika`)** — SIL Open Font License (OFL)
- **FastAPI + Pydantic + SQLAlchemy + httpx** (Backend) — MIT / BSD License
- **Eclipse Mosquitto + Paho MQTT** (IoT) — EPL-2.0 / EDL-1.0
