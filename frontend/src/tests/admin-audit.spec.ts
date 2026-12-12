import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Setiap menu dasbor petugas: tanpa pelanggaran aksesibilitas serius (termasuk kontras teks)
// dan tanpa isi yang melebar di layar HP.
const SECTIONS = [
  "Ringkasan",
  "Smart Alert",
  "Kondisi Warga",
  "Korban & Pengungsi",
  "Tugas Mitigasi",
  "Pemantauan Gunung",
  "Pos & Zona Aman",
  "Sirene IoT",
  "Akun Petugas",
  "Sumber Data",
];

async function login(page: Page) {
  const existing = await page.request.get("/api/alerts").then((r) => (r.ok() ? r.json() : { alerts: [] }));
  const ids = ((existing.alerts ?? []) as { id: string }[]).map((a) => a.id).slice(0, 50);
  await page.addInitScript((list) => localStorage.setItem("magnovac_ews_dismissed", JSON.stringify(list)), ids);
  await page.goto("/");
  await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Dasbor Admin", exact: true }).click();
  await page.getByLabel("Username Petugas").fill(process.env.E2E_ADMIN_USER ?? "petugas");
  await page.getByLabel("Kata Sandi", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD ?? "magnovac-posko-2026");
  await page.getByRole("button", { name: "Masuk Dasbor Admin" }).click();
  await expect(page.locator(".wp-glance-grid")).toBeVisible();
}

async function open(page: Page, label: string, mobile: boolean) {
  if (mobile) {
    // Di HP menu utama ada di navigasi bawah; sisanya di "Lainnya".
    const bottom = page.locator(".wp-bottom-nav button", { hasText: label === "Kondisi Warga" ? "Warga" : label });
    if ((await bottom.count()) > 0) await bottom.first().click();
    else {
      await page.locator('.wp-bottom-nav button[aria-controls="wp-more-sheet"]').click();
      await page.locator("#wp-more-sheet .wp-nav-item", { hasText: label }).click();
    }
  } else {
    await page.locator(".wp-nav-item", { hasText: label }).first().click();
  }
  await expect(page.locator(".wp-page-title")).toContainText(label);
  await page.waitForTimeout(250);
}

for (const [name, size] of [
  ["desktop", { width: 1280, height: 800 }],
  ["hp-360", { width: 360, height: 800 }],
] as const) {
  test(`dasbor petugas ${name}: semua menu terbaca dan tidak melebar`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await login(page);
    const mobile = size.width < 768;
    for (const label of SECTIONS) {
      await open(page, label, mobile);
      const axe = await new AxeBuilder({ page }).include(".wp-main").analyze();
      const serious = axe.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
      expect(serious, `${label} (${name})`).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `${label} (${name}) melebar`).toBe(false);
    }
  });
}
