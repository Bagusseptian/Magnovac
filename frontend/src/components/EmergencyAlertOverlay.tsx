import { useEffect, useRef, useState } from "react";
import type { SmartAlert } from "../types";

/**
 * Peringatan darurat layar penuh bergaya Early Warning System (terinspirasi peringatan dini di Jepang):
 * piktogram besar hitam-kuning, nada peringatan dua-nada, getar, dan notifikasi sistem.
 *
 * Pelajaran dari kasus salah kirim peringatan: setiap layar selalu menyebut sumber, mode
 * (LATIHAN/SIMULASI ditandai sangat jelas), waktu terbit, dan bahwa Magnovac bukan kanal resmi PVMBG.
 */

type Condition = "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";

/**
 * Perintah inti 2–3 kata seperti peringatan dini di Jepang ("Segera mengungsi!"): dibaca dalam sekejap,
 * lalu rincian dan rekomendasi resmi PVMBG menyusul di bawahnya.
 */
export const EWS_ACTION_BY_LEVEL: Record<number, string> = {
  4: "SEGERA MENGUNGSI",
  3: "BERSIAP MENGUNGSI",
  2: "TINGKATKAN KEWASPADAAN",
  1: "PANTAU INFORMASI RESMI",
};

export function ewsActionText(level: number): string {
  return EWS_ACTION_BY_LEVEL[level] || EWS_ACTION_BY_LEVEL[1];
}

/** Pos evakuasi terdekat dari lokasi warga (hanya pos dengan koordinat nyata, bukan proyeksi). */
export interface EwsNearestPost {
  name: string;
  distanceKm: number;
  direction: string;
  route: string;
}

interface Props {
  alert: SmartAlert;
  levelRoman: string;
  levelName: string;
  accentHex: string;
  headline: string;
  nearestPost?: EwsNearestPost | null;
  submitting: boolean;
  onAck: (condition: Condition) => void;
  onDismiss: () => void;
  onOpenDetail: () => void;
}

const NOTIFY_SOUND_KEY = "magnovac_ews_sound";

export function playEwsChime(): void {
  try {
    const Ctx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime + 0.05;
    // Dua nada bergantian, tiga kali: mudah dikenali, tidak meniru nada siaran resmi mana pun
    const seq: Array<[number, number]> = [
      [988, 0],
      [740, 0.32],
      [988, 0.64],
      [740, 0.96],
      [988, 1.28],
      [740, 1.6],
    ];
    seq.forEach(([freq, t]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + t);
      gain.gain.exponentialRampToValueAtTime(0.28, now + t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + 0.3);
    });
    window.setTimeout(() => void ctx.close().catch(() => undefined), 2600);
  } catch {
    // Audio diblokir browser sampai ada interaksi pengguna — tombol "Bunyikan" tersedia
  }
}

/** Sumber yang jujur: teks Smart Alert ditulis posko, jadi PVMBG/BMKG hanya disebut sebagai dasar datanya. */
export function alertSourceText(alert: Pick<SmartAlert, "mode" | "source_type">): string {
  if (alert.mode === "SIMULATION") return "Latihan posko melalui Magnovac, bukan status resmi PVMBG";
  if (alert.source_type === "EARTHQUAKE") return "Berdasarkan data BMKG • ditulis posko melalui Magnovac";
  if (["STATUS_CHANGE", "VEN", "VONA"].includes(alert.source_type)) {
    return "Berdasarkan data MAGMA Indonesia, PVMBG • ditulis posko melalui Magnovac";
  }
  return "Pesan posko melalui Magnovac, bukan rilis resmi PVMBG";
}

export function showSystemNotification(alert: SmartAlert): void {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const prefix = alert.mode === "SIMULATION" ? "[LATIHAN] " : "";
    const n = new Notification(`${prefix}Peringatan ${alert.volcano_name}`, {
      body: `${alert.title}\n${alertSourceText(alert)}`,
      tag: alert.id,
      requireInteraction: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // Beberapa browser HP hanya mengizinkan notifikasi lewat service worker
  }
}

function VolcanoPictogram() {
  return (
    <svg viewBox="0 0 120 120" className="ews-pictogram" aria-hidden="true">
      <rect x="4" y="4" width="112" height="112" rx="10" fill="#FFD400" stroke="#111" strokeWidth="6" />
      {/* Kolom abu */}
      <path d="M52 44c-6-4-6-12 0-15 2-8 12-10 16-4 7-3 14 3 11 10 6 3 5 11-2 12-3 5-10 5-13 1-4 3-10 1-12-4z" fill="#111" />
      {/* Batu pijar terlempar */}
      <path d="M38 30l6 4-6 3z M86 26l-5 6 7 1z M30 46l7 1-4 5z" fill="#111" />
      {/* Tubuh gunung */}
      <path d="M14 104l30-46h12l6 8 6-8h12l30 46z" fill="#111" />
      {/* Aliran lava */}
      <path d="M58 66l-4 14 6-4 2 12 4-14-5 3z" fill="#FFD400" />
    </svg>
  );
}

export function EmergencyAlertOverlay({
  alert,
  levelRoman,
  levelName,
  accentHex,
  headline,
  nearestPost,
  submitting,
  onAck,
  onDismiss,
  onOpenDetail,
}: Props) {
  const isDrill = alert.mode === "SIMULATION";
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIFY_SOUND_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );

  useEffect(() => {
    if (soundOn) playEwsChime();
    try {
      if ("vibrate" in navigator) navigator.vibrate([400, 160, 400, 160, 800]);
    } catch {
      // ignore
    }
    showSystemNotification(alert);
    firstBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Bunyi & getar hanya sekali per alert yang muncul
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.id]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    try {
      localStorage.setItem(NOTIFY_SOUND_KEY, next ? "on" : "off");
    } catch {
      // ignore
    }
    if (next) playEwsChime();
  };

  const askPermission = async () => {
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
      if (res === "granted") showSystemNotification(alert);
    } catch {
      setNotifPerm("denied");
    }
  };

  const issued = (() => {
    const raw = String(alert.issued_at || "");
    const d = new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(raw) || !raw.includes("T") ? raw : `${raw}Z`);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleString("id-ID", {
          day: "numeric",
          month: "long",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Jakarta",
        }) + " WIB";
  })();

  return (
    <div className="ews-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="ews-title" aria-describedby="ews-headline">
      <div className={`ews-card ${isDrill ? "is-drill" : ""}`} style={{ ["--ews-accent" as string]: accentHex }}>
        <div className="ews-hazard-bar" aria-hidden="true" />
        <header className="ews-head">
          <span className="ews-kicker">{isDrill ? "LATIHAN • SIMULASI — BUKAN KEJADIAN NYATA" : "PERINGATAN DINI GUNUNG API"}</span>
          <span className="ews-time">{issued}</span>
        </header>

        <p className="ews-action" style={{ background: accentHex }}>
          {isDrill && <span className="ews-action-drill">LATIHAN</span>}
          {ewsActionText(alert.level)}
        </p>

        <div className="ews-body">
          <VolcanoPictogram />
          <div className="ews-main">
            <h2 id="ews-title" className="ews-title">
              {alert.volcano_name}
              <span className="ews-level" style={{ background: accentHex }}>
                Level {levelRoman} · {levelName}
              </span>
            </h2>
            <p id="ews-headline" className="ews-headline">
              {headline}
            </p>
            <p className="ews-where">
              {typeof alert.distance_km === "number"
                ? `Lokasi Anda ±${alert.distance_km} km dari pusat peringatan (radius ${Math.round(alert.target_radius_km || 0)} km).`
                : alert.target_area}
            </p>
          </div>
        </div>

        {nearestPost && (
          <div className="ews-post" aria-label="Pos evakuasi terdekat">
            <span className="ews-post-icon" aria-hidden="true">
              ➜
            </span>
            <div>
              <span className="ews-post-label">Pos evakuasi terdekat</span>
              <strong className="ews-post-name">{nearestPost.name}</strong>
              <span className="ews-post-meta">
                ±{nearestPost.distanceKm.toLocaleString("id-ID")} km ke arah {nearestPost.direction}
                {nearestPost.route ? ` • ${nearestPost.route}` : ""}
              </span>
            </div>
          </div>
        )}

        <div className="ews-official">
          <span className="ews-official-label">{alert.title}</span>
          <p>{alert.official_recommendation}</p>
        </div>

        <div className="ews-actions">
          <button ref={firstBtnRef} type="button" className="ews-btn ews-btn--safe" disabled={submitting} onClick={() => onAck("AMAN")}>
            ✓ Saya Aman
          </button>
          <button type="button" className="ews-btn ews-btn--evac" disabled={submitting} onClick={() => onAck("SIAGA_EVAKUASI")}>
            Menuju Pos Evakuasi
          </button>
          <button type="button" className="ews-btn ews-btn--help" disabled={submitting} onClick={() => onAck("BUTUH_BANTUAN")}>
            Saya Butuh Bantuan
          </button>
        </div>

        <div className="ews-secondary">
          <button type="button" className="ews-link-btn" onClick={onOpenDetail}>
            Lihat peta & jalur evakuasi
          </button>
          <button type="button" className="ews-link-btn" onClick={toggleSound} aria-pressed={soundOn}>
            {soundOn ? "🔔 Bunyi aktif" : "🔕 Bunyi mati"}
          </button>
          {notifPerm === "default" && (
            <button type="button" className="ews-link-btn" onClick={() => void askPermission()}>
              Aktifkan notifikasi HP
            </button>
          )}
          <button type="button" className="ews-link-btn" onClick={onDismiss}>
            Tutup, ingatkan nanti
          </button>
        </div>

        <p className="ews-footnote">
          {isDrill
            ? "Latihan simulasi oleh posko melalui Magnovac — level dan teks panduan di layar ini adalah skenario latihan, bukan status atau rekomendasi resmi PVMBG."
            : `${alertSourceText(alert)}.`}{" "}
          Magnovac bukan kanal peringatan resmi PVMBG — selalu ikuti arahan BPBD dan petugas setempat.
        </p>
      </div>
    </div>
  );
}
