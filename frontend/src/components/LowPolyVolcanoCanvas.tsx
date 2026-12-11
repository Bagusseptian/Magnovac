import { useEffect, useRef } from "react";
import type { VolcanoShapeVariant } from "../utils/volcanoGeo";

interface Props {
  level: number;
  size?: number;
  paused?: boolean;
  draggable?: boolean;
  /** null = arah angin belum diketahui; garis angin tidak digambar. */
  windDeg?: number | null;
  shapeVariant?: VolcanoShapeVariant;
  className?: string;
  ariaLabel?: string;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface TriFace {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  color: string;
  glow?: boolean;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

/**
 * Membangun mesh kerucut gunung api low-poly dengan siluet unik per gunung:
 * - "merapi": kubah puncak asimetris + bukaan Kawah Gendol Tenggara + alur lava
 * - "sumbing": kaldera tapal kuda lebar bertebing ganda
 * - "sindoro": strato-cone tinggi ramping bersudut curam
 */
function buildVolcanoBaseFaces(level: number, shapeVariant: VolcanoShapeVariant = "merapi"): TriFace[] {
  const segs = 14;
  const rings =
    shapeVariant === "sumbing"
      ? [
          { y: -0.78, r: 1.44 },
          { y: -0.30, r: 1.08 },
          { y: 0.12, r: 0.78 },
          { y: 0.50, r: 0.49 },
          { y: 0.24, r: 0.26 },
        ]
      : shapeVariant === "sindoro"
        ? [
            { y: -0.78, r: 1.24 },
            { y: -0.26, r: 0.88 },
            { y: 0.24, r: 0.54 },
            { y: 0.72, r: 0.26 },
            { y: 0.52, r: 0.13 },
          ]
        : [
            { y: -0.78, r: 1.36 },
            { y: -0.32, r: 0.98 },
            { y: 0.14, r: 0.65 },
            { y: 0.56, r: 0.37 },
            { y: 0.34, r: 0.18 },
          ];

  const paletteByLevel: Record<number, { base: string; mid: string; rim: string; crater: string; ridge: string }> = {
    1: {
      base: shapeVariant === "sumbing" ? "#1AB97A" : shapeVariant === "sindoro" ? "#16B05A" : "#1AC66A",
      mid: shapeVariant === "sumbing" ? "#1E6F5E" : "#15834B",
      rim: "#4C6275",
      crater: "#2E4050",
      ridge: "#139D55",
    },
    2: { base: "#27A864", mid: "#566863", rim: "#826E4D", crater: "#E0B000", ridge: "#1E8550" },
    3: { base: "#374966", mid: "#5D4248", rim: "#964622", crater: "#F27D14", ridge: "#2D3C54" },
    4: { base: "#252D46", mid: "#59242E", rim: "#AC2727", crater: "#FF6A2B", ridge: "#382130" },
  };
  const pal = paletteByLevel[level] || paletteByLevel[1];

  const grid: Vec3[][] = rings.map((ring, rIdx) => {
    const pts: Vec3[] = [];
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const isMerapiBreach = shapeVariant === "merapi" && (s === 4 || s === 5) && rIdx >= 2;
      const isSumbingNotch = shapeVariant === "sumbing" && (s === 2 || s === 9) && rIdx === 3;
      const dip = isMerapiBreach ? (rIdx === 3 ? -0.14 : -0.05) : isSumbingNotch ? 0.12 : 0;
      const ridgeBoost = s === 9 || s === 1 ? (shapeVariant === "sindoro" ? 0.04 : 0.1) : 0;
      const jitter = rIdx < 3 ? Math.sin(s * 2.1 + rIdx * 1.4) * 0.075 + ridgeBoost : Math.cos(s * 3.1) * 0.03;
      const rad = ring.r + jitter;
      const yJitter = (rIdx > 0 && rIdx < 4 ? Math.cos(s * 2.4 + rIdx) * 0.045 : 0) + dip;
      pts.push({
        x: Math.cos(ang) * rad,
        y: ring.y + yJitter,
        z: Math.sin(ang) * rad,
      });
    }
    return pts;
  });

  const faces: TriFace[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    const baseColor = r === 0 ? pal.base : r === 1 ? pal.mid : r === 2 ? pal.rim : pal.crater;
    const isGlow = r === 3 && level >= 2;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const isLavaChannel = (level >= 3 && s === 4 && r >= 1) || (level === 4 && s === 5 && r >= 2);
      const color = isLavaChannel ? (level === 4 ? "#FF7B24" : "#E8720C") : baseColor;
      const p00 = grid[r][s];
      const p01 = grid[r][next];
      const p10 = grid[r + 1][s];
      const p11 = grid[r + 1][next];
      faces.push({ a: p00, b: p10, c: p11, color, glow: isGlow || isLavaChannel });
      faces.push({ a: p00, b: p11, c: p01, color, glow: isGlow || isLavaChannel });
    }
  }

  const bottomCenter: Vec3 = { x: 0, y: -0.82, z: 0 };
  const craterCenter: Vec3 = { x: 0, y: 0.33, z: 0 };
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    faces.push({ a: grid[0][next], b: grid[0][s], c: bottomCenter, color: pal.base });
    faces.push({
      a: grid[4][s],
      b: grid[4][next],
      c: craterCenter,
      color: pal.crater,
      glow: level >= 2,
    });
  }

  return faces;
}

function addOctahedronFaces(
  faces: TriFace[],
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  color: string,
  glow: boolean
) {
  const top: Vec3 = { x: cx, y: cy + ry, z: cz };
  const bot: Vec3 = { x: cx, y: cy - ry, z: cz };
  const ring: Vec3[] = [
    { x: cx + rx, y: cy, z: cz },
    { x: cx, y: cy, z: cz + rx },
    { x: cx - rx, y: cy, z: cz },
    { x: cx, y: cy, z: cz - rx },
  ];
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    faces.push({ a: ring[i], b: top, c: ring[next], color, glow });
    faces.push({ a: ring[next], b: bot, c: ring[i], color, glow });
  }
}

/**
 * Membangun gumpalan kolom asap vulkanik, awan abu tertiup angin, dan percikan letusan kawah.
 */
function buildVolcanicEruptionFaces(level: number, elapsedSec: number, windDriftX: number): TriFace[] {
  const faces: TriFace[] = [];
  const plumeCount = level === 1 ? 3 : level === 2 ? 5 : level === 3 ? 7 : 9;
  const speed = level === 1 ? 0.36 : level === 2 ? 0.55 : level === 3 ? 0.78 : 1.05;

  // Kolom asap & kepulan abu vulkanik naik lalu terbawa arah angin
  for (let i = 0; i < plumeCount; i++) {
    const phase = (elapsedSec * speed + i / plumeCount) % 1;
    const maxHeight = level === 1 ? 0.65 : level === 2 ? 0.88 : level === 3 ? 1.15 : 1.38;
    const py = 0.54 + phase * maxHeight;
    const expand = 0.72 + Math.sin(phase * Math.PI) * 0.75;
    const drift = windDriftX * Math.pow(phase, 1.4) * (level >= 3 ? 0.52 : 0.28);
    const turbX = Math.sin(elapsedSec * 2.1 + i * 1.7) * 0.07 * (0.5 + phase);
    const turbZ = Math.cos(elapsedSec * 1.9 + i * 1.3) * 0.06 * (0.5 + phase);
    const rx = (0.14 + (i % 3) * 0.03) * expand * (level >= 3 ? 1.14 : 0.9);
    const ry = rx * 0.84;

    let color = "#DDE7F5";
    let glow = false;
    if (level === 2) {
      color = phase < 0.22 ? "#F4C242" : "#B8C4D8";
      glow = phase < 0.22;
    } else if (level === 3) {
      color = phase < 0.28 ? "#FF8429" : phase < 0.52 ? "#C29274" : "#95A3BA";
      glow = phase < 0.32;
    } else if (level === 4) {
      color = phase < 0.34 ? "#FF5326" : phase < 0.56 ? "#FFA22E" : "#7D879D";
      glow = phase < 0.42;
    }

    addOctahedronFaces(faces, drift + turbX, py, turbZ, rx, ry, color, glow);
  }

  // Lontaran bara / kerikil pijar dari kawah pada Level III & IV
  if (level >= 3) {
    const sparkCount = level === 4 ? 7 : 4;
    for (let j = 0; j < sparkCount; j++) {
      const spPhase = (elapsedSec * (level === 4 ? 1.35 : 0.95) + j / sparkCount) % 1;
      const spreadAng = j * 1.9 + Math.floor(elapsedSec * 0.5);
      const radius = spPhase * (level === 4 ? 0.58 : 0.38);
      const arcY = 0.56 + Math.sin(spPhase * Math.PI) * (level === 4 ? 0.78 : 0.45);
      const sx = Math.cos(spreadAng) * radius + windDriftX * spPhase * 0.16;
      const sz = Math.sin(spreadAng) * radius;
      const sSize = (1 - spPhase) * (level === 4 ? 0.075 : 0.055);
      if (sSize > 0.012) {
        addOctahedronFaces(
          faces,
          sx,
          arcY,
          sz,
          sSize,
          sSize,
          spPhase < 0.5 ? "#FFD147" : "#FF5A26",
          true
        );
      }
    }
  }

  return faces;
}

export function LowPolyVolcanoCanvas({
  level,
  size = 220,
  paused = false,
  draggable = true,
  windDeg: windDegProp = 135,
  shapeVariant = "merapi",
  className = "",
  ariaLabel = "Model 3D gunung api dengan animasi abu vulkanik dan aktivitas kawah",
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotRef = useRef({ yaw: 0.45, pitch: 0.25, dragging: false, lastX: 0, lastY: 0 });
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const baseFaces = buildVolcanoBaseFaces(level, shapeVariant);
    const sun = normalize({ x: 0.58, y: 0.78, z: 0.62 });
    const hasWind = windDegProp !== null;
    const windRad = (((windDegProp ?? 0) - 90) * Math.PI) / 180;
    const windDriftX = Math.cos(windRad) || 0.75;

    // Partikel debu abu tipis beterbangan searah angin
    const ashFlecks = Array.from({ length: level >= 3 ? 18 : level === 2 ? 10 : 5 }, (_, idx) => ({
      seed: idx * 1.73,
      speed: 0.28 + (idx % 5) * 0.08,
      baseY: 0.2 + (idx % 7) * 0.09,
    }));

    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;

    const project = (v: Vec3, yaw: number, pitch: number): Vec3 => {
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);

      const x1 = v.x * cy - v.z * sy;
      const z1 = v.x * sy + v.z * cy;
      const y2 = v.y * cp - z1 * sp;
      const z2 = v.y * sp + z1 * cp;
      return { x: x1, y: y2, z: z2 };
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const animate = !pausedRef.current;
      if (animate) {
        elapsedSec += dt;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const scale = size * 0.275 * dpr;
      const floatBob = animate ? Math.sin(elapsedSec * 1.8) * (3.2 * dpr) : 0;
      const tremorX = animate && level >= 4 ? Math.sin(elapsedSec * 30) * (1.8 * dpr) : 0;
      const cx = w / 2 + tremorX;
      const cy = h * 0.64 + floatBob;
      const camDist = 4.2;

      // Pendar cahaya kawah lembut di belakang puncak pada Level II–IV
      if (level >= 2) {
        const pulse = animate ? 0.85 + Math.sin(elapsedSec * 4.2) * 0.15 : 0.9;
        const glowRadius = scale * (level === 4 ? 1.55 : level === 3 ? 1.25 : 0.9);
        const grad = ctx.createRadialGradient(cx, cy - scale * 0.65, 2, cx, cy - scale * 0.65, glowRadius);
        const coreColor =
          level === 4
            ? `rgba(255, 92, 40, ${0.42 * pulse})`
            : level === 3
              ? `rgba(242, 125, 20, ${0.3 * pulse})`
              : `rgba(247, 185, 23, ${0.22 * pulse})`;
        grad.addColorStop(0, coreColor);
        grad.addColorStop(1, "rgba(255, 120, 40, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy - scale * 0.65, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      const eruptionFaces = buildVolcanicEruptionFaces(level, elapsedSec, windDriftX);
      const faces = baseFaces.concat(eruptionFaces);

      // Ayunan kamera pelan alami (bukan putaran gasing/orbit planet)
      const gentleSwayYaw =
        animate && !rotRef.current.dragging
          ? rotRef.current.yaw + Math.sin(elapsedSec * 0.55) * 0.24
          : rotRef.current.yaw;
      const gentlePitch = rotRef.current.pitch;

      const projected: Array<{
        pts: Array<{ x: number; y: number }>;
        depth: number;
        fill: string;
      }> = [];

      for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        const pa = project(f.a, gentleSwayYaw, gentlePitch);
        const pb = project(f.b, gentleSwayYaw, gentlePitch);
        const pc = project(f.c, gentleSwayYaw, gentlePitch);

        const n = normalize(cross(sub(pb, pa), sub(pc, pa)));
        if (n.z < -0.18) continue;

        const glowPulse = f.glow && animate ? 1.0 + Math.sin(elapsedSec * 5.0) * 0.16 : 1.05;
        const light = f.glow ? glowPulse : 0.56 + Math.max(0, dot(n, sun)) * 0.6;
        const fill = shadeHex(f.color, light);
        const depth = (pa.z + pb.z + pc.z) / 3;

        const toScreen = (p: Vec3) => {
          const persp = camDist / (camDist - p.z);
          return {
            x: cx + p.x * scale * persp,
            y: cy - p.y * scale * persp,
          };
        };

        projected.push({
          pts: [toScreen(pa), toScreen(pb), toScreen(pc)],
          depth,
          fill,
        });
      }

      projected.sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < projected.length; i++) {
        const tri = projected[i];
        ctx.beginPath();
        ctx.moveTo(tri.pts[0].x, tri.pts[0].y);
        ctx.lineTo(tri.pts[1].x, tri.pts[1].y);
        ctx.lineTo(tri.pts[2].x, tri.pts[2].y);
        ctx.closePath();
        ctx.fillStyle = tri.fill;
        ctx.fill();
        ctx.strokeStyle = tri.fill;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }

      // Serpihan abu vulkanik tipis beterbangan mengikuti angin
      for (const fleck of ashFlecks) {
        const fPhase = (elapsedSec * fleck.speed + fleck.seed) % 1;
        const fx = cx + Math.sin(fleck.seed * 4) * scale * 0.65 + windDriftX * fPhase * scale * 1.45;
        const fy = cy - fleck.baseY * scale - fPhase * scale * 1.15;
        const alpha = (1 - fPhase) * (level >= 3 ? 0.78 : 0.48);
        ctx.beginPath();
        ctx.arc(fx, fy, (level >= 3 ? 2.4 : 1.8) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = level >= 3 && fleck.seed % 2 > 1 ? `rgba(255, 168, 76, ${alpha})` : `rgba(218, 228, 242, ${alpha})`;
        ctx.fill();
      }

      // Garis aliran angin beranimasi melintasi puncak sesuai arah windDeg
      const ux = Math.cos(windRad);
      const uy = Math.sin(windRad);
      const px = -uy;
      const py = ux;
      for (let wIdx = 0; wIdx < (hasWind ? 3 : 0); wIdx++) {
        const streamProgress = (elapsedSec * 0.52 + wIdx * 0.34) % 1;
        const travel = (streamProgress - 0.5) * scale * 2.1;
        const laneOffset = (wIdx - 1) * scale * 0.44;
        const bx = cx + px * laneOffset + ux * travel;
        const by = cy - scale * 0.95 + py * laneOffset + uy * travel;
        const streamAlpha = Math.sin(streamProgress * Math.PI) * 0.48;
        const segLen = scale * 0.34;
        const ex = bx + ux * segLen;
        const ey = by + uy * segLen;

        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = `rgba(173, 224, 255, ${streamAlpha})`;
        ctx.lineWidth = 1.9 * dpr;
        ctx.lineCap = "round";
        ctx.stroke();

        // Kepala panah kecil penunjuk arah angin
        const headSize = 5 * dpr;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - ux * headSize + px * (headSize * 0.6), ey - uy * headSize + py * (headSize * 0.6));
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - ux * headSize - px * (headSize * 0.6), ey - uy * headSize - py * (headSize * 0.6));
        ctx.strokeStyle = `rgba(247, 185, 23, ${streamAlpha * 1.25})`;
        ctx.lineWidth = 1.9 * dpr;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [level, shapeVariant, size, windDegProp]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{
        width: size,
        height: size,
        cursor: draggable ? "grab" : "default",
        touchAction: "none",
        filter: "drop-shadow(0 18px 22px rgba(15, 23, 68, 0.3))",
      }}
      role="img"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        if (!draggable) return;
        rotRef.current.dragging = true;
        rotRef.current.lastX = e.clientX;
        rotRef.current.lastY = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!rotRef.current.dragging) return;
        const dx = e.clientX - rotRef.current.lastX;
        const dy = e.clientY - rotRef.current.lastY;
        rotRef.current.lastX = e.clientX;
        rotRef.current.lastY = e.clientY;
        rotRef.current.yaw += dx * 0.015;
        rotRef.current.pitch = Math.max(-0.15, Math.min(0.85, rotRef.current.pitch + dy * 0.01));
      }}
      onPointerUp={() => {
        rotRef.current.dragging = false;
      }}
      onPointerCancel={() => {
        rotRef.current.dragging = false;
      }}
    />
  );
}
