import type { DangerSector, DangerZones } from "../types";

/** Lokasi warga dibulatkan ±100 m, jadi titik dekat batas dihitung masuk (lebih hati-hati). */
const LOCATION_MARGIN_KM = 0.1;
/** Di luar zona tetapi sedekat ini ke batasnya: tetap diberi peringatan. */
const NEAR_MARGIN_KM = 2;

export type DangerVerdict =
  | { kind: "RADIUS"; radiusKm: number }
  | { kind: "SECTOR"; sector: DangerSector }
  | { kind: "NEAR"; gapKm: number; boundaryKm: number }
  | { kind: "OUTSIDE"; maxKm: number }
  | { kind: "CRATER_ONLY" };

export function inArcs(arcs: [number, number][], deg: number): boolean {
  const d = ((deg % 360) + 360) % 360;
  return arcs.some(([a, b]) => (a <= b ? d >= a && d <= b : d >= a || d <= b));
}

export function evaluateDanger(zones: DangerZones, distanceKm: number, bearingDeg: number): DangerVerdict {
  if (zones.crater_only) return { kind: "CRATER_ONLY" };
  const dist = Math.max(0, distanceKm - LOCATION_MARGIN_KM);
  if (zones.radius_km !== null && dist <= zones.radius_km) return { kind: "RADIUS", radiusKm: zones.radius_km };
  const sector = zones.sectors
    .filter((s) => dist <= s.km && inArcs(s.arcs, bearingDeg))
    .sort((a, b) => b.km - a.km)[0];
  if (sector) return { kind: "SECTOR", sector };
  // Batas terdekat yang berlaku ke arah lokasi warga: radius umum atau sektor yang searah.
  const boundaries = [
    ...(zones.radius_km !== null ? [zones.radius_km] : []),
    ...zones.sectors.filter((s) => inArcs(s.arcs, bearingDeg)).map((s) => s.km),
  ];
  const boundaryKm = boundaries.length ? Math.max(...boundaries) : null;
  if (boundaryKm !== null && dist - boundaryKm <= NEAR_MARGIN_KM) {
    return { kind: "NEAR", gapKm: Math.max(0.1, dist - boundaryKm), boundaryKm };
  }
  return { kind: "OUTSIDE", maxKm: zones.max_km ?? boundaryKm ?? 0 };
}
