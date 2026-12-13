/** Ringkasan hujan 24 jam dari backend (/api/weather/summit, model Open-Meteo, jam WIB). */
export interface RainOutlook {
  total_24h_mm: number;
  max_hour_mm: number;
  max_hour_time: string;
  first_rain_time: string;
  hours: number;
  /** Penyedia prakiraan (Open-Meteo, atau MET Norway bila Open-Meteo menolak). */
  source?: string;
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
const TZ_OFFSET = { WIB: 7, WITA: 8, WIT: 9 } as const;
export type LocalTz = keyof typeof TZ_OFFSET;

/** iso = jam WIB dari Open-Meteo (timezone Asia/Jakarta); ditampilkan dalam zona waktu gunung. */
export function rainTimeText(iso: string, now: Date = new Date(), tz: LocalTz = "WIB"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return "";
  const offset = TZ_OFFSET[tz];
  const utcMs = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 7 * 3600 * 1000;
  const local = new Date(utcMs + offset * 3600 * 1000).toISOString();
  const today = new Date(now.getTime() + offset * 3600 * 1000).toISOString().slice(0, 10);
  const day = local.slice(0, 10) === today ? "hari ini" : "besok";
  return `pukul ${local.slice(11, 13)}.${local.slice(14, 16)} ${tz} ${day}`;
}
