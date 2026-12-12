/** Ringkasan hujan 24 jam dari backend (/api/weather/summit, model Open-Meteo, jam WIB). */
export interface RainOutlook {
  total_24h_mm: number;
  max_hour_mm: number;
  max_hour_time: string;
  first_rain_time: string;
  hours: number;
}

export type RainRisk = "TINGGI" | "SEDANG" | "RENDAH";

/** Kategori intensitas hujan per jam mengikuti pembagian BMKG (mm/jam). */
export function rainCategory(mmPerHour: number): string {
  if (mmPerHour > 20) return "sangat lebat";
  if (mmPerHour >= 10) return "lebat";
  if (mmPerHour >= 5) return "sedang";
  if (mmPerHour >= 1) return "ringan";
  return "tidak berarti";
}

export function rainRisk(r: RainOutlook): RainRisk {
  if (r.max_hour_mm >= 10 || r.total_24h_mm >= 50) return "TINGGI";
  if (r.max_hour_mm >= 5 || r.total_24h_mm >= 20) return "SEDANG";
  return "RENDAH";
}

/** Lahar relevan bila gunung di atas Normal, PVMBG menyebut sungai, atau rekomendasi menyebut lahar. */
export function laharRelevant(level: number, rivers: string[], recommendation: string): boolean {
  return level >= 2 || rivers.length > 0 || /lahar/i.test(recommendation);
}

/** "2026-12-13T16:00" → "pukul 16.00 WIB hari ini" / "besok". */
export function rainTimeText(iso: string, now: Date = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return "";
  const todayWib = new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const day = `${m[1]}-${m[2]}-${m[3]}` === todayWib ? "hari ini" : "besok";
  return `pukul ${m[4]}.${m[5]} WIB ${day}`;
}
