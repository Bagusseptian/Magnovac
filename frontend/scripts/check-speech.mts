import assert from "node:assert";
import { toSpokenIndonesian as t, splitSentences, joinChunks } from "../src/utils/speechText.ts";
const cases: [string,string][] = [
  ["Gunung Merapi berstatus Siaga Level III.", "Gunung Merapi berstatus Siaga Level tiga."],
  ["Jarak ±7.5 km, tinggi 2968 mdpl", "Jarak sekitar 7 koma 5 kilometer, tinggi 2968 meter di atas permukaan laut"],
  ["Guguran 1.800 m, asap 150–250 m", "Guguran 1.800 meter, asap 150 sampai 250 meter"],
  ["Ikuti PVMBG & BPBD", "Ikuti P V M B G dan B P B D"],
  ["Angin 12 km/jam • 30x gempa", "Angin 12 kilometer per jam, 30 kali gempa"],
  ["Laporan pukul 06:00 WIB", "Laporan pukul 06:00 waktu Indonesia barat"],
  ["Gempa guguran naik 2,5× (rata-rata 12/hari)", "Gempa guguran naik 2 koma 5 kali (rata-rata 12 per hari)"],
  ["Hujan lebat pukul 16.00 WIB hari ini", "Hujan lebat pukul 16:00 waktu Indonesia barat hari ini"],
  ["Jam terderas ±14,5 mm/jam", "Jam terderas sekitar 14 koma 5 milimeter per jam"],
  ["Hybrid/fase banyak (40 kali)", "Hybrid atau fase banyak (40 kali)"],
];
for (const [i,o] of cases) assert.strictEqual(t(i), o, i);
assert.deepStrictEqual(splitSentences("Satu. Dua! Tiga"), ["Satu.","Dua!","Tiga"]);
assert.deepStrictEqual(splitSentences("Guguran 1.800 meter. Pukul 06:00 WIB."), ["Guguran 1.800 meter.","Pukul 06:00 WIB."]);
assert.deepStrictEqual(joinChunks(["Satu.","Dua!","Tiga"]), ["Satu. Dua! Tiga"]);
assert.deepStrictEqual(joinChunks(["a".repeat(200),"b".repeat(50),"c"], 240), ["a".repeat(200),"b".repeat(50)+" c"]);
assert.deepStrictEqual(joinChunks([]), []);
console.log("speechText OK");
