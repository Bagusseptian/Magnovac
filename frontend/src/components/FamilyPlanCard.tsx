import { useEffect, useMemo, useState } from "react";
import { buildFamilyPlan, EMPTY_PLAN, planToText, type FamilyPlanInput, type Transport } from "../utils/familyPlan";
import { SpeakButton } from "./SpeakButton";

const STORAGE_KEY = "magnovac_rencana_keluarga";

const MEMBERS: Array<[keyof FamilyPlanInput, string]> = [
  ["lansia", "Ada lansia"],
  ["anak", "Ada anak atau balita"],
  ["hamil", "Ada ibu hamil"],
  ["disabilitas", "Ada penyandang disabilitas atau sakit"],
  ["ternak", "Punya ternak"],
];

const TRANSPORTS: Array<[Transport, string]> = [
  ["JALAN", "Jalan kaki"],
  ["MOTOR", "Motor"],
  ["MOBIL", "Mobil"],
  ["JEMPUTAN", "Butuh jemputan"],
];

interface Props {
  volcanoName: string;
  level: number;
  levelText: string;
  riskHeadline: string;
  isSimulation: boolean;
  nearestPost?: string;
  onNotify: (msg: string) => void;
}

function loadPlan(): FamilyPlanInput {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...EMPTY_PLAN, ...(JSON.parse(raw) as Partial<FamilyPlanInput>) } : EMPTY_PLAN;
  } catch {
    return EMPTY_PLAN;
  }
}

/** Rencana Siaga Keluarga: "Kenali Risikonya, Siapkan Responsnya". Data hanya disimpan di HP ini. */
export function FamilyPlanCard({ volcanoName, level, levelText, riskHeadline, isSimulation, nearestPost, onNotify }: Props) {
  const [input, setInput] = useState<FamilyPlanInput>(loadPlan);
  const titik = input.titikKumpul || nearestPost || "";

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(input));
    } catch {
      /* penyimpanan penuh atau diblokir: rencana tetap tampil, hanya tidak tersimpan */
    }
  }, [input]);

  const plan = useMemo(
    () => buildFamilyPlan({ ...input, titikKumpul: titik }, { volcanoName, level, levelText, riskHeadline, isSimulation }),
    [input, titik, volcanoName, level, levelText, riskHeadline, isSimulation]
  );
  const text = planToText(plan, volcanoName);
  const set = <K extends keyof FamilyPlanInput>(k: K, v: FamilyPlanInput[K]) => setInput((p) => ({ ...p, [k]: v }));

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Rencana Siaga Keluarga", text });
        return;
      } catch {
        /* dibatalkan pengguna: jatuh ke WhatsApp */
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify("Rencana disalin. Tempel di WhatsApp keluarga.");
    } catch {
      onNotify("Gagal menyalin. Gunakan tombol Bagikan.");
    }
  };

  return (
    <section className="panel family-plan" aria-labelledby="heading-family-plan">
      <h3 id="heading-family-plan" className="panel-heading" style={{ fontSize: "1.1875rem" }}>
        Rencana Siaga Keluarga{isSimulation ? " (latihan)" : ""}
      </h3>
      <p className="family-plan-tagline">Kenali risikonya, siapkan responsnya. Isi sekali, simpan di HP, bagikan ke keluarga.</p>

      <fieldset className="family-plan-field">
        <legend>Siapa saja di rumah?</legend>
        {MEMBERS.map(([k, label]) => (
          <label key={k} className="switch-label">
            <input type="checkbox" checked={Boolean(input[k])} onChange={(e) => set(k, e.target.checked as never)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="family-plan-field">
        <legend>Berangkat mengungsi dengan apa?</legend>
        <div className="family-plan-choices">
          {TRANSPORTS.map(([k, label]) => (
            <label key={k} className="family-plan-choice" data-on={input.transport === k}>
              <input type="radio" name="family-transport" checked={input.transport === k} onChange={() => set("transport", k)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="family-plan-inputs">
        <label>
          <span>Nama pendamping</span>
          <input type="text" value={input.pendamping} onChange={(e) => set("pendamping", e.target.value)} placeholder="mis. Pak Darmo" />
        </label>
        <label>
          <span>No. HP pendamping</span>
          <input type="tel" inputMode="tel" value={input.pendampingTelp} onChange={(e) => set("pendampingTelp", e.target.value)} />
        </label>
        <label>
          <span>Titik kumpul keluarga</span>
          <input type="text" value={titik} onChange={(e) => set("titikKumpul", e.target.value)} />
        </label>
        <label>
          <span>No. posko / BPBD setempat</span>
          <input type="tel" inputMode="tel" value={input.nomorPosko} onChange={(e) => set("nomorPosko", e.target.value)} />
        </label>
      </div>

      <div className="family-plan-result" aria-live="polite">
        <h4>Kenali risikonya</h4>
        <ul>{plan.risk.map((l) => <li key={l}>{l}</li>)}</ul>
        <h4>Yang dilakukan sekarang</h4>
        <ul>{plan.now.map((l) => <li key={l}>{l}</li>)}</ul>
        <h4>Untuk keluarga kami</h4>
        <ul>{plan.family.map((l) => <li key={l}>{l}</li>)}</ul>
        <h4>Nomor penting</h4>
        <ul>{plan.contacts.map((l) => <li key={l}>{l}</li>)}</ul>
      </div>

      <div className="family-plan-actions">
        <SpeakButton text={text.replace(/\n- /g, " ").replace(/\n+/g, " ")} label="Bacakan rencana" />
        <button type="button" className="btn btn--primary" onClick={share}>
          Bagikan ke keluarga
        </button>
        <button type="button" className="btn" onClick={copy}>
          Salin teks
        </button>
      </div>
      <p className="panel-footnote">
        Rencana ini hanya disimpan di HP ini, tidak dikirim ke server. Langkahnya panduan umum; selalu ikuti rekomendasi
        PVMBG dan arahan BPBD.
      </p>
    </section>
  );
}
