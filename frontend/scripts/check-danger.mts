import assert from "node:assert";
import { evaluateDanger, inArcs } from "../src/utils/dangerZone.ts";

// Zona Merapi dari teks rekomendasi VAR asli 12 Des 2026 (sama dengan hasil parser backend).
const MER = {
  radius_km: 3, radius_sentence: "", crater_only: false, max_km: 7,
  sectors: [
    { label: "selatan–barat daya", arcs: [[157.5, 247.5]] as [number, number][], km: 7, rivers: ["Sungai Boyong"], sentence: "" },
    { label: "tenggara", arcs: [[112.5, 157.5]] as [number, number][], km: 5, rivers: ["Sungai Gendol"], sentence: "" },
  ],
};
assert.ok(inArcs([[337.5, 22.5]], 0) && inArcs([[337.5, 22.5]], 350) && !inArcs([[337.5, 22.5]], 30));
assert.strictEqual(evaluateDanger(MER, 2.5, 0).kind, "RADIUS");           // dalam radius umum, arah mana pun
assert.strictEqual(evaluateDanger(MER, 3.05, 0).kind, "RADIUS");          // dalam margin lokasi ±100 m
const sw = evaluateDanger(MER, 6, 225);                                   // barat daya 6 km
assert.ok(sw.kind === "SECTOR" && sw.sector.km === 7);
assert.strictEqual(evaluateDanger(MER, 6, 135).kind, "NEAR");             // tenggara 6 km: lewat batas 5 km
assert.strictEqual(evaluateDanger(MER, 4.5, 0).kind, "NEAR");             // utara 4,5 km: 1,4 km lewat radius 3
assert.strictEqual(evaluateDanger(MER, 6, 0).kind, "OUTSIDE");            // utara 6 km: 2,9 km lewat radius 3
const far = evaluateDanger(MER, 12, 0);
assert.ok(far.kind === "OUTSIDE" && far.maxKm === 7);
assert.strictEqual(evaluateDanger(MER, 8.5, 200).kind, "NEAR");           // 1,5 km di luar sektor 7 km
assert.strictEqual(evaluateDanger({ ...MER, crater_only: true }, 1, 0).kind, "CRATER_ONLY");
console.log("dangerZone OK");

import { laharRelevant, rainCategory, rainRisk, rainTimeText } from "../src/utils/rainLahar.ts";
const rain = (max: number, total: number) => ({ total_24h_mm: total, max_hour_mm: max, max_hour_time: "", first_rain_time: "", hours: 24 });
assert.strictEqual(rainCategory(0.4), "tidak berarti");
assert.strictEqual(rainCategory(12), "lebat");
assert.strictEqual(rainCategory(25), "sangat lebat");
assert.strictEqual(rainRisk(rain(12, 15)), "TINGGI");      // satu jam lebat sudah cukup memicu lahar
assert.strictEqual(rainRisk(rain(4, 55)), "TINGGI");       // hujan lama, total tinggi
assert.strictEqual(rainRisk(rain(6, 10)), "SEDANG");
assert.strictEqual(rainRisk(rain(0.5, 2)), "RENDAH");
assert.ok(laharRelevant(1, ["Sungai Gendol"], ""));
assert.ok(laharRelevant(1, [], "Waspadai bahaya lahar saat hujan"));
assert.ok(!laharRelevant(1, [], "Tidak mendekati kawah"));
const now = new Date("2026-12-13T05:00:00Z"); // 12.00 WIB
assert.strictEqual(rainTimeText("2026-12-13T16:00", now), "pukul 16.00 WIB hari ini");
assert.strictEqual(rainTimeText("2026-12-14T02:00", now), "pukul 02.00 WIB besok");
assert.strictEqual(rainTimeText("2026-12-13T16:00", now, "WITA"), "pukul 17.00 WITA hari ini");
assert.strictEqual(rainTimeText("2026-12-13T23:30", now, "WIT"), "pukul 01.30 WIT besok");
console.log("rainLahar OK");
