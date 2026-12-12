import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Uji berjalan di Node (Playwright); tipe minimal agar tsc frontend tidak butuh @types/node.
declare const process: { env: Record<string, string | undefined> };

const SCREENSHOT_DIR = "../docs/screenshots";

/** Tutup peringatan darurat layar penuh (EWS) bila sedang tampil agar langkah uji berikutnya tidak tertutup. */
async function closeEws(page: Page) {
  await page.waitForTimeout(500);
  const ews = page.locator(".ews-backdrop");
  if (await ews.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Tutup, ingatkan nanti" }).click();
    await expect(ews).toHaveCount(0);
  }
}

// Tautan "Langsung ke isi utama" (top:-120px) ikut terpotret saat elemen lebih tinggi dari layar; di aplikasi tetap tersembunyi.
const SHOT_STYLE = ".skip-link { display: none !important; }";

async function adminGo(page: Page, label: string) {
  await page.locator(".wp-nav-item", { hasText: label }).first().click();
  await expect(page.locator(".wp-page-title")).toContainText(label);
}

test.describe("Magnovac Mode Warga, Dasbor Admin, & Animasi Vulkanik", () => {
  test("Alur lengkap Mode Warga vs Dasbor Admin, font tanpa TNR, abu vulkanik bergerak, multi-halaman I-IV, dan audit axe-core", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    // Alert yang sudah ada di database dev jangan memunculkan layar darurat di awal uji:
    // tandai semuanya "ditutup" sebelum halaman dimuat. Alert baru tetap ditangani closeEws().
    const existing = await page.request.get("/api/alerts").then((r) => (r.ok() ? r.json() : { alerts: [] }));
    const existingIds = ((existing.alerts ?? []) as { id: string }[]).map((a) => a.id).slice(0, 50);
    await page.addInitScript((ids) => {
      localStorage.setItem("magnovac_ews_dismissed", JSON.stringify(ids));
    }, existingIds);
    await page.goto("/");

    // 1. Skip-link keyboard navigation
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip-link")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    // Verifikasi font body bukan Times New Roman
    const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(bodyFont.toLowerCase()).not.toContain("times new roman");

    // 2. Buka Menu Drawer (☰) -> tunggu transisi slide selesai -> uji Menu Drawer & pilih Cangkringan
    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await page.waitForTimeout(420);
    const drawerAxe = await new AxeBuilder({ page }).analyze();
    expect(
      drawerAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-menu-drawer.png` });

    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Desa Tegalmulyo, Kemalang, Klaten (Kaki Merapi)");
    // Lokasi di kaki Merapi: alert simulasi yang menyasar wilayah ini tampil sebagai peringatan layar penuh
    await closeEws(page);

    // Beralih ke Dasbor Admin -> wajib login Petugas Posko terlebih dahulu
    await page.getByRole("dialog").getByRole("button", { name: "Dasbor Admin", exact: true }).click();
    await expect(page.locator(".admin-badge-pill")).toContainText("Dasbor Admin Posko");
    await expect(page.locator(".admin-login-card")).toBeVisible();
    await page.getByLabel("Username Petugas").fill(process.env.E2E_ADMIN_USER ?? "petugas");
    await page.getByLabel("Kata Sandi", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD ?? "magnovac-posko-2026");
    await page.getByRole("button", { name: "Masuk Dasbor Admin" }).click();
    await expect(page.locator(".wp-nav")).toBeVisible();
    await expect(page.locator(".wp-glance-grid")).toBeVisible();
    await adminGo(page, "Sumber Data");
    await page.getByRole("button", { name: "Simulasi", exact: true }).click();
    await page.getByLabel("Skenario Uji Coba").selectOption("eskalasi_bertahap");
    await page.getByRole("button", { name: "Ulang dari awal" }).click();

    // Verifikasi Admin dapat menambah tugas mitigasi & mengubah status serta mengirim Smart Alert
    await adminGo(page, "Tugas Mitigasi");
    const uniqueTaskTitle = `Tugas Uji ${Date.now().toString().slice(-4)}`;
    await page.getByLabel("Nama tugas mitigasi").fill(uniqueTaskTitle);
    await page.getByRole("button", { name: "+ Tambah Tugas" }).click();
    await expect(page.locator("body")).toContainText(uniqueTaskTitle);
    await page.getByLabel(`Status tugas ${uniqueTaskTitle}`).selectOption("SELESAI");
    await page.getByRole("button", { name: `Hapus tugas ${uniqueTaskTitle}` }).click();
    await expect(page.locator("body")).not.toContainText(uniqueTaskTitle);

    await adminGo(page, "Smart Alert");
    const uniqueAlertTitle = `Alert Uji ${Date.now().toString().slice(-4)}`;
    await page.getByLabel("Radius sasaran peringatan dalam kilometer").fill("10");
    await page.getByLabel("Judul Smart Alert").fill(uniqueAlertTitle);
    await page.getByRole("button", { name: "Kirim Smart Alert" }).click();
    await expect(page.locator("body")).toContainText(uniqueAlertTitle);

    // Verifikasi Admin dapat melihat status perangkat dusun, menambah & menghapus perangkat serta menambah & menghapus Pos Evakuasi
    await adminGo(page, "Sirene IoT");
    await expect(page.locator(".screen-admin")).toContainText("perangkat dusun aktif");
    const uniqueDevId = `esp32-test-${Date.now().toString().slice(-4)}`;
    await page.getByLabel("ID perangkat dusun baru").fill(uniqueDevId);
    await page.getByLabel("Lokasi dusun perangkat").fill("Dusun Tegalmulyo, Kemalang");
    await page.getByRole("button", { name: "+ Tambah perangkat" }).click();
    await expect(page.locator(".admin-device-list").first()).toContainText(uniqueDevId);
    await page.getByRole("button", { name: `Hapus perangkat ${uniqueDevId}` }).click();
    await expect(page.locator(".admin-device-list").first()).not.toContainText(uniqueDevId);

    await adminGo(page, "Pos & Zona Aman");
    const uniquePosName = `Pos Uji ${Date.now().toString().slice(-4)}`;
    await page.getByLabel("Nama pos evakuasi baru").fill(uniquePosName);
    await page.getByLabel("Rute evakuasi menuju pos").fill("Jalur aman selatan Kemalang");
    await page.getByRole("button", { name: "+ Tambah pos" }).click();
    await expect(page.locator(".admin-posts-card").first()).toContainText(uniquePosName);

    const uniqueShelterName = `Zona Aman ${Date.now().toString().slice(-4)}`;
    await page.getByLabel("Nama saran zona berlindung").fill(uniqueShelterName);
    await page.getByLabel("Catatan saran zona berlindung").fill("Area aman bebas abu di selatan");
    await page.getByLabel("Sektor zona berlindung").fill("Selatan");
    await page.getByRole("button", { name: "+ Tambah saran" }).click();
    await expect(page.locator("body")).toContainText(uniqueShelterName);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-admin-panel.png` });

    // Hapus kembali perangkat, pos uji & zona berlindung agar data tetap bersih
    await page.getByRole("button", { name: `Hapus pos ${uniquePosName}` }).click();
    await expect(page.locator(".admin-posts-card").first()).not.toContainText(uniquePosName);
    await page.getByRole("button", { name: `Hapus zona ${uniqueShelterName}` }).click();
    await expect(page.locator("body")).not.toContainText(uniqueShelterName);

    // Kembali ke Mode Warga (Beranda): alert yang baru dikirim muncul sebagai peringatan layar penuh bertanda LATIHAN
    await page.getByRole("button", { name: "Lihat Tampilan Warga" }).click();
    const ews = page.locator(".ews-backdrop");
    await expect(ews).toBeVisible();
    await expect(ews).toContainText("LATIHAN");
    // Layar latihan tidak boleh tampil seolah rekomendasi resmi PVMBG (Zero Mutation)
    await expect(ews).toContainText("bukan status atau rekomendasi resmi PVMBG");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-ews-latihan.png` });
    await ews.getByRole("button", { name: "✓ Saya Aman" }).click();
    await closeEws(page);

    // Verifikasi Beranda Warga pada Desa Tegalmulyo (Kaki Merapi): otomatis HANYA 1 gunung (Merapi) + tidak ada titik dekoratif atau Arah Puncak ambigu
    await expect(page.locator("h1")).toContainText("Gunung Merapi");
    await expect(page.locator(".context-location-line")).toContainText("Desa Tegalmulyo, Kemalang, Klaten · 1 gunung dalam radius dampak");
    await expect(page.locator(".hero-white-card .slide-planet-name")).toContainText("Gunung Merapi");
    await expect(page.locator(".hero-white-card")).toContainText("Posisi dari Puncak");
    await expect(page.locator(".hero-white-card")).not.toContainText("Arah Puncak");
    await expect(page.locator(".title-accent-dot")).toHaveCount(0);
    await expect(page.locator(".space-sky-decor")).toHaveCount(0);
    await expect(page.locator(".proximity-track-box")).toContainText("Di dalam KRB");
    await expect(page.locator(".multi-volcano-carousel")).toHaveCount(0);
    await expect(page.locator(".screen-explorer .friends-trigger")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Curen");
    await expect(page.getByRole("button", { name: "Level sebelumnya" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Level berikutnya" })).toHaveCount(0);
    await expect(page.locator(".magnovac-brand-tag")).toContainText("Kenali Risikonya, Siapkan Responsnya");
    await expect(page.locator(".site-footer")).toContainText("Magnovac — Kenali Risikonya, Siapkan Responsnya");
    await expect(page.locator(".site-footer")).toContainText("MAGMA Indonesia, PVMBG");

    // Verifikasi animasi Gunung Merapi & abu vulkanik bergerak nyata antar frame
    const canvasLocator = page.locator(".single-volcano-hero-stage canvas, .multi-volcano-carousel canvas").first();
    const frameA = await canvasLocator.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
    await page.waitForTimeout(320);
    const frameB = await canvasLocator.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
    expect(frameA).not.toBe(frameB);

    // Uji Lokasi Kota Magelang -> otomatis 3 gunung terdampak (Sumbing, Merapi, Sindoro) + Radar Jarak + Carousel
    await page.locator(".context-location-line").click();
    await page.waitForTimeout(420);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Kota Magelang (Dekat Sumbing, Merapi, Sindoro)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);

    await expect(page.locator(".context-location-line")).toContainText("3 gunung dalam radius dampak");
    await expect(page.locator(".screen-explorer .osm-radar-shell")).toHaveCount(0);
    await expect(page.locator(".screen-explorer .multi-wind-selector-bar")).toHaveCount(0);
    await expect(page.locator(".multi-volcano-carousel .volcano-slide")).toHaveCount(3);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-magelang-3gunung.png` });

    // Klik kartu Gunung Merapi di carousel -> carousel bertransisi halus ke Gunung Merapi
    await page.locator(".multi-volcano-carousel .volcano-slide").filter({ hasText: "Gunung Merapi" }).click();
    await page.waitForTimeout(560);
    await expect(page.locator(".volcano-slide.is-active .slide-planet-name")).toContainText("Gunung Merapi");

    // Uji tampilan HP 360px pada mode 3 gunung (1 utama + 2 mengintip) tanpa overflow horizontal
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-magelang.png` });
    await page.setViewportSize({ width: 1280, height: 800 });

    // Uji Empty UI state (Jakarta, di luar radius dampak) lalu kembali ke Tegalmulyo
    await page.locator(".context-location-line").click();
    await page.waitForTimeout(420);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Jakarta (±430 km — Luar radius gunung)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);
    await expect(page.locator(".context-location-line")).toContainText("0 gunung dalam radius dampak");
    await expect(page.locator(".empty-volcano-card")).toContainText("Wilayah Anda Relatif Aman");

    // Uji Lokasi Bandung / Lembang -> otomatis fokus Gunung Tangkuban Parahu di Beranda, Laporan, Seismograf, dan Peta KRB pada layar lebar 1600x920
    await page.setViewportSize({ width: 1600, height: 920 });
    await page.getByRole("button", { name: /Ubah Lokasi/i }).click();
    await page.waitForTimeout(420);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Bandung / Lembang (±13 km selatan Tangkuban Parahu)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);

    await expect(page.locator("h1")).toContainText("Gunung Tangkuban Parahu");
    await expect(page.locator(".screen-explorer")).toHaveAttribute("data-volcano-level", "1");
    await page.locator(".slide-cta-btn").click();
    await page.waitForTimeout(540);
    await expect(page.locator(".detail-title")).toContainText("Gunung Tangkuban Parahu");

    await page.getByRole("tab", { name: "Laporan" }).click();
    await page.waitForTimeout(900);
    await expect(page.locator(".magma-report-card")).toContainText("Laporan Gunung Tangkuban Parahu");
    await expect(page.locator(".magma-report-card")).toContainText("2084 mdpl");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-wide-tangkuban-laporan.png` });

    await page.getByRole("tab", { name: "Seismogram" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator("body")).toContainText("Seismogram — Gunung Tangkuban Parahu");
    await expect(page.locator("body")).toContainText("Erupsi, Guguran Lava & VONA — Gunung Tangkuban Parahu");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-wide-tangkuban-seismogram.png` });

    await page.getByRole("tab", { name: "Zona & Peta" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator("body")).toContainText("Alun-Alun Lembang");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-wide-tangkuban-krb.png` });

    await page.getByRole("button", { name: "Kembali" }).click();
    await page.waitForTimeout(450);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator(".context-location-line").click();
    await page.waitForTimeout(420);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Desa Tegalmulyo, Kemalang, Klaten (Kaki Merapi)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);

    // 3. Verifikasi drawer pilihan profil serta tombol membingungkan Mode Agri sudah dihapus dari Beranda + tanpa panel samping tambahan + audit axe-core
    await expect(page.locator(".avatar-btn")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Mode Agri:/i })).toHaveCount(0);
    await expect(page.locator(".hero-citizen-guide-card")).toHaveCount(0);
    await expect(page.locator(".screen-explorer .hero-wind-live-widget")).toHaveCount(0);
    await expect(page.locator(".screen-explorer .hero-map-shortcut-btn")).toHaveCount(0);
    await expect(page.locator(".explorer-wind-streams")).toHaveCount(1);

    const homeAxe = await new AxeBuilder({ page }).analyze();
    expect(
      homeAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/desktop-beranda-l1.png`,
      fullPage: false,
    });

    // 4. Dari Dasbor Admin, naikkan simulasi ke Level II, III, IV lalu inspeksi halaman Detail Warga
    await page.getByRole("button", { name: "Dasbor Admin", exact: true }).click();
    await adminGo(page, "Sumber Data");
    await page.getByRole("button", { name: "Langkah berikutnya" }).click();
    await page.getByRole("button", { name: "Langkah berikutnya" }).click(); // Level II
    await page.getByRole("button", { name: "Lihat Tampilan Warga" }).click();
    await closeEws(page);
    await page.locator(".slide-cta-btn").click();
    await page.waitForTimeout(540);
    await expect(page.locator(".detail-title")).toContainText("Waspada");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-level2.png` });

    // Naik ke Level III (Siaga)
    await page.getByRole("button", { name: "Buka menu dan koordinat" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Dasbor Admin", exact: true }).click();
    await adminGo(page, "Sumber Data");
    await page.getByRole("button", { name: "Langkah berikutnya" }).click();
    await page.getByRole("button", { name: "Langkah berikutnya" }).click(); // Level III
    // Tren kegempaan (data latihan) naik bersama level: muncul di "Perlu Tindakan Sekarang" petugas
    await adminGo(page, "Ringkasan");
    await expect(page.locator(".quake-trend-admin-item")).toContainText("meningkat (data latihan)");
    await expect(page.locator(".quake-trend-admin-item")).toContainText("Skenario latihan, bukan data atau status PVMBG");
    await page.getByRole("button", { name: "Lihat Tampilan Warga" }).click();
    await closeEws(page);
    await page.locator(".slide-cta-btn").click();
    // Ringkasan dibuat ringkas: tombol suara besar untuk lansia di sini, zona & hujan di tab Zona & Peta
    await expect(page.getByRole("button", { name: "Dengarkan ringkasan untuk saya" })).toBeVisible();
    await page.getByRole("button", { name: /Cek zona bahaya/ }).click();
    await expect(page.getByRole("tab", { name: "Zona & Peta" })).toHaveAttribute("aria-selected", "true");
    // Zona bahaya dibaca dari teks rekomendasi skenario: diberi label latihan, bukan rekomendasi PVMBG
    const dangerBox = page.locator(".danger-zone-box");
    await expect(dangerBox).toBeVisible();
    await expect(dangerBox).toContainText("Posisi Anda terhadap Zona Bahaya (latihan)");
    await expect(dangerBox).toContainText("bukan rekomendasi PVMBG");
    await expect(dangerBox).toContainText("Sektor selatan–barat daya");
    await expect(dangerBox).toContainText("Sungai Boyong");
    await expect(page.locator("body")).toContainText("Rekomendasi Skenario Latihan (Level III)");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await dangerBox.screenshot({ path: `${SCREENSHOT_DIR}/desktop-zona-bahaya.png`, style: SHOT_STYLE });
    // Kartu hujan-lahar (data model, bukan peringatan resmi) ada di tab Zona & Peta
    const laharBox = page.locator(".lahar-box");
    if ((await laharBox.count()) > 0) {
      await expect(laharBox).toContainText("bukan peringatan resmi");
      await laharBox.screenshot({ path: `${SCREENSHOT_DIR}/desktop-hujan-lahar.png`, style: SHOT_STYLE });
    }
    await page.getByRole("tab", { name: "Laporan" }).click();
    await page.waitForTimeout(480);
    await expect(page.locator(".magma-seal-badge")).toHaveCount(0);
    await expect(page.locator("body")).toContainText("Laporan Gunung Merapi");
    await expect(page.locator("body")).toContainText("Pengamatan Visual");
    await expect(page.locator(".magma-author-name")).not.toContainText("Tweet");
    await expect(page.locator(".magma-author-name")).not.toContainText("Gunung Api");
    await expect(page.locator("body")).toContainText("Gunung dalam Radius Dampak");
    // Panel teknis nasional hanya untuk dasbor petugas, tidak tampil di tampilan warga
    await expect(page.locator("body")).not.toContainText("Pemantauan Nasional");
    await page.getByRole("button", { name: /Perbesar foto pengamatan visual/i }).click();
    await expect(page.getByRole("dialog", { name: /Foto Pengamatan Visual/i })).toBeVisible();
    await page.getByRole("button", { name: "Tutup foto visual" }).click();
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-laporan-magma.png` });

    await page.getByRole("tab", { name: "Seismogram" }).click();
    await expect(page.locator("body")).toContainText("Seismogram —");
    await expect(page.locator("body")).toContainText("Grafik Kegempaan");
    await expect(page.locator(".stacked-svg-wrap")).toBeVisible();
    // Kabar Getaran: kegempaan dalam bahasa sehari-hari, ditandai latihan di mode Simulasi
    const plainQuake = page.locator(".quake-plain");
    await expect(plainQuake).toBeVisible();
    await expect(plainQuake).toContainText("(latihan)");
    await expect(plainQuake).toContainText("Skenario latihan, bukan data PVMBG");
    await expect(plainQuake.getByRole("button", { name: "Bacakan kabar getaran" })).toBeVisible();
    const trendBox = page.locator(".quake-trend-box");
    await expect(trendBox).toHaveAttribute("data-status", "MENINGKAT");
    await expect(trendBox).toContainText("Tren Kegempaan (data latihan)");
    await expect(trendBox).toContainText("Level skenario latihan: Level III (Siaga)");
    await expect(trendBox).not.toContainText("Status resmi");
    await expect(trendBox).not.toContainText("laporan harian PVMBG");
    await expect(trendBox).toContainText("Yang bisa Anda lakukan");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await trendBox.screenshot({ path: `${SCREENSHOT_DIR}/desktop-tren-kegempaan.png`, style: SHOT_STYLE });
    await expect(page.locator("body")).toContainText("Tektonik Jauh");
    await expect(page.locator("body")).toContainText("VONA ORANGE");
    await expect(page.locator("body")).toContainText("Klimatologi & Laju Angin");
    await expect(page.locator(".eq-list-card")).toContainText("Gempa Terkini PVMBG & BMKG");
    // Butuh akses internet ke MAGMA/BMKG; lewati di lingkungan uji tanpa jaringan (E2E_OFFLINE=1)
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env || {};
    if (!env.E2E_OFFLINE) {
      await expect(page.locator(".eq-list-card .panel-heading")).not.toContainText("(0)");
    }
    await page.waitForTimeout(420);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-level3.png` });

    await page.getByRole("tab", { name: "Zona & Peta" }).click();
    await expect(page.locator("body")).toContainText("Zona KRB dan rute evakuasi");
    await expect(page.locator(".screen-detail .osm-radar-shell .osm-map-canvas.leaflet-container")).toBeVisible();
    await expect(page.locator(".screen-detail .shelter-advice-box")).toContainText("Saran Zona Berlindung");
    await expect(page.locator(".screen-detail")).not.toContainText("OpenStreetMap");
    await expect(page.locator(".screen-detail")).not.toContainText("Google Maps");
    await expect(page.locator("body")).toContainText("Posisi Anda");
    await page.waitForTimeout(450);
    await expect(page.locator(".screen-detail")).toContainText("Pos Pengungsian Dompol, Kemalang");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-peta-krb.png` });

    // Naik ke Level IV (Awas) & uji Mode LIVE di Dasbor Admin
    await page.getByRole("button", { name: "Buka menu dan koordinat" }).click();
    await page.waitForTimeout(360);
    await page.getByRole("dialog").getByRole("button", { name: "Dasbor Admin", exact: true }).click();
    await page.waitForTimeout(260);
    await adminGo(page, "Sumber Data");
    await page.getByRole("button", { name: "Simulasi", exact: true }).click();
    await page.getByRole("button", { name: "Langkah berikutnya" }).click();
    await page.getByRole("button", { name: "Langkah berikutnya" }).click(); // Level IV

    // Uji Mode LIVE (konfirmasi dialog uji notifikasi + ketahanan fetch gagal is_stale)
    await page.getByRole("button", { name: "Live PVMBG", exact: true }).click();
    await adminGo(page, "Sirene IoT");
    await page.getByRole("button", { name: "Uji notifikasi" }).click();
    await expect(page.getByRole("dialog")).toContainText("Konfirmasi uji notifikasi pada mode Live");
    await page.getByRole("button", { name: "Batal" }).click();
    await adminGo(page, "Sumber Data");

    await page.route("**/api/live/poll", async (route) => {
      const currRes = await page.request.get("/api/dashboard?mode=LIVE");
      const json = await currRes.json();
      json.current_state.is_stale = true;
      json.current_state.stale_minutes = 7;
      json.current_state.fetch_error = "Koneksi ke portal MAGMA PVMBG melewati batas waktu.";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(json),
      });
    });
    await page.getByRole("button", { name: "Periksa laporan terbaru sekarang" }).click();
    await expect(page.locator("body")).toContainText(/Data terakhir (diperbarui|disinkronkan) 7 menit lalu/);
    await page.unroute("**/api/live/poll");

    // Kembalikan Mode Simulasi. Pindah ke Live tadi mengakhiri latihan (level kembali ke I),
    // jadi skenario dimajukan lagi sampai langkah terakhir (Level IV Awas).
    await page.getByRole("button", { name: "Simulasi", exact: true }).click();
    for (let i = 0; i < 12; i++) {
      const m = ((await page.locator("body").textContent()) || "").match(/Langkah (\d+) \/ (\d+)/);
      if (m && m[1] === m[2]) break;
      await page.getByRole("button", { name: "Langkah berikutnya" }).click();
      await page.waitForTimeout(300);
    }
    await page.getByRole("button", { name: "Lihat Tampilan Warga" }).click();
    await closeEws(page);

    // Verifikasi saat di Kota Magelang (Level IV Merapi vs Level I Sumbing), tema Beranda ikut berubah sesuai gunung yang dilihat
    await page.locator(".context-location-line").click();
    await page.waitForTimeout(360);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Kota Magelang (Dekat Sumbing, Merapi, Sindoro)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);

    await page.locator(".multi-volcano-carousel .volcano-slide").filter({ hasText: "Gunung Sumbing" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator(".screen-explorer")).toHaveAttribute("data-volcano-level", "1");

    // Cek Detail & Laporan/Seismograf/Peta KRB untuk Gunung Sumbing di Kota Magelang
    await page.locator(".slide-cta-btn").click();
    await page.waitForTimeout(540);
    await expect(page.locator(".detail-orbit-decor")).toHaveCount(0);
    await expect(page.locator(".detail-dot")).toHaveCount(0);
    await page.getByRole("tab", { name: "Laporan" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator(".magma-report-card")).toContainText("Laporan Gunung Sumbing");
    await expect(page.locator(".magma-report-card .magma-author-name")).not.toBeEmpty();
    await expect(page.locator(".magma-report-card")).toContainText("3371 mdpl");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-laporan-sumbing.png` });

    await page.getByRole("tab", { name: "Seismogram" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator("body")).toContainText("Erupsi, Guguran Lava & VONA — Gunung Sumbing");

    await page.getByRole("tab", { name: "Zona & Peta" }).click();
    await page.waitForTimeout(420);
    await expect(page.locator("body")).toContainText("GOR Samapta Kota Magelang");
    await expect(page.locator("body")).toContainText("Wilayah Magelang Aman dari KRB Langsung");
    await expect(page.locator(".hazard-row-active")).toContainText("Level 1 • Aktif");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-magelang-peta-krb.png` });

    // Kembali ke Merapi & Desa Tegalmulyo untuk verifikasi Level IV Awas + screenshot Detail
    await page.getByRole("button", { name: "Kembali" }).click();
    await page.waitForTimeout(450);
    await page.locator(".context-location-line").click();
    await page.waitForTimeout(360);
    await page
      .getByLabel("Pilih wilayah contoh koordinat")
      .selectOption("Desa Tegalmulyo, Kemalang, Klaten (Kaki Merapi)");
    await page.getByRole("button", { name: "Tutup menu" }).click();
    await closeEws(page);
    await page.waitForTimeout(420);
    await expect(page.locator(".screen-explorer")).toHaveAttribute("data-volcano-level", "4");

    await page.locator(".slide-cta-btn").click();
    await page.waitForTimeout(540);
    await expect(page.locator(".detail-title")).toContainText("Awas");
    await closeEws(page);
    // Tegalmulyo di kaki Merapi (±4 km): di dalam radius 7 km skenario Level IV
    await expect(page.locator(".danger-zone-box")).toHaveAttribute("data-kind", "RADIUS");
    await expect(page.locator(".danger-zone-box")).toContainText("di dalam radius 7 km");
    await expect(page.locator(".smart-alert-ack-card")).toContainText("Smart Alert");
    // Tombol aman di kartu (bisa sudah "Terkonfirmasi" bila warga menjawab lewat peringatan layar penuh)
    await page.locator(".smart-alert-ack-card .ack-tap-btn--safe").click();
    // Setelah dijawab, kartu hilang dan notifikasi konfirmasi muncul (idempotensi diuji di tes backend)
    await expect(page.locator(".toast-bar")).toContainText(/Konfirmasi penerimaan|Status kondisi Anda diperbarui/);
    await expect(page.locator(".smart-alert-ack-card")).toHaveCount(0);
    await expect(page.locator(".detail-orbit-decor")).toHaveCount(0);
    await expect(page.locator(".detail-dot")).toHaveCount(0);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/desktop-level4.png` });

    // Uji halaman mandiri Evakuasi, Edukasi (Agri), Gamifikasi
    await page.getByRole("button", { name: "Kembali" }).click();
    await page.waitForTimeout(540);
    await page.getByRole("button", { name: "Simulasi evakuasi" }).click();
    await page.getByRole("button", { name: "Mulai latihan" }).click();
    await expect(page.locator(".toast-bar")).toContainText("Latihan dimulai");

    // Rencana Siaga Keluarga: pilihan anggota mengubah langkah, dan tersimpan di HP
    const plan = page.locator(".family-plan");
    await expect(plan).toContainText("Rencana Siaga Keluarga (latihan)");
    await plan.getByText("Ada lansia").click();
    await expect(plan.locator(".family-plan-result")).toContainText("Untuk keluarga kami");
    await expect(plan.getByRole("button", { name: "Bacakan rencana" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("magnovac_rencana_keluarga") || "{}").lansia)).toBe(true);

    await page.getByRole("button", { name: "Edukasi & mitigasi" }).click();
    await expect(page.locator("body")).toContainText("Fokus pertanian dan peternakan");

    await page.getByRole("button", { name: "Gamifikasi" }).click();
    await expect(page.locator("body")).toContainText("Tantangan kesiapsiagaan");

    // 5. Uji tampilan HP (360x800) Screen 1 & Screen 2 tanpa overflow
    await page.getByRole("button", { name: "Beranda" }).first().click();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(300);
    const homeScrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    const homeScrollH = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(homeScrollW).toBeLessThanOrEqual(360);
    expect(homeScrollH).toBeLessThanOrEqual(1050);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-beranda.png` });

    await page.locator(".slide-cta-btn").click();
    await page.waitForTimeout(540);
    const detailScrollW = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(detailScrollW).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-detail.png` });

    const detailAxe = await new AxeBuilder({ page }).analyze();
    expect(
      detailAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);

    // Verifikasi semua tab Detail & sub-halaman pada viewport HP 360px bebas terpotong kanan-kiri (anti-clipping)
    const assertNoMobileClipping = async (label: string) => {
      const result = await page.evaluate(() => {
        const vw = window.innerWidth;
        const docOverflow = document.documentElement.scrollWidth > vw;
        const clipped: string[] = [];
        document.querySelectorAll(".panel, .select-input, .data-table, .admin-card, .level-ribbon").forEach((el) => {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          // Abaikan elemen di dalam pane yang sedang tergeser keluar viewport
          if (el.closest('[aria-hidden="true"]')) return;
          if (rect.right > vw + 2 || rect.left < -2) {
            clipped.push(`${el.tagName}.${el.className}(left=${Math.round(rect.left)},right=${Math.round(rect.right)},vw=${vw})`);
          }
        });
        return { docOverflow, clipped };
      });
      expect(result.docOverflow, `${label} scrollWidth overflow`).toBe(false);
      expect(result.clipped, `${label} clipped elements`).toEqual([]);
    };

    if ((await page.locator(".danger-zone-box").count()) > 0) {
      await page.getByRole("tab", { name: "Zona & Peta" }).click();
      await page.waitForTimeout(450);
      await assertNoMobileClipping("Detail-Zona");
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.locator(".danger-zone-box").screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-zona-bahaya.png`, style: SHOT_STYLE });
    }
    await page.getByRole("tab", { name: "Laporan" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Detail-Laporan");

    await page.getByRole("tab", { name: "Seismogram" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Detail-Seismogram");
    if ((await page.locator(".quake-trend-box").count()) > 0) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.locator(".quake-trend-box").screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-tren-kegempaan.png`, style: SHOT_STYLE });
    }

    await page.getByRole("tab", { name: "Zona & Peta" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Detail-PetaKRB");

    await page.getByRole("button", { name: "Kembali" }).click();
    await page.waitForTimeout(450);

    await page.getByRole("button", { name: "Simulasi evakuasi" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Simulasi-Evakuasi");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-evakuasi.png` });

    await page.getByRole("button", { name: "Edukasi & mitigasi" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Edukasi-Mitigasi");
    await page.screenshot({ path: `${SCREENSHOT_DIR}/mobile-360-edukasi.png` });

    await page.getByRole("button", { name: "Gamifikasi" }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Gamifikasi");

    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.waitForTimeout(350);
    await page.getByRole("dialog").getByRole("button", { name: "Dasbor Admin", exact: true }).click();
    await page.waitForTimeout(350);
    await assertNoMobileClipping("Dasbor-Admin");
  });
});
