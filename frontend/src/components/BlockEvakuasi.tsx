import { useState } from "react";
import type { ContentBundle, ParameterSet, UserProfile } from "../types";
import type { LocalizedEvacuationPost } from "../utils/volcanoGeo";

interface Props {
  content: ContentBundle;
  parameterSet: ParameterSet;
  profile: UserProfile;
  volcanoName?: string;
  localizedPosts?: LocalizedEvacuationPost[];
  onNotify: (msg: string) => void;
  onSpeakText: (text: string) => void;
}

export function BlockEvakuasi({
  content,
  parameterSet,
  profile,
  volcanoName = "Gunung Api Sekitar Anda",
  localizedPosts,
  onNotify,
  onSpeakText,
}: Props) {
  const scenarios = content.evacuation_scenarios || [];
  const [selectedId, setSelectedId] = useState<string>(scenarios[0]?.id || "latihan-waspada");
  const [childStepIdx, setChildStepIdx] = useState<number>(0);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [drillStatus, setDrillStatus] = useState<"idle" | "running" | "done">("idle");

  const activeScenario = scenarios.find((s) => s.id === selectedId) || scenarios[0];
  const steps = activeScenario ? activeScenario.steps[profile] || [] : [];
  const checklist = content.evakuasi?.checklist || [];
  const checkedCount = checklist.filter((item) => checkedItems[item]).length;

  const handleStart = () => {
    setDrillStatus("running");
    setChildStepIdx(0);
    onNotify("Latihan dimulai");
  };

  const handleSaveResult = () => {
    setDrillStatus("done");
    onNotify("Hasil latihan disimpan");
  };

  return (
    <section aria-labelledby="heading-evakuasi" className="two-col-grid">
      <div className="panel">
        <h2 id="heading-evakuasi" className="panel-heading">
          Simulasi evakuasi
        </h2>
        <div className="notice-box notice-box--sim">
          Latihan evakuasi terpisah dari data pemantauan nyata dan tidak memicu alarm dusun.
        </div>

        <div style={{ display: "grid", gap: "0.75rem", marginBottom: "1rem" }}>
          <label htmlFor="evak-scenario" style={{ fontWeight: 700 }}>
            Pilih skenario latihan evakuasi
          </label>
          <select
            id="evak-scenario"
            className="select-input"
            value={selectedId}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setChildStepIdx(0);
              setDrillStatus("idle");
            }}
          >
            {scenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.title}
              </option>
            ))}
          </select>

          <div className="btn-row">
            <button type="button" className="btn btn--primary" onClick={handleStart}>
              Mulai latihan
            </button>
            {profile === "disabilitas" && activeScenario && (
              <button
                type="button"
                className="btn"
                onClick={() => onSpeakText(`${activeScenario.title}. ${steps.join(". ")}`)}
              >
                Bacakan langkah evakuasi
              </button>
            )}
          </div>
        </div>

        <h3 className="panel-subheading">Tahapan berurutan</h3>
        {profile === "anak" && steps.length > 0 ? (
          <div className="child-step-card">
            <div style={{ fontWeight: 700 }}>
              Langkah {childStepIdx + 1} dari {steps.length}
            </div>
            <p className="child-step-text">{steps[childStepIdx]}</p>
            <div className="btn-row">
              <button
                type="button"
                className="btn"
                disabled={childStepIdx === 0}
                onClick={() => setChildStepIdx((i) => Math.max(0, i - 1))}
              >
                Langkah sebelumnya
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={childStepIdx >= steps.length - 1}
                onClick={() => setChildStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              >
                Langkah berikutnya
              </button>
            </div>
          </div>
        ) : (
          <ol className="step-list">
            {steps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>
        )}
      </div>

      <div>
        <div className="panel">
          <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
            Titik kumpul dan jalur aman — {volcanoName}
          </h3>
          {activeScenario && (
            <table className="data-table">
              <tbody>
                <tr>
                  <th scope="row">Titik kumpul utama</th>
                  <td>{localizedPosts && localizedPosts[0] ? localizedPosts[0].name : activeScenario.assembly_point}</td>
                </tr>
                <tr>
                  <th scope="row">Jalur aman</th>
                  <td>{localizedPosts && localizedPosts[0] ? localizedPosts[0].route : activeScenario.safe_route}</td>
                </tr>
                {(localizedPosts && localizedPosts.length > 0
                  ? localizedPosts.map((p) => ({
                      name: p.name,
                      distance_km: p.distanceKm,
                      capacity: p.capacity,
                      route: p.route,
                    }))
                  : parameterSet.evacuation_posts
                ).map((post) => (
                  <tr key={post.name}>
                    <th scope="row">{post.name}</th>
                    <td>
                      Jarak {post.distance_km} km, kapasitas {post.capacity} orang. {post.route}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="panel">
          <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
            Checklist kesiapan
          </h3>
          <div style={{ display: "grid", gap: "0.5rem", marginBottom: "1rem" }}>
            {checklist.map((item) => (
              <label key={item} className="switch-label" style={{ justifyContent: "flex-start" }}>
                <input
                  type="checkbox"
                  checked={Boolean(checkedItems[item])}
                  onChange={(e) =>
                    setCheckedItems((prev) => ({ ...prev, [item]: e.target.checked }))
                  }
                />
                <span>{item}</span>
              </label>
            ))}
          </div>

          <button type="button" className="btn btn--primary" onClick={handleSaveResult}>
            Simpan hasil latihan
          </button>

          {drillStatus === "done" && (
            <div className="notice-box" style={{ marginTop: "1rem" }} role="status">
              <strong>Ringkasan latihan:</strong> Skenario {activeScenario?.title} selesai dicatat dengan kesiapan perlengkapan {checkedCount} dari {checklist.length} butir.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
