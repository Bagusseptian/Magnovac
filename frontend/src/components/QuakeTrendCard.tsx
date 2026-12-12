import type { QuakeTrend } from "../types";
import { useSpeech } from "../hooks/useSpeech";

const STATUS_META: Record<QuakeTrend["status"], { icon: string; label: string }> = {
  MENINGKAT: { icon: "▲", label: "Meningkat" },
  STABIL: { icon: "■", label: "Stabil" },
  MENURUN: { icon: "▼", label: "Menurun" },
  DATA_KURANG: { icon: "…", label: "Data belum cukup" },
};

const DIRECTION_TEXT = { NAIK: "▲ Naik", TURUN: "▼ Turun", STABIL: "■ Stabil" } as const;

/** "2026-12-09" → "9 Des". Tanggal laporan tanpa jam, jadi dibaca sebagai tanggal kalender (UTC). */
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
}

function perDay(x: number): string {
  return `${x.toLocaleString("id-ID", { maximumFractionDigits: 1 })}/hari`;
}

interface Props {
  trend: QuakeTrend;
  isSimulation: boolean;
  officialLevelText: string;
}

export function QuakeTrendCard({ trend, isSimulation, officialLevelText }: Props) {
  const speech = useSpeech();
  const meta = STATUS_META[trend.status];
  const recentRange =
    trend.recent_dates.length > 0
      ? `${shortDate(trend.recent_dates[0])}–${shortDate(trend.recent_dates[trend.recent_dates.length - 1])}`
      : "";
  // Mode latihan: level dan angka adalah skenario, jadi tidak boleh disebut status resmi atau data PVMBG.
  const statusNote = isSimulation
    ? `Level skenario latihan: ${officialLevelText}. Angka ini skenario latihan, bukan data atau status PVMBG.`
    : `Status resmi tetap ${officialLevelText}.`;
  const spoken = [
    `Tren kegempaan: ${meta.label}.`,
    trend.headline,
    statusNote,
    "Yang bisa Anda lakukan:",
    ...trend.actions,
  ].join(" ");

  return (
    <section className="quake-trend-box" data-status={trend.status} aria-label="Tren kegempaan dari laporan PVMBG">
      <div className="quake-trend-head">
        <div>
          <h4 className="quake-trend-title">Tren Kegempaan {isSimulation ? "(data latihan)" : ""}</h4>
          <p className="quake-trend-sub">
            {isSimulation ? "Olahan dari skenario latihan" : "Olahan Magnovac dari laporan harian PVMBG"}
          </p>
        </div>
        <span className="quake-trend-badge" data-status={trend.status}>
          <span aria-hidden="true">{meta.icon}</span> {meta.label}
        </span>
      </div>

      <p className="quake-trend-headline">{trend.headline}</p>

      {trend.status !== "DATA_KURANG" && (
        <>
          <p className="quake-trend-period">
            {trend.recent_dates.length} hari laporan terakhir ({recentRange}) dibanding {trend.baseline_days} hari
            laporan sebelumnya ({shortDate(trend.baseline_from)}–{shortDate(trend.baseline_to)}). Hari tanpa laporan
            lengkap tidak dihitung.
          </p>
          <div className="quake-trend-table-wrap">
            <table className="data-table quake-trend-table">
              <thead>
                <tr>
                  <th scope="col">Jenis gempa</th>
                  <th scope="col">Terakhir</th>
                  <th scope="col">Sebelumnya</th>
                  <th scope="col">Arah</th>
                </tr>
              </thead>
              <tbody>
                {trend.categories.map((c) => (
                  <tr key={c.key} data-direction={c.direction}>
                    <th scope="row">
                      {c.label}
                      <span className="quake-trend-meaning">{c.meaning}</span>
                    </th>
                    <td data-label="Terakhir">{perDay(c.recent_avg)}</td>
                    <td data-label="Sebelumnya">{perDay(c.baseline_avg)}</td>
                    <td data-label="Arah" className="quake-trend-dir">
                      {DIRECTION_TEXT[c.direction]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="quake-trend-actions">
        <strong>Yang bisa Anda lakukan</strong>
        <ul>
          {trend.actions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        {speech.supported && (
          <button
            type="button"
            className="btn"
            onClick={() => (speech.speaking ? speech.stop() : speech.speak(spoken))}
          >
            {speech.speaking ? "Hentikan suara" : "Bacakan tren"}
          </button>
        )}
      </div>

      <p className="panel-footnote">
        {isSimulation ? (
          <>
            Level skenario latihan: <strong>{officialLevelText}</strong>. Angka di kartu ini skenario latihan, bukan
            data atau status PVMBG.
          </>
        ) : (
          <>
            Status resmi tetap <strong>{officialLevelText}</strong>. {trend.disclaimer}
          </>
        )}
      </p>
    </section>
  );
}
