import type { QuakeTrend, SeismographReading } from "../types";
import { describeQuakes } from "../utils/quakePlain";
import { SpeakButton } from "./SpeakButton";

const METER = [
  { key: "MENURUN", label: "Lebih sepi" },
  { key: "STABIL", label: "Seperti biasa" },
  { key: "MENINGKAT", label: "Lebih ramai" },
] as const;

interface Props {
  seis: SeismographReading;
  volcanoName: string;
  isSimulation: boolean;
  officialLevelText: string;
}

/** Kegempaan dari laporan VAR PVMBG dalam bahasa sehari-hari, untuk warga yang tidak bisa membaca seismogram. */
export function QuakePlainCard({ seis, volcanoName, isSimulation, officialLevelText }: Props) {
  const lava = seis.eruption
    ? { count: seis.eruption.lava_avalanche_count, maxDistanceM: seis.eruption.lava_max_distance_m }
    : undefined;
  const story = describeQuakes(seis.quake_breakdown, seis.climatology?.period_label || "", lava);
  const trend: QuakeTrend | null | undefined = seis.quake_trend;
  const meterOn = trend && trend.status !== "DATA_KURANG" ? trend.status : null;
  const visual = (seis.climatology?.visual_observation || "").trim();
  const showVisual = visual && visual !== "Pengamatan visual rutin PVMBG.";
  const maxCount = Math.max(1, ...story.items.map((i) => i.count));

  const spoken = [
    isSimulation ? "Ini latihan, bukan data PVMBG." : "",
    `Kabar getaran ${volcanoName}.`,
    story.headline,
    meterOn ? `Dibanding hari-hari sebelumnya: ${METER.find((m) => m.key === meterOn)?.label.toLowerCase()}.` : "",
    story.dangerNote,
    story.lavaNote,
    `Status resmi tetap ${officialLevelText}.`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="quake-plain" aria-label="Kabar getaran gunung dalam bahasa sehari-hari">
      <div className="quake-plain-head">
        <h3>Kabar Getaran {volcanoName}{isSimulation ? " (latihan)" : ""}</h3>
        <span className="quake-plain-sub">
          {isSimulation ? "Skenario latihan, bukan data PVMBG" : "Dari laporan harian resmi PVMBG (MAGMA Indonesia)"}
        </span>
      </div>

      <p className="quake-plain-headline">{story.headline}</p>

      {meterOn && (
        <div className="quake-meter" role="img" aria-label={`Dibanding hari-hari sebelumnya: ${METER.find((m) => m.key === meterOn)?.label}`}>
          <span className="quake-meter-title">Dibanding hari-hari sebelumnya</span>
          <div className="quake-meter-row">
            {METER.map((m) => (
              <span key={m.key} className="quake-meter-seg" data-key={m.key} data-on={m.key === meterOn}>
                {m.key === meterOn && <span aria-hidden="true">● </span>}
                {m.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {story.dangerNote && <p className="quake-plain-danger" role="note">{story.dangerNote}</p>}
      {story.lavaNote && <p className="quake-plain-lava">{story.lavaNote}</p>}

      {story.items.length > 0 && (
        <ul className="quake-plain-list">
          {story.items.map((q) => (
            <li key={q.name} data-tone={q.tone}>
              <div className="quake-plain-row">
                <strong>{q.name}</strong>
                <span className="quake-plain-count">{q.count.toLocaleString("id-ID")} kali</span>
              </div>
              <div className="quake-plain-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(4, (q.count / maxCount) * 100)}%` }} />
              </div>
              {q.meaning && <span className="quake-plain-meaning">{q.meaning.charAt(0).toUpperCase() + q.meaning.slice(1)}.</span>}
            </li>
          ))}
        </ul>
      )}

      {showVisual && (
        <p className="quake-plain-visual">
          <strong>Yang terlihat petugas:</strong> {visual}
        </p>
      )}

      <p className="quake-plain-foot">
        Angka ini hanya gambaran. Status resmi tetap <strong>{officialLevelText}</strong>; ikuti rekomendasi PVMBG dan
        arahan BPBD.
      </p>
      <SpeakButton text={spoken} label="Bacakan kabar getaran" />
    </section>
  );
}
