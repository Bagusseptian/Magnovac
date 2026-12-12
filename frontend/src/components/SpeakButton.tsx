import { useSpeech } from "../hooks/useSpeech";

interface Props {
  text: string;
  label?: string;
  /** "besar" untuk tombol utama (mis. ringkasan untuk warga). */
  size?: "normal" | "besar";
}

/** Satu tombol suara untuk seluruh aplikasi: besar, jelas, dan berganti menjadi "Hentikan" saat berbicara. */
export function SpeakButton({ text, label = "Bacakan", size = "normal" }: Props) {
  const speech = useSpeech();
  if (!speech.supported || !text.trim()) return null;
  return (
    <button
      type="button"
      className={`speak-btn${size === "besar" ? " speak-btn--besar" : ""}${speech.speaking ? " is-speaking" : ""}`}
      aria-pressed={speech.speaking}
      onClick={() => (speech.speaking ? speech.stop() : speech.speak(text))}
    >
      <span className="speak-btn__icon" aria-hidden="true">
        {speech.speaking ? (
          <svg viewBox="0 0 24 24" width="20" height="20"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" width="20" height="20">
            <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
            <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        )}
      </span>
      {speech.speaking ? "Hentikan suara" : label}
    </button>
  );
}
