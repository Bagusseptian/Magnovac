import { SpeakButton } from "./SpeakButton";
import { laharRelevant, rainCategory, rainRisk, rainTimeText, type LocalTz, type RainOutlook } from "../utils/rainLahar";

interface Props {
  rain: RainOutlook;
  volcanoName: string;
  level: number;
  rivers: string[];
  recommendation: string;
  tz?: LocalTz;
}

const BADGE = {
  TINGGI: { icon: "⚠", text: "Waspada lahar" },
  SEDANG: { icon: "◐", text: "Hujan sedang" },
  RENDAH: { icon: "○", text: "Tidak ada hujan lebat" },
} as const;

/** Kalimat prakiraan hujan & lahar (dipakai kartu dan ringkasan suara). */
export function describeRain(
  rain: RainOutlook,
  volcanoName: string,
  level: number,
  rivers: string[],
  recommendation: string,
  tz: LocalTz = "WIB"
) {
  const relevant = laharRelevant(level, rivers, recommendation);
  const risk = rainRisk(rain);
  const shown = relevant ? risk : risk === "RENDAH" ? "RENDAH" : "SEDANG";
  const riverText = rivers.length ? rivers.join(", ") : "sungai yang berhulu di puncak";
  const peak = rain.max_hour_time ? rainTimeText(rain.max_hour_time, undefined, tz) : "";
  const first = rain.first_rain_time ? rainTimeText(rain.first_rain_time, undefined, tz) : "";

  let headline: string;
  let advice: string[];
  if (risk === "RENDAH") {
    headline = `Tidak ada hujan lebat diperkirakan di puncak ${volcanoName} dalam 24 jam ke depan.`;
    advice = relevant ? [`Tetap hindari alur ${riverText} bila nanti turun hujan deras.`] : [];
  } else {
    headline =
      `Hujan ${rainCategory(rain.max_hour_mm)} diperkirakan di puncak ${volcanoName}` +
      (peak ? `, paling deras ${peak}` : "") +
      ".";
    advice = relevant
      ? [
          `Jauhi alur ${riverText}${first ? ` mulai ${first}` : ""}.`,
          "Lahar bisa datang tiba-tiba walau di tempat Anda tidak hujan.",
          "Jangan menyeberang sungai atau menambang pasir saat hujan.",
          "Bila air sungai keruh, berbau belerang, atau terdengar gemuruh: segera naik ke tempat tinggi, menjauh dari sungai.",
        ]
      : ["Hati-hati jalan licin dan longsor di lereng."];
  }
  return { relevant, risk, shown, headline, advice };
}

/** Peringatan hujan & lahar: prakiraan hujan di puncak (Open-Meteo) + sungai yang disebut PVMBG. */
export function LaharRainCard({ rain, volcanoName, level, rivers, recommendation, tz }: Props) {
  const { relevant, shown, headline, advice } = describeRain(rain, volcanoName, level, rivers, recommendation, tz);
  const spoken = [`Prakiraan hujan dan lahar ${volcanoName}.`, headline, ...advice].join(" ");

  return (
    <section className="lahar-box" data-risk={shown} aria-label="Peringatan hujan dan lahar">
      <div className="danger-zone-head">
        <div>
          <h4 className="danger-zone-title">Hujan &amp; Lahar 24 Jam ke Depan</h4>
          <p className="danger-zone-sub">Prakiraan model cuaca, bukan peringatan resmi BMKG atau PVMBG</p>
        </div>
        <span className="lahar-badge" data-risk={shown}>
          <span aria-hidden="true">{BADGE[shown].icon}</span> {relevant ? BADGE[shown].text : shown === "RENDAH" ? BADGE.RENDAH.text : "Hujan diperkirakan"}
        </span>
      </div>
      <p className="danger-zone-headline">{headline}</p>
      {advice.length > 0 && (
        <ul className="lahar-advice">
          {advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      <p className="lahar-numbers">
        Total 24 jam ±{rain.total_24h_mm.toLocaleString("id-ID")} mm • jam terderas ±
        {rain.max_hour_mm.toLocaleString("id-ID")} mm/jam
      </p>
      <div className="danger-zone-foot">
        <span>Data cuaca: {rain.source ?? "Open-Meteo.com (CC BY 4.0)"}. Sungai dari rekomendasi PVMBG bila disebut.</span>
        <SpeakButton text={spoken} />
      </div>
    </section>
  );
}
