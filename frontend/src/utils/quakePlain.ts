import type { QuakeTypeStat } from "../types";

export type QuakeTone = "BAHAYA" | "GUNUNG" | "BUKAN_GUNUNG" | "AIR";

export interface PlainQuake {
  name: string;
  count: number;
  meaning: string;
  tone: QuakeTone;
}

// Arti tiap jenis gempa dalam bahasa sehari-hari. Nama jenis diambil dari teks laporan VAR PVMBG.
// Urutan penting: "awan panas guguran" harus cocok sebelum "guguran".
const MEANINGS: Array<[RegExp, string, QuakeTone]> = [
  [/awan panas/i, "awan panas: batu, abu, dan gas sangat panas meluncur turun dari puncak", "BAHAYA"],
  [/letusan|erupsi/i, "letusan: gunung melontarkan abu atau batu", "BAHAYA"],
  [/getaran banjir|banjir/i, "aliran banjir atau lahar di sungai", "AIR"],
  [/guguran/i, "batu dan lava runtuh dari puncak atau dinding kawah", "GUNUNG"],
  [/hembusan/i, "gunung mengeluarkan gas atau asap dari kawah", "GUNUNG"],
  [/hybrid|fase banyak/i, "batuan retak dan magma atau gas bergerak naik di dalam gunung", "GUNUNG"],
  [/vulkanik dangkal/i, "magma bergerak di dalam gunung, dekat permukaan", "GUNUNG"],
  [/vulkanik dalam/i, "batuan retak karena tekanan magma jauh di dalam gunung", "GUNUNG"],
  [/low freq|frekuensi rendah/i, "gas atau cairan panas bergerak di saluran gunung", "GUNUNG"],
  [/tornillo/i, "gas bergerak di rongga di dalam gunung", "GUNUNG"],
  [/tremor/i, "getaran terus-menerus dari dalam gunung", "GUNUNG"],
  [/tektonik jauh/i, "gempa dari patahan bumi yang jauh, bukan dari gunung ini", "BUKAN_GUNUNG"],
  [/tektonik lokal/i, "gempa dari patahan bumi di sekitar gunung, bukan dari magma", "BUKAN_GUNUNG"],
  [/terasa/i, "gempa yang dirasakan warga", "BUKAN_GUNUNG"],
];

/** Nama jenis gempa yang rapi: "hybrid/fase banyak" -> "Hybrid/fase banyak". */
function tidyName(raw: string): string {
  const t = raw.trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function plainQuake(stat: QuakeTypeStat): PlainQuake {
  const hit = MEANINGS.find(([re]) => re.test(stat.quake_type));
  // Jenis yang tidak dikenali: tampilkan namanya apa adanya, tanpa penjelasan karangan.
  return {
    name: tidyName(stat.quake_type),
    count: stat.count,
    meaning: hit ? hit[1] : "",
    tone: hit ? hit[2] : "GUNUNG",
  };
}

const fmt = (n: number) => n.toLocaleString("id-ID");

export interface QuakeStory {
  hasData: boolean;
  headline: string;
  items: PlainQuake[];
  fromVolcano: number;
  notFromVolcano: number;
  dangerNote: string;
  lavaNote: string;
}

/**
 * Ringkasan kegempaan untuk warga dari satu laporan VAR.
 * Rincian kosong = laporan tidak mencantumkannya, BUKAN "0 gempa, tenang".
 */
export function describeQuakes(
  breakdown: QuakeTypeStat[] | undefined,
  periodLabel: string,
  lava?: { count: number; maxDistanceM: number }
): QuakeStory {
  const items = (breakdown || []).filter((b) => b.count > 0).map(plainQuake).sort((a, b) => b.count - a.count);
  // "Laporan 24 jam, Sabtu, 12 Desember 2026 00:00–24:00 WIB (No. 2026…)" -> "24 jam, Sabtu, 12 Desember 2026 00:00–24:00 WIB"
  const periodText = periodLabel.replace(/\s*\(No\.[^)]*\)/i, "").replace(/^laporan\s*/i, "").trim();
  const source = periodText ? `Menurut laporan PVMBG ${periodText}` : "Menurut laporan PVMBG terbaru";
  const lavaNote =
    lava && lava.count > 0
      ? lava.maxDistanceM > 0
        ? `Guguran lava terlihat ${fmt(lava.count)} kali, meluncur paling jauh ${fmt(lava.maxDistanceM)} meter dari puncak.`
        : `Guguran lava terlihat ${fmt(lava.count)} kali.`
      : "";

  if (items.length === 0) {
    return {
      hasData: false,
      headline: `${source}, rincian gempa tidak dicantumkan. Ini bukan berarti gunung tenang.`,
      items: [],
      fromVolcano: 0,
      notFromVolcano: 0,
      dangerNote: "",
      lavaNote,
    };
  }

  const notFromVolcano = items.filter((i) => i.tone === "BUKAN_GUNUNG").reduce((s, i) => s + i.count, 0);
  const total = items.reduce((s, i) => s + i.count, 0);
  const fromVolcano = total - notFromVolcano;
  const top = items.find((i) => i.tone !== "BUKAN_GUNUNG");
  const topText = top ? ` Paling sering: ${top.name.toLowerCase()} (${fmt(top.count)} kali)${top.meaning ? `, artinya ${top.meaning}` : ""}.` : "";
  const danger = items.filter((i) => i.tone === "BAHAYA" || i.tone === "AIR");
  const dangerNote = danger.length
    ? `Tercatat ${danger.map((d) => `${d.name.toLowerCase()} ${fmt(d.count)} kali`).join(" dan ")}. ` +
      (danger.some((d) => d.tone === "AIR")
        ? "Jauhi alur sungai yang berhulu di puncak. "
        : "") +
      "Patuhi jarak aman dalam rekomendasi resmi PVMBG."
    : "";

  return {
    hasData: true,
    headline:
      `${source}, tercatat ${fmt(fromVolcano)} gempa dari gunung` +
      (notFromVolcano > 0 ? ` dan ${fmt(notFromVolcano)} gempa dari patahan bumi (bukan dari gunung).` : ".") +
      topText,
    items,
    fromVolcano,
    notFromVolcano,
    dangerNote,
    lavaNote,
  };
}
