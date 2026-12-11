import { useEffect, useRef, useState } from "react";
import type { CurrentState, HelicorderItem } from "../types";

interface Props {
  state: CurrentState;
  /** Rekaman helicorder MAGMA untuk gunung ini (gambar seismogram asli stasiun PVMBG). */
  helicorder?: HelicorderItem;
  globalPaused?: boolean;
  compact?: boolean;
}

export function SeismographPanel({
  state,
  helicorder,
  globalPaused = false,
  compact = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [localPaused, setLocalPaused] = useState(false);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const phaseRef = useRef(0);

  const isSimulation = state.mode === "SIMULATION";
  // Tanpa data resmi tidak ada angka yang ditampilkan: lebih baik "belum tersedia" daripada angka karangan.
  const seis =
    state.seismograph && (isSimulation || !state.seismograph.is_illustrative) ? state.seismograph : undefined;
  const showIllustration = isSimulation && !!seis;

  const levelColor =
    state.confirmed_level === 4
      ? "#C62828"
      : state.confirmed_level === 3
        ? "#E8720C"
        : state.confirmed_level === 2
          ? "#B88600"
          : "#167B48";

  const isPaused = globalPaused || localPaused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !seis) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const updateCanvasDims = () => {
      const widthCss = Math.max(260, canvas.clientWidth || 480);
      const heightCss = compact ? 120 : 185;
      canvas.width = widthCss * dpr;
      canvas.height = heightCss * dpr;
    };
    updateCanvasDims();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateCanvasDims) : null;
    if (ro) ro.observe(canvas);

    let rafId = 0;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const midY = h / 2;

      ctx.clearRect(0, 0, w, h);

      // Latar belakang kertas perekam seismograf
      ctx.fillStyle = "#0F1E38";
      ctx.fillRect(0, 0, w, h);

      // Garis kisi horizontal & vertikal
      ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
      ctx.lineWidth = 1 * dpr;
      for (let gx = 0; gx < w; gx += 40 * dpr) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 24 * dpr; gy < h; gy += 28 * dpr) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Garis tengah nol (dashed)
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Zona ambang waspada (band kuning transparan di tepi atas/bawah saat amplitudo tinggi)
      const thresholdOffset = h * 0.34;
      ctx.fillStyle = "rgba(224, 176, 0, 0.08)";
      ctx.fillRect(0, 0, w, midY - thresholdOffset);
      ctx.fillRect(0, midY + thresholdOffset, w, h - (midY + thresholdOffset));

      // Gelombang seismograf yang digerakkan langsung oleh amplitudo & frekuensi aktif
      const maxAmpNorm = Math.min(0.42, 0.07 + (seis.amplitude_mm / 55) * 0.35);
      const freqFactor = 0.09;
      const t = phaseRef.current;

      ctx.beginPath();
      const samples = 180;
      let peakX = w * 0.72;
      let peakY = midY;
      let maxAbs = 0;

      for (let i = 0; i <= samples; i++) {
        const px = (i / samples) * w;
        const env =
          0.38 +
          0.62 * Math.abs(Math.sin(i * 0.09 - t * 0.55)) * Math.exp(-Math.pow((i / samples - 0.72) * 2.2, 2)) +
          0.25;
        const wave =
          Math.sin(i * freqFactor * 4.2 - t * 3.1) * 0.65 +
          Math.sin(i * freqFactor * 9.5 - t * 5.2) * 0.35;
        const spikeBoost = state.anomaly_flag && i > samples * 0.66 && i < samples * 0.78 ? 1.35 : 1.0;
        const py = midY + wave * (h * maxAmpNorm) * env * spikeBoost * 0.72;

        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);

        const dist = Math.abs(py - midY);
        if (dist > maxAbs) {
          maxAbs = dist;
          peakX = px;
          peakY = py;
        }
      }

      ctx.strokeStyle = state.confirmed_level >= 3 ? "#F96D4B" : state.confirmed_level === 2 ? "#F7B917" : "#3FD47A";
      ctx.lineWidth = 2.2 * dpr;
      ctx.stroke();

      // Penanda puncak / anomali berbentuk lingkaran (tidak hanya mengandalkan warna)
      ctx.beginPath();
      ctx.arc(peakX, peakY, 4.5 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = state.anomaly_flag ? "#FF4D4F" : "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = "#0F1E38";
      ctx.stroke();

      if (!isPaused) {
        phaseRef.current += 0.045;
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (ro) ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [compact, isPaused, seis, showIllustration, state.anomaly_flag, state.confirmed_level]);

  return (
    <section className="panel" aria-label="Pembacaan seismograf stasiun pemantauan">
      <div className="panel-title-row">
        <div>
          <h3 className="panel-heading" style={{ marginBottom: "2px" }}>
            Pembacaan seismograf — {state.volcano_name}
          </h3>
          <p className="panel-subtitle">
            {`${state.volcano_name} • Mode ${state.mode === "SIMULATION" ? "Simulasi" : "Live PVMBG"} (${state.volcano_id === "merapi" ? state.report_id : "PVMBG-VAR"}).`}
          </p>
        </div>
        {!compact && showIllustration && (
          <button
            type="button"
            className="btn"
            aria-pressed={localPaused}
            onClick={() => setLocalPaused((p) => !p)}
          >
            {localPaused ? "Jalankan grafik" : "Jeda grafik"}
          </button>
        )}
      </div>

      <div className="seismo-canvas-wrap">
        {showIllustration ? (
          <>
            <p className="seismo-illustration-note" role="note">
              Ilustrasi latihan — bukan rekaman seismometer
            </p>
            <canvas
              ref={canvasRef}
              className="seismo-canvas"
              style={{ width: "100%", height: compact ? "120px" : "185px" }}
              role="img"
              aria-label={`Ilustrasi gelombang untuk latihan, bukan rekaman seismometer. Amplitudo skenario ${seis.amplitude_mm} milimeter.`}
            />
          </>
        ) : helicorder ? (
          <figure className="seismo-helicorder">
            <img
              src={helicorder.image_url}
              alt={`Rekaman helicorder ${helicorder.volcano_name}, stasiun ${helicorder.station} kanal ${helicorder.channel}`}
              loading="lazy"
            />
            <figcaption>
              Rekaman seismogram asli stasiun {helicorder.station} ({helicorder.channel}) •{" "}
              {helicorder.source_attribution || "Sumber: MAGMA Indonesia, PVMBG"}
            </figcaption>
          </figure>
        ) : (
          <p className="seismo-empty" role="status">
            Rekaman seismogram stasiun untuk {state.volcano_name} belum tersedia dari MAGMA saat ini.
          </p>
        )}
        {seis && (
          <div className="seismo-legend">
            <span className="seismo-pill" style={{ borderColor: levelColor, color: levelColor }}>
              Amplitudo maks: {seis.amplitude_mm} mm
            </span>
            <span className="seismo-pill">Kejadian (6 jam): {seis.quake_count_6h}x</span>
          </div>
        )}
      </div>

      {!compact && seis && (
        <>
          {/* Grafik Kegempaan Harian Stacked Bar Chart ala Web MAGMA Indonesia */}
          {(() => {
            const series = seis.quake_history_series && seis.quake_history_series.length > 0
              ? seis.quake_history_series
              : [];
            if (series.length === 0 && (!seis.quake_breakdown || seis.quake_breakdown.length === 0)) {
              return null;
            }
            const layers = [
              { key: "tektonik_jauh" as const, label: "Tektonik Jauh", color: "#4F74E3" },
              { key: "tektonik_lokal" as const, label: "Tektonik Lokal", color: "#06B6D4" },
              { key: "vulkanik_dangkal" as const, label: "Vulkanik Dangkal", color: "#B7DC2A" },
              { key: "vulkanik_dalam" as const, label: "Vulkanik Dalam", color: "#EAB308" },
              { key: "hybrid" as const, label: "Hybrid/Fase Banyak", color: "#4E566E" },
              { key: "low_freq" as const, label: "Low Freq", color: "#FB923C" },
              { key: "guguran" as const, label: "Guguran", color: "#8B67C9" },
              { key: "hembusan" as const, label: "Hembusan", color: "#16A34A" },
              { key: "lainnya" as const, label: "Lainnya", color: "#94A3B8" },
            ];
            const sumPt = (pt: (typeof series)[number]) =>
              (pt.tektonik_jauh || 0) +
              (pt.tektonik_lokal || 0) +
              (pt.vulkanik_dangkal || 0) +
              (pt.vulkanik_dalam || 0) +
              (pt.hybrid || 0) +
              (pt.low_freq || 0) +
              (pt.guguran || 0) +
              (pt.hembusan || 0) +
              (pt.lainnya || 0);
            const totals = series.map(sumPt);
            const rawMax = Math.max(...totals, 10);
            const yMax = Math.max(20, Math.ceil(rawMax / 25) * 25);
            const chartW = 540;
            const chartH = 185;
            const padL = 34;
            const padR = 10;
            const padT = 12;
            const padB = 42;
            const plotW = chartW - padL - padR;
            const plotH = chartH - padT - padB;
            const stepW = series.length > 0 ? plotW / series.length : plotW;
            const barW = Math.max(6, Math.min(13, stepW * 0.66));
            const activePt = hoveredDayIdx !== null ? series[hoveredDayIdx] : series[series.length - 1];
            const activeTotal = activePt ? sumPt(activePt) : seis.quake_count_6h;

            return (
              <div className="kegempaan-chart-box" aria-label="Grafik kegempaan harian MAGMA">
                <div className="kegempaan-chart-head">
                  <strong>
                    Grafik Kegempaan {state.volcano_name.replace("Gunung ", "")} (
                    {isSimulation ? `${series.length} hari, data latihan` : `${series.length} hari laporan PVMBG`})
                  </strong>
                  <span className="kegempaan-chart-sub">
                    {activePt ? `${activePt.date}: ${activeTotal}x` : `Total ${seis.quake_count_6h}x`}
                  </span>
                </div>

                {series.length > 0 && (
                  <div className="stacked-svg-wrap">
                    <svg viewBox={`0 0 ${chartW} ${chartH}`} width="100%" role="img" aria-label="Grafik batang bertumpuk jumlah gempa harian per kategori">
                      {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                        const val = Math.round(yMax * frac);
                        const y = padT + plotH - frac * plotH;
                        return (
                          <g key={frac}>
                            <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#E2E8F0" strokeWidth="1" />
                            <text x={padL - 5} y={y + 3} textAnchor="end" fontSize="9" fill="#475569" fontWeight="600">
                              {val}
                            </text>
                          </g>
                        );
                      })}

                      {series.map((pt, idx) => {
                        const bx = padL + idx * stepW + (stepW - barW) / 2;
                        let cumY = padT + plotH;
                        const isHovered = hoveredDayIdx === idx;
                        return (
                          <g
                            key={pt.date}
                            onMouseEnter={() => setHoveredDayIdx(idx)}
                            onMouseLeave={() => setHoveredDayIdx(null)}
                            style={{ cursor: "pointer" }}
                          >
                            {layers.map((layer) => {
                              const val = pt[layer.key] ?? 0;
                              if (val <= 0) return null;
                              const segH = (val / yMax) * plotH;
                              cumY -= segH;
                              return (
                                <rect
                                  key={layer.key}
                                  x={bx}
                                  y={cumY}
                                  width={barW}
                                  height={Math.max(1, segH)}
                                  fill={layer.color}
                                  opacity={hoveredDayIdx === null || isHovered ? 0.95 : 0.45}
                                />
                              );
                            })}
                            {(idx % 4 === 0 || idx === series.length - 1) && (
                                <text
                                  x={bx + barW / 2}
                                  y={padT + plotH + 10}
                                  textAnchor="end"
                                  fontSize="8"
                                  fill="#475569"
                                  transform={`rotate(-35 ${bx + barW / 2} ${padT + plotH + 10})`}
                                >
                                  {pt.date.startsWith("H-") ? pt.date : pt.date.slice(5)}
                                </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>

                    <div className="stacked-legend-row">
                      {layers.map((layer) => (
                        <span key={layer.key} className="stacked-legend-chip">
                          <i className="stacked-swatch" style={{ background: layer.color }} aria-hidden="true" />
                          <span>{layer.label}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {seis.quake_breakdown && seis.quake_breakdown.length > 0 && (
                  <div className="kegempaan-6h-strip" aria-label="Rincian 6 jam terakhir">
                    {seis.quake_breakdown.map((q) => (
                      <div key={q.quake_type} className="kegempaan-6h-chip">
                        <span className="kegempaan-6h-name">{q.quake_type}</span>
                        <strong>{q.count}x</strong>
                        <span className="kegempaan-6h-amp">{q.amp_min_mm}-{q.amp_max_mm} mm</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          <table className="data-table" style={{ marginTop: "10px" }}>
            <tbody>
              <tr>
                <th scope="row">Jenis getaran dominan</th>
                <td>{seis.dominant_event}</td>
              </tr>
              <tr>
                <th scope="row">Status lonjakan tunggal</th>
                <td>
                  {state.anomaly_flag
                    ? "Terdeteksi lonjakan sesaat (ditandai titik merah, tidak memicu alarm)"
                    : "Stabil mengikuti tren siklus tervalidasi"}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="panel-footnote">
            {isSimulation
              ? "Mode latihan: semua angka & grafik di panel ini adalah skenario latihan, bukan data PVMBG."
              : "Sumber: Laporan pengamatan aktivitas resmi MAGMA Indonesia (PVMBG)."}
          </p>
        </>
      )}
    </section>
  );
}
