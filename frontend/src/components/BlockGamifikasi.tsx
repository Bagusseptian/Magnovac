import { useState } from "react";
import type { QuizQuestion } from "../types";

interface Props {
  questions: QuizQuestion[];
  onNotify: (msg: string) => void;
}

const STORAGE_KEY = "magnovac_quiz_score_v1";
const LEGACY_STORAGE_KEY = "magma_bridge_quiz_score_v1";

export function BlockGamifikasi({ questions, onNotify }: Props) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [savedScore, setSavedScore] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
      return raw ? Number(raw) : 0;
    } catch {
      return 0;
    }
  });

  const correctCount = questions.filter((q) => answers[q.id] === q.correct_index).length;
  const currentScore = correctCount * 10;

  const badges: string[] = [];
  if (savedScore >= 10 || currentScore >= 10) badges.push("Siap Tas Siaga");
  if (savedScore >= 20 || currentScore >= 20) badges.push("Paham Tanda Bahaya");
  if (savedScore >= 30 || currentScore >= 30) badges.push("Warga Tangguh Gunung Api");

  const handleSaveScore = () => {
    const nextScore = Math.max(savedScore, currentScore);
    setSavedScore(nextScore);
    try {
      localStorage.setItem(STORAGE_KEY, String(nextScore));
    } catch {
      // Abaikan bila penyimpanan lokal diblokir
    }
    onNotify("Skor latihan disimpan di perangkat ini");
  };

  return (
    <section aria-labelledby="heading-gamifikasi" className="two-col-grid">
      <div className="panel">
        <h2 id="heading-gamifikasi" className="panel-heading">
          Tantangan kesiapsiagaan
        </h2>
        <p className="prose-block">
          Skor tersimpan secara lokal di perangkat ini saja tanpa papan peringkat publik demi keamanan pengguna anak.
        </p>

        <div style={{ display: "grid", gap: "1rem" }}>
          {questions.map((q, idx) => {
            const chosen = answers[q.id];
            const answered = chosen !== undefined;
            const isCorrect = chosen === q.correct_index;

            return (
              <fieldset
                key={q.id}
                style={{
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius-sm)",
                  padding: "0.75rem",
                }}
              >
                <legend style={{ fontWeight: 700 }}>
                  Pertanyaan {idx + 1}: {q.question}
                </legend>
                <div style={{ display: "grid", gap: "0.4rem", marginTop: "0.5rem" }}>
                  {q.options.map((opt, optIdx) => (
                    <label key={opt} className="switch-label" style={{ justifyContent: "flex-start" }}>
                      <input
                        type="radio"
                        name={q.id}
                        checked={chosen === optIdx}
                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
                {answered && (
                  <p style={{ margin: "0.5rem 0 0 0", fontWeight: 600 }}>
                    {isCorrect ? "Tepat. " : "Perlu diperbaiki. "}
                    {q.explanation}
                  </p>
                )}
              </fieldset>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <h3 className="panel-heading" style={{ fontSize: "1.1875rem" }}>
          Capaian lokal
        </h3>
        <table className="data-table">
          <tbody>
            <tr>
              <th scope="row">Skor sesi ini</th>
              <td>{currentScore} poin</td>
            </tr>
            <tr>
              <th scope="row">Skor terbaik tersimpan</th>
              <td>{savedScore} poin</td>
            </tr>
            <tr>
              <th scope="row">Lencana capaian</th>
              <td>{badges.length > 0 ? badges.join(", ") : "Jawab pertanyaan untuk membuka lencana"}</td>
            </tr>
          </tbody>
        </table>
        <div className="btn-row" style={{ marginTop: "1rem" }}>
          <button type="button" className="btn btn--primary" onClick={handleSaveScore}>
            Simpan skor latihan
          </button>
        </div>
      </div>
    </section>
  );
}
