import { useState } from "react";
import type { ContentBundle, UserProfile } from "../types";

interface Props {
  content: ContentBundle;
  profile: UserProfile;
  focusAgri: boolean;
  onToggleAgri?: (v: boolean) => void;
  onSpeakText: (text: string) => void;
}

type PhaseKey = "sebelum" | "saat" | "sesudah";

export function BlockEdukasi({ content, profile, focusAgri, onToggleAgri, onSpeakText }: Props) {
  const [phase, setPhase] = useState<PhaseKey>("sebelum");
  const [childCardIdx, setChildCardIdx] = useState<number>(0);

  const phaseSteps = content.edukasi?.[phase] || [];

  return (
    <section aria-labelledby="heading-edukasi" className="two-col-grid">
      <div>
        <div className="panel">
          <h2 id="heading-edukasi" className="panel-heading">
            Edukasi dan mitigasi
          </h2>

          <h3 className="panel-subheading">Dampak utama erupsi dan abu</h3>
          <table className="data-table">
            <tbody>
              <tr>
                <th scope="row">Lingkungan</th>
                <td>{content.impacts?.lingkungan}</td>
              </tr>
              <tr>
                <th scope="row">Kesehatan</th>
                <td>{content.impacts?.kesehatan}</td>
              </tr>
              <tr>
                <th scope="row">Infrastruktur</th>
                <td>{content.impacts?.infrastruktur}</td>
              </tr>
              <tr>
                <th scope="row">Sumber air</th>
                <td>{content.impacts?.sumber_air}</td>
              </tr>
            </tbody>
          </table>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              marginTop: "18px",
              marginBottom: "6px",
            }}
          >
            <div>
              <h3 className="panel-subheading" style={{ margin: 0 }}>
                🌾 Fokus pertanian dan peternakan (Panduan Agri)
              </h3>
              <p className="sheet-note" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
                Panduan khusus petani &amp; peternak lereng gunung untuk melindungi tanaman, ternak, dan pompa irigasi dari abu vulkanik.
              </p>
            </div>
            {onToggleAgri && (
              <button
                type="button"
                className={`btn ${focusAgri ? "btn--active" : ""}`}
                aria-pressed={focusAgri}
                onClick={() => onToggleAgri(!focusAgri)}
              >
                {focusAgri ? "Sembunyikan Tabel" : "Tampilkan Tabel"}
              </button>
            )}
          </div>

          {focusAgri && (
            <table className="data-table">
              <tbody>
                <tr>
                  <th scope="row">Tanaman pangan dan hortikultura</th>
                  <td>{content.agri?.tanaman}</td>
                </tr>
                <tr>
                  <th scope="row">Pakan dan air minum ternak</th>
                  <td>{content.agri?.ternak}</td>
                </tr>
                <tr>
                  <th scope="row">Mesin dan pompa irigasi</th>
                  <td>{content.agri?.mesin}</td>
                </tr>
                <tr>
                  <th scope="row">Pembersihan lahan pasca-abu</th>
                  <td>{content.agri?.pembersihan}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>

        <div className="panel">
          <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
            Sumber rujukan keselamatan
          </h3>
          <ul style={{ margin: 0, paddingLeft: "1.25rem" }}>
            {(content.sources || []).map((src) => (
              <li key={src} style={{ marginBottom: "0.35rem" }}>
                {src}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <div className="panel">
          <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
            Langkah penanggulangan per fase
          </h3>

          <div className="btn-row" role="tablist" aria-label="Fase penanggulangan bencana" style={{ marginBottom: "1rem" }}>
            {(
              [
                ["sebelum", "Sebelum"],
                ["saat", "Saat terjadi"],
                ["sesudah", "Sesudah"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={phase === key}
                className={`btn ${phase === key ? "btn--active" : ""}`}
                onClick={() => {
                  setPhase(key);
                  setChildCardIdx(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {profile === "anak" && phaseSteps.length > 0 ? (
            <div className="child-step-card">
              <div style={{ fontWeight: 700 }}>
                Pesan {childCardIdx + 1} dari {phaseSteps.length}
              </div>
              <p className="child-step-text">{phaseSteps[childCardIdx]}</p>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn"
                  disabled={childCardIdx === 0}
                  onClick={() => setChildCardIdx((i) => Math.max(0, i - 1))}
                >
                  Kembali
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={childCardIdx >= phaseSteps.length - 1}
                  onClick={() => setChildCardIdx((i) => Math.min(phaseSteps.length - 1, i + 1))}
                >
                  Lanjut
                </button>
              </div>
            </div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: "1.25rem" }}>
              {phaseSteps.map((line, i) => (
                <li key={i} style={{ marginBottom: "0.6rem", maxWidth: "var(--measure-max)" }}>
                  {line}
                </li>
              ))}
            </ul>
          )}

          {profile === "disabilitas" && (
            <div className="btn-row" style={{ marginTop: "1rem" }}>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => onSpeakText(phaseSteps.join(". "))}
              >
                Bacakan langkah fase ini
              </button>
            </div>
          )}
        </div>

        <div className="panel">
          <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
            Galeri video edukasi
          </h3>
          <div style={{ display: "grid", gap: "0.75rem" }}>
            {(content.videos || []).map((vid) => (
              <div
                key={vid.id}
                style={{
                  padding: "0.75rem",
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--color-bg)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                  <strong>{vid.title}</strong>
                  <span className="status-chip">{vid.status_label}</span>
                </div>
                <p style={{ margin: "0.4rem 0 0 0", fontSize: "0.9rem" }}>
                  Takarir ringkas ({vid.duration}): {vid.caption_summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
