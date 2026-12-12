import type { DangerZones } from "../types";
import { SpeakButton } from "./SpeakButton";
import { evaluateDanger } from "../utils/dangerZone";
import { compassDirectionFromDeg } from "../utils/volcanoGeo";

interface Props {
  zones: DangerZones;
  distanceKm: number;
  bearingDeg: number;
  volcanoName: string;
  isSimulation: boolean;
}

function km(x: number): string {
  return `${x.toLocaleString("id-ID", { maximumFractionDigits: x < 1 ? 2 : 1 })} km`;
}

const KIND_META = {
  RADIUS: { icon: "⛔", badge: "Di dalam zona bahaya" },
  SECTOR: { icon: "⚠", badge: "Di sektor bahaya" },
  NEAR: { icon: "◐", badge: "Dekat batas zona" },
  OUTSIDE: { icon: "○", badge: "Di luar zona yang disebut" },
  CRATER_ONLY: { icon: "○", badge: "Larangan area kawah" },
} as const;

/** Kalimat hasil zona bahaya (dipakai kartu dan ringkasan suara). */
export function describeDanger(
  zones: DangerZones,
  distanceKm: number,
  bearingDeg: number,
  volcanoName: string,
  isSimulation: boolean
) {
  const verdict = evaluateDanger(zones, distanceKm, bearingDeg);
  const where = `±${km(distanceKm)} arah ${compassDirectionFromDeg(bearingDeg)} dari puncak ${volcanoName}`;
  const who = isSimulation ? "skenario latihan" : "PVMBG";

  let headline: string;
  let detail: string;
  let action: string;
  switch (verdict.kind) {
    case "RADIUS":
      headline = `Lokasi Anda di dalam radius ${km(verdict.radiusKm)} yang disebut ${who}.`;
      detail = `Lokasi Anda ${where}. Di dalam radius ini tidak boleh ada aktivitas apa pun.`;
      action = "Tinggalkan area ini sekarang dan ikuti arahan petugas BPBD atau posko.";
      break;
    case "SECTOR": {
      const s = verdict.sector;
      if (s.rivers.length) {
        headline = `Lokasi Anda searah sektor ${s.label} sejauh ${km(s.km)} yang disebut ${who}.`;
        detail =
          `Lokasi Anda ${where}. Daerah bahaya di sektor ini mengikuti alur ${s.rivers.join(", ")}. ` +
          "Magnovac tidak tahu jarak rumah Anda ke sungai itu: bila Anda dekat alur sungai tersebut, Anda berada di daerah bahaya.";
        action = "Jauhi alur sungai tersebut, terutama saat hujan, dan ikuti arahan BPBD.";
      } else {
        // Sektor tanpa nama sungai = larangan untuk seluruh area sektor itu.
        headline = `Lokasi Anda di dalam sektor ${s.label} sejauh ${km(s.km)} yang disebut ${who}.`;
        detail = `Lokasi Anda ${where}. Di area sektor ini tidak boleh ada aktivitas.`;
        action = "Jangan beraktivitas di area ini; tinggalkan dan ikuti arahan BPBD.";
      }
      break;
    }
    case "NEAR":
      headline = `Di luar zona, tetapi hanya sekitar ${km(verdict.gapKm)} dari batas ${km(verdict.boundaryKm)}.`;
      detail = `Lokasi Anda ${where}. Zona bisa diperluas bila aktivitas gunung naik.`;
      action = "Siapkan tas siaga, kenali jalur evakuasi, dan pantau pembaruan PVMBG.";
      break;
    case "OUTSIDE":
      headline = `Di luar radius dan sektor yang disebut ${who} (batas terjauh ${km(verdict.maxKm)}).`;
      detail =
        `Lokasi Anda ${where}. Ini bukan jaminan aman: abu vulkanik dan lahar bisa menjangkau lebih jauh, ` +
        "terutama di sepanjang sungai yang berhulu di puncak.";
      action = "Tetap pantau pembaruan dan siapkan masker bila ada hujan abu.";
      break;
    default:
      headline = `${isSimulation ? "Skenario latihan" : "PVMBG"} hanya melarang mendekati area kawah.`;
      detail = `Lokasi Anda ${where}. Rekomendasi tidak menyebut radius dalam kilometer.`;
      action = "Jangan turun ke kawah atau bermalam di sekitarnya.";
  }

  return { kind: verdict.kind, headline, detail, action };
}

export function DangerZoneCard({ zones, distanceKm, bearingDeg, volcanoName, isSimulation }: Props) {
  const { kind, headline, detail, action } = describeDanger(zones, distanceKm, bearingDeg, volcanoName, isSimulation);
  const meta = KIND_META[kind];
  const zoneRows = [
    ...(zones.radius_km !== null ? [{ k: "Semua arah", v: `radius ${km(zones.radius_km)} dari puncak` }] : []),
    ...zones.sectors.map((s) => ({
      k: `Sektor ${s.label}`,
      v: `sejauh ${km(s.km)}${s.rivers.length ? ` (alur ${s.rivers.join(", ")})` : ""}`,
    })),
  ];
  const spoken = [`Zona bahaya ${volcanoName}.`, headline, detail, action].join(" ").replace(/–/g, " sampai ");

  return (
    <section className="danger-zone-box" data-kind={kind} aria-label="Posisi Anda terhadap zona bahaya">
      <div className="danger-zone-head">
        <div>
          <h4 className="danger-zone-title">Posisi Anda terhadap Zona Bahaya {isSimulation ? "(latihan)" : ""}</h4>
          <p className="danger-zone-sub">
            {isSimulation
              ? "Dari teks rekomendasi skenario latihan, bukan rekomendasi PVMBG"
              : "Olahan Magnovac dari teks rekomendasi resmi PVMBG"}
          </p>
        </div>
        <span className="danger-zone-badge" data-kind={kind}>
          <span aria-hidden="true">{meta.icon}</span> {meta.badge}
        </span>
      </div>
      <p className="danger-zone-headline">{headline}</p>
      <p className="danger-zone-detail">{detail}</p>
      <p className="danger-zone-action">
        <strong>Yang perlu dilakukan:</strong> {action}
      </p>
      {zoneRows.length > 0 && (
        <dl className="danger-zone-list">
          {zoneRows.map((r) => (
            <div key={r.k}>
              <dt>{r.k}</dt>
              <dd>{r.v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="danger-zone-foot">
        <span>
          Dihitung di perangkat Anda dari lokasi yang dibulatkan ±100 m; lokasi tidak dikirim untuk perhitungan ini.
          Ikuti selalu arahan BPBD dan petugas.
        </span>
        <SpeakButton text={spoken} />
      </div>
    </section>
  );
}
