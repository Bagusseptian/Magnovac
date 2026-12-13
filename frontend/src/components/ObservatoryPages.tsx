import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AdminOverview,
  AdminSession,
  AlertMetrics,
  ContentBundle,
  CurrentState,
  DangerZones,
  DashboardPayload,
  DataMode,
  EarthquakeItem,
  GeohazardMyLocation,
  GeohazardOverview,
  GroundMovementItem,
  HelicorderItem,
  IncidentReport,
  IncidentTotals,
  MitigationSummary,
  MitigationTask,
  OfficerAccount,
  ScenarioSummary,
  SmartAlert,
  VisualStationItem,
  VolcanoNoticeItem,
} from "../types";
import { LevelShapeIcon } from "./LevelShapeIcon";
import { LowPolyVolcanoCanvas } from "./LowPolyVolcanoCanvas";
import { SeismographPanel } from "./SeismographPanel";
import { DangerZoneCard, describeDanger } from "./DangerZoneCard";
import { inArcs } from "../utils/dangerZone";
import { LaharRainCard, describeRain } from "./LaharRainCard";
import { SpeakButton } from "./SpeakButton";
import { FamilyPlanCard } from "./FamilyPlanCard";
import { HelicorderGuide } from "./HelicorderGuide";
import type { LocalTz, RainOutlook } from "../utils/rainLahar";
import { EmergencyAlertOverlay, alertSourceText, ewsActionText, type EwsNearestPost } from "./EmergencyAlertOverlay";
import { KrbEvacuationMap } from "./KrbEvacuationMap";
import { OsmImpactRadarMap } from "./OsmImpactRadarMap";
import { BlockEvakuasi } from "./BlockEvakuasi";
import { dirByIndex, slideTo } from "../utils/slideTransition";
import { BlockEdukasi } from "./BlockEdukasi";
import { BlockGamifikasi } from "./BlockGamifikasi";
import {
  bearingDegFromVolcano,
  buildLocationAwareEvacuationPlan,
  compassDirectionFromDeg,
  getHazardZonesForVolcano,
  normalizeVolcanoKey,
  PRESET_USER_LOCATIONS,
  VOLCANO_CATALOG,
  type Coordinates,
  type NearbyVolcanoEvaluation,
  angularDiffDeg,
} from "../utils/volcanoGeo";

export type AppPage = "explorer" | "detail" | "evakuasi" | "edukasi" | "gamifikasi" | "admin";
export type DetailTab = "ringkasan" | "laporan" | "seismograf" | "peta";
export type RoleView = "user" | "admin";

function WindCompassDial({ deg }: { deg: number }) {
  return (
    <div className="compass-dial-box" aria-hidden="true">
      <svg className="compass-dial-svg" viewBox="0 0 64 64" width="52" height="52">
        <circle cx="32" cy="32" r="29" fill="#EEF4FE" stroke="#93B4E2" strokeWidth="2" />
        <circle cx="32" cy="32" r="22.5" fill="none" stroke="#CBD5E1" strokeDasharray="2.5 3" strokeWidth="1.2" />
        <text x="32" y="12.5" textAnchor="middle" fontSize="8" fontWeight="800" fill="#B45309">U</text>
        <text x="53" y="35" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#132B57">T</text>
        <text x="32" y="57" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#132B57">S</text>
        <text x="11" y="35" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#132B57">B</text>
        <g
          className="compass-needle-group"
          style={{ transform: `rotate(${deg}deg)`, transformOrigin: "32px 32px" }}
        >
          <polygon points="32,14 36.5,33 32,29 27.5,33" fill="#D97706" />
          <polygon points="32,48 35,34 32,36.5 29,34" fill="#1E3A8A" />
          <circle cx="32" cy="32" r="3.2" fill="#FFFFFF" stroke="#132B57" strokeWidth="1.4" />
        </g>
      </svg>
    </div>
  );
}

function renderVolcanoBackdropSvg({
  idSuffix,
  shapeVariant,
  skyTop,
  skyMid,
  skyBottom,
  peakColor,
  accentGlow,
  level,
  className,
}: {
  idSuffix: string;
  shapeVariant: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  peakColor: string;
  accentGlow: string;
  level: number;
  className: string;
}) {
  const gradId = `skyReport-${idSuffix}`;
  const mainPeakPath =
    shapeVariant === "sumbing"
      ? "M40,220 L210,80 L255,95 L300,68 L345,98 L495,220 Z"
      : shapeVariant === "sindoro"
        ? "M55,220 L285,54 L515,220 Z"
        : "M30,220 L265,64 L288,72 L495,220 Z";

  return (
    <svg className={className} viewBox="0 0 600 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={skyTop} />
          <stop offset="56%" stopColor={skyMid} />
          <stop offset="100%" stopColor={skyBottom} />
        </linearGradient>
      </defs>
      <rect width="600" height="220" fill={`url(#${gradId})`} />
      <ellipse cx="290" cy="88" rx="110" ry="38" fill={accentGlow} opacity={level >= 3 ? 0.34 : 0.22} />
      <path d="M0,220 L0,152 L145,108 L315,155 L465,102 L600,148 L600,220 Z" fill="#0e1726" opacity="0.45" />
      <path d={mainPeakPath} fill={peakColor} />
      {level >= 3 ? (
        <ellipse cx="282" cy="70" rx="28" ry="12" fill={accentGlow} opacity="0.7" />
      ) : (
        <ellipse cx="288" cy="64" rx="46" ry="11" fill="#ffffff" opacity="0.28" />
      )}
      <path d="M350,220 L495,124 L600,192 L600,220 Z" fill="#0a1220" opacity="0.72" />
    </svg>
  );
}

function cleanAuthorLabel(raw: string): string {
  const cut = raw
    .split(/(?:\s+Gunung\s+Api\b|\s+terletak\s+di\b|\s+Tweet\b|\s+Whatsapp\b|\n)/i)[0]
    .replace(/#/g, ", ")
    .replace(/\s*,\s*/g, ", ")
    .trim()
    .replace(/^,+|,+$/g, "");
  return cut || "Petugas Pos PVMBG";
}

/** Batas bahaya ke arah rumah warga: dari rekomendasi PVMBG bila ada, selain itu radius KRB peta acuan. */
function dangerBoundary(
  zones: DangerZones | null | undefined,
  bearingDeg: number,
  catalogKrbKm: number
): { km: number; label: string; craterOnly: boolean } {
  if (zones?.crater_only) return { km: 0, label: "PVMBG: hanya area kawah dilarang", craterOnly: true };
  const ks = zones
    ? [...(zones.radius_km !== null ? [zones.radius_km] : []), ...zones.sectors.filter((s) => inArcs(s.arcs, bearingDeg)).map((s) => s.km)]
    : [];
  return ks.length
    ? { km: Math.max(...ks), label: `Zona bahaya PVMBG ±${Math.max(...ks)} km`, craterOnly: false }
    : { km: catalogKrbKm, label: `KRB peta acuan ±${catalogKrbKm} km`, craterOnly: false };
}

function ProximityTrack({
  distanceKm,
  krbKm,
  zoneLabel,
}: {
  distanceKm: number;
  krbKm: number;
  zoneLabel: string;
}) {
  const maxScaleKm = Math.max(40, Math.ceil((distanceKm + 5) / 10) * 10);
  const krbPct = Math.min(72, Math.max(2, (krbKm / maxScaleKm) * 100));
  const userPct = Math.min(96, Math.max(6, (distanceKm / maxScaleKm) * 100));
  const insideKrb = krbKm > 0 && distanceKm <= krbKm;

  return (
    <div
      className={`proximity-track-box ${insideKrb ? "is-danger" : ""}`}
      aria-label={`Jarak lokasi ${distanceKm.toFixed(1)} km dari puncak. ${zoneLabel}`}
    >
      <div className="proximity-track-head">
        <span>Puncak</span>
        <strong className={insideKrb ? "proximity-badge-danger" : "proximity-badge-safe"}>
          {insideKrb ? `Rumah di zona rawan (${distanceKm.toFixed(1)} km)` : `Rumah Anda ${distanceKm.toFixed(1)} km`}
        </strong>
      </div>
      <div className="proximity-bar-rail">
        <div className="proximity-krb-zone" style={{ width: `${krbPct}%` }} />
        <span
          className="proximity-krb-line"
          style={{ left: `${krbPct}%` }}
          title={`Batas zona KRB ${krbKm} km`}
        />
        <span
          className={`proximity-user-pin ${insideKrb ? "is-danger" : ""}`}
          style={{ left: `${userPct}%` }}
          title={`Posisi Anda ±${distanceKm.toFixed(1)} km`}
        />
      </div>
      <span className="proximity-zone-caption">{zoneLabel}</span>
    </div>
  );
}

interface VolcanoUnifiedCardProps {
  item: NearbyVolcanoEvaluation;
  level: number;
  meta: LevelVisualMeta;
  isMerapi: boolean;
  isSim: boolean;
  isActive: boolean;
  windKmh: number | null;
  windLabel: string;
  windDeg: number | null;
  quakeCount6h: number | null;
  /** false = level gunung ini belum termuat dari sumber resmi. */
  levelOfficial?: boolean;
  dangerZones: DangerZones | null | undefined;
  spinPaused: boolean;
  onFocus: () => void;
  onOpenDetail: () => void;
}

/** Bacaan seismik hanya dipakai bila resmi (atau skenario latihan di mode Simulasi). */
function officialSeis(s: CurrentState["seismograph"] | undefined, isSim: boolean) {
  return s && (isSim || !s.is_illustrative) ? s : undefined;
}

function VolcanoUnifiedCard({
  item,
  level,
  meta,
  isMerapi,
  isSim,
  isActive,
  windKmh,
  windLabel,
  windDeg,
  quakeCount6h,
  levelOfficial = true,
  dangerZones,
  spinPaused,
  onFocus,
  onOpenDetail,
}: VolcanoUnifiedCardProps) {
  const zone = dangerBoundary(dangerZones, item.bearingDeg, item.volcano.krbRadiusKm);
  const downwind = typeof windDeg === "number" && angularDiffDeg(item.bearingDeg, windDeg) <= 50 && item.distanceKm <= 45;
  return (
    <div
      className={`volcano-unified-wrap ${isActive ? "is-active" : ""}`}
      onClick={() => {
        if (!isActive) onFocus();
      }}
    >
      <div className="volcano-slide-3d">
        <LowPolyVolcanoCanvas
          level={level}
          size={148}
          paused={spinPaused || !isActive}
          windDeg={windDeg}
          shapeVariant={item.volcano.shapeVariant}
          draggable={isActive}
          ariaLabel={`Model 3D ${item.volcano.name} level ${level}`}
        />
      </div>

      <article className="hero-white-card hero-white-card--unified">
        <span className="slide-watermark" aria-hidden="true">
          {level}
        </span>

        <div className="slide-card-inner">
          <span
            className="slide-status-pill"
            style={{ background: meta.accentHex, color: "#ffffff" }}
          >
            <LevelShapeIcon level={level} size={14} />
            <span>
              Level {meta.roman} • {meta.name}
              {isMerapi ? (isSim ? " (Simulasi)" : " (Live)") : levelOfficial ? "" : " (status resmi belum termuat)"}
            </span>
          </span>

          <h2 className="slide-planet-name">{item.volcano.name}</h2>
          <p className="slide-planet-desc">
            {item.impactSummary}
          </p>

          <ProximityTrack distanceKm={item.distanceKm} krbKm={zone.km} zoneLabel={zone.label} />

          {/* Bahasa sehari-hari untuk warga: tanpa kode VONA/KRB; jarak & batas zona sudah ada di garis di atas */}
          <div className={`hero-facts-strip hero-facts-strip--unified ${isActive ? "" : "is-muted"}`}>
            <div className="hero-fact">
              <span className="hero-fact-label">Rumah Anda</span>
              <span className="hero-fact-val">Sisi {item.bearingFromVolcano} puncak</span>
            </div>
            <div className="hero-fact">
              <span className="hero-fact-label">Arah angin puncak</span>
              <span className="hero-fact-val">
                {windLabel}
                {typeof windKmh === "number" ? ` (${Math.round(windKmh)} km/j)` : ""}
              </span>
            </div>
            <div className="hero-fact">
              <span className="hero-fact-label">Rumah searah angin?</span>
              <span className="hero-fact-val">
                {typeof windDeg !== "number"
                  ? "Data angin belum ada"
                  : !downwind
                    ? "Tidak"
                    : level >= 3
                      ? "Ya — siapkan masker"
                      : "Ya — pantau kabar PVMBG"}
              </span>
            </div>
            <div className="hero-fact">
              <span className="hero-fact-label">{quakeCount6h !== null ? "Gempa laporan terakhir" : "Batas bahaya"}</span>
              <span className="hero-fact-val">
                {quakeCount6h !== null ? `${quakeCount6h} kali` : zone.craterOnly ? "Area kawah" : `${zone.km} km dari puncak`}
              </span>
            </div>
          </div>
        </div>
      </article>

      {isActive && (
        <button
          type="button"
          className="slide-cta-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail();
          }}
          aria-label={`Buka halaman detail, seismogram, dan peta KRB ${item.volcano.name}`}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </button>
      )}
    </div>
  );
}

interface Props {
  data: DashboardPayload;
  content: ContentBundle | null;
  scenarios: ScenarioSummary[];
  activePage: AppPage;
  onNavigatePage: (page: AppPage) => void;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  focusAgri: boolean;
  onToggleAgri: (v: boolean) => void;
  evacuationSimOn: boolean;
  onToggleEvacuationSim: (v: boolean) => void;
  gamificationOn: boolean;
  onToggleGamification: (v: boolean) => void;
  spinPaused: boolean;
  onToggleSpin: () => void;
  userCoords: Coordinates;
  onUserCoordsChange: (c: Coordinates) => void;
  geoInfo: {
    nearestName: string;
    merapiDistanceKm: number;
    bearingFromMerapi: string;
    impactVolcanoes: NearbyVolcanoEvaluation[];
    closestFallback: NearbyVolcanoEvaluation;
  };
  lastUpdatedText: string;
  onModeChange: (m: DataMode) => void;
  onReplayControl: (
    action: "load" | "play" | "pause" | "step" | "reset",
    scenario?: string,
    speed?: 1 | 10 | 60
  ) => Promise<void>;
  onManualLivePoll: () => Promise<void>;
  onSendIotTest: (mode: DataMode, level: number, confirmedLive: boolean) => Promise<void>;
  onAddDevice: (deviceId: string, locationLabel: string) => Promise<boolean>;
  onDeleteDevice: (deviceId: string) => Promise<void>;
  onAddEvacuationPost: (post: {
    name: string;
    distance_km: number;
    route: string;
    capacity: number;
  }) => Promise<boolean>;
  onDeleteEvacuationPost: (name: string) => Promise<void>;
  onAddShelterZone: (shelter: {
    name: string;
    sector: string;
    min_distance_km: number;
    notes: string;
  }) => Promise<boolean>;
  onDeleteShelterZone: (name: string) => Promise<void>;
  adminSession: AdminSession;
  onAdminLogin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onAdminLogout: () => Promise<void>;
  alerts: SmartAlert[];
  adminAlerts: SmartAlert[];
  alertMetrics: AlertMetrics;
  onAckAlert: (
    alertId: string,
    ack: {
      recipient_name: string;
      area_label: string;
      condition_status: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";
      notes: string;
      lat?: number | null;
      lon?: number | null;
    }
  ) => Promise<boolean>;
  onCreateAlert: (payload: {
    volcano_id: string;
    volcano_code?: string;
    volcano_name: string;
    level: number;
    title: string;
    summary: string;
    official_recommendation: string;
    target_area: string;
    target_recipients: number;
    target_lat?: number;
    target_lon?: number;
    target_radius_km?: number;
    mode: DataMode;
    sound_sirens?: boolean;
  }) => Promise<boolean>;
  tasks: MitigationTask[];
  taskSummary: MitigationSummary;
  onCreateTask: (task: {
    volcano_id: string;
    title: string;
    assignee: string;
    target_area: string;
    priority: "TINGGI" | "SEDANG" | "RENDAH";
    notes: string;
  }) => Promise<boolean>;
  onUpdateTaskStatus: (taskId: string, status: "BELUM" | "PROSES" | "SELESAI") => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  earthquakes: EarthquakeItem[];
  eqLoading: boolean;
  onFilterEarthquakes: (search?: string, startDate?: string, endDate?: string) => Promise<void>;
  myLocGeohazard: GeohazardMyLocation | null;
  visuals: VisualStationItem[];
  helicorders: HelicorderItem[];
  notices: VolcanoNoticeItem[];
  groundMovements: GroundMovementItem[];
  geohazardOverview: GeohazardOverview | null;
  liveLevels: Record<string, number>;
  adminOverview: AdminOverview | null;
  incidentReports: IncidentReport[];
  incidentTotalsAll: IncidentTotals;
  incidentTotalsVerified: IncidentTotals;
  onCreateIncidentReport: (payload: {
    volcano_code: string;
    area_label: string;
    deaths: number;
    missing: number;
    injured: number;
    evacuated: number;
    safe_count: number;
    shelter_name: string;
    notes: string;
    source_note: string;
  }) => Promise<boolean>;
  onUpdateIncidentVerification: (
    reportId: string,
    verification: "BELUM_TERVERIFIKASI" | "TERVERIFIKASI"
  ) => Promise<void>;
  onDeleteIncidentReport: (reportId: string) => Promise<void>;
  officers: OfficerAccount[];
  onCreateOfficer: (payload: { username: string; display_name: string; password: string; scope: string }) => Promise<boolean>;
  onUpdateOfficer: (username: string, patch: { active?: boolean; password?: string }) => Promise<boolean>;
  onDeleteOfficer: (username: string) => Promise<void>;
  onNotify: (msg: string) => void;
  speech: {
    supported: boolean;
    speaking: boolean;
    paused: boolean;
    rate: number;
    setRate: (r: number) => void;
    speak: (t: string) => void;
    togglePause: () => void;
    stop: () => void;
    isBusy: () => boolean;
  };
}

interface LevelVisualMeta {
  level: number;
  roman: string;
  name: string;
  shortDesc: string;
  accentHex: string;
  highlightColor: string;
  highlightText: string;
  guidance: string;
}

// Kode gunung api resmi MAGMA (ga_code) untuk katalog lokal Magnovac
const MAGMA_CODE_BY_ID: Record<string, string> = {
  merapi: "MER",
  sumbing: "SBG",
  sindoro: "SUN",
  dieng: "DIE",
  slamet: "SLA",
  kelud: "KLD",
  semeru: "SMR",
  tangkuban: "TPR",
  agung: "AGU",
};

// Daftar kode cakupan petugas (kode gunung MAGMA) + nama yang mudah dibaca
const SCOPE_LABELS: Array<[string, string]> = [
  ["NASIONAL", "Nasional — seluruh Indonesia"],
  ["MER", "Merapi"],
  ["SMR", "Semeru"],
  ["KLD", "Kelud"],
  ["BRO", "Bromo"],
  ["IJE", "Ijen"],
  ["RAU", "Raung"],
  ["SBG", "Sumbing"],
  ["SUN", "Sindoro"],
  ["DIE", "Dieng"],
  ["SLA", "Slamet"],
  ["MBB", "Merbabu"],
  ["TPR", "Tangkuban Parahu"],
  ["GAL", "Galunggung"],
  ["GTR", "Guntur"],
  ["PAP", "Papandayan"],
  ["SAL", "Salak"],
  ["GED", "Gede"],
  ["CER", "Ciremai"],
  ["KRA", "Anak Krakatau"],
  ["SIN", "Sinabung"],
  ["MAR", "Marapi"],
  ["AGU", "Agung"],
  ["AWU", "Awu"],
  ["LOK", "Lokon"],
  ["SOP", "Soputan"],
  ["GAM", "Gamalama"],
  ["IBU", "Ibu"],
  ["DUK", "Dukono"],
];
const SCOPE_NAME: Record<string, string> = Object.fromEntries(SCOPE_LABELS);

/** Waktu laporan resmi dari nomor laporan VAR (YYYYMMDDHHMM): `…1800` = periode 12:00–18:00, `…2400` = laporan harian. */
function reportTimeFromNotice(reportId: string | undefined | null, tz: string): { dateText: string; timeText: string } | null {
  const runs = String(reportId || "").match(/\d{12}/g);
  if (!runs) return null;
  const d = runs[runs.length - 1];
  const y = Number(d.slice(0, 4));
  const mo = Number(d.slice(4, 6));
  const da = Number(d.slice(6, 8));
  const hh = Number(d.slice(8, 10));
  const mm = d.slice(10, 12);
  if (!y || mo < 1 || mo > 12 || da < 1 || da > 31 || hh > 24) return null;
  const dateText = new Date(Date.UTC(y, mo - 1, da)).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  if (hh === 24) return { dateText, timeText: `Laporan harian 00:00–24:00 ${tz}` };
  const start = String((hh - 6 + 24) % 24).padStart(2, "0");
  return { dateText, timeText: `Periode ${start}:${mm}–${String(hh).padStart(2, "0")}:${mm} ${tz}` };
}

/** "2026-12-13T00:50:01" (jam kamera, waktu setempat) -> "13 Des 2026 pukul 00.50". */
function photoTakenText(iso: string): string {
  const [d, t = ""] = iso.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const bulan = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][m - 1] ?? "";
  return `${day} ${bulan} ${y} pukul ${t.slice(0, 5).replace(":", ".")}`;
}

const ADMIN_ICON_PATHS: Record<string, string> = {
  ringkasan: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  alert: "M3 10v4a1 1 0 0 0 1 1h3l6 4V5L7 9H4a1 1 0 0 0-1 1z M16.5 8.5a5 5 0 0 1 0 7 M19 6a8.5 8.5 0 0 1 0 12",
  warga: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8",
  korban: "M12 21s-7-4.4-9.5-9A5.4 5.4 0 0 1 12 6.3 5.4 5.4 0 0 1 21.5 12C19 16.6 12 21 12 21z M12 10v5 M9.5 12.5h5",
  tugas: "M9 11l3 3 8-8 M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  pemantauan: "M2 20l7-11 4 6 3-4 6 9z M9 9l1-4 2 2",
  evakuasi: "M12 21s-6-5.3-6-10.5a6 6 0 0 1 12 0C18 15.7 12 21 12 21z M12 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  perangkat: "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M16.2 7.8a6 6 0 0 1 0 8.4 M7.8 16.2a6 6 0 0 1 0-8.4 M19 5a10 10 0 0 1 0 14 M5 19A10 10 0 0 1 5 5",
  petugas: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M8 16.5c1-1.5 2.4-2.2 4-2.2s3 .7 4 2.2",
  data: "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5 M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
};

function AdminNavIcon({ id }: { id: string }) {
  return (
    <svg className="wp-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ADMIN_ICON_PATHS[id] || ADMIN_ICON_PATHS.ringkasan} />
    </svg>
  );
}

type AdminSectionId =
  | "ringkasan"
  | "alert"
  | "warga"
  | "korban"
  | "tugas"
  | "pemantauan"
  | "evakuasi"
  | "perangkat"
  | "petugas"
  | "data";

const ACK_STATUS_LABEL: Record<string, string> = {
  AMAN: "Aman",
  SIAGA_EVAKUASI: "Menuju pos evakuasi",
  BUTUH_BANTUAN: "Butuh bantuan",
};

// Backend SQLite menyimpan waktu UTC tanpa zona; tanpa "Z" browser akan salah membacanya sebagai waktu lokal
export function parseApiDate(iso: string | null | undefined): Date {
  const raw = String(iso || "").trim();
  if (!raw) return new Date(NaN);
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw);
  return new Date(hasZone || !raw.includes("T") ? raw : `${raw}Z`);
}

function formatWib(iso: string): string {
  try {
    return (
      parseApiDate(iso).toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Jakarta",
      }) + " WIB"
    );
  } catch {
    return iso;
  }
}

const LEVEL_META: Record<number, LevelVisualMeta> = {
  1: {
    level: 1,
    roman: "I",
    name: "Normal",
    shortDesc: "Aktivitas dasar stabil. Pantau rutin informasi resmi dan kenali pos aman terdekat.",
    accentHex: "#127A43",
    highlightColor: "#0F7A41",
    highlightText: "tenang dan terkendali",
    guidance: "Warga dapat beraktivitas sehari-hari seperti biasa sambil menjaga kesiapan dasar.",
  },
  2: {
    level: 2,
    roman: "II",
    name: "Waspada",
    shortDesc: "Kegempaan mulai meningkat. Siapkan masker dan dokumen penting keluarga.",
    accentHex: "#8A5E00",
    highlightColor: "#8A5E00",
    highlightText: "waspada aktif terpantau",
    guidance: "Jauhi area puncak dan hulu sungai, serta ikuti pembaruan laporan secara berkala.",
  },
  3: {
    level: 3,
    roman: "III",
    name: "Siaga",
    shortDesc: "Aktivitas meningkat nyata. Kelompok rentan bersiap menuju titik aman.",
    accentHex: "#B84D00",
    highlightColor: "#9A4700",
    highlightText: "siaga evakuasi terarah",
    guidance: "Siapkan tas siaga, amankan ternak dan sumber air, serta prioritaskan kelompok rentan.",
  },
  4: {
    level: 4,
    roman: "IV",
    name: "Awas",
    shortDesc: "Bahaya erupsi puncak. Segera kosongkan zona bahaya bersama petugas.",
    accentHex: "#B31D1D",
    highlightColor: "#B31D1D",
    highlightText: "evakuasi penuh segera",
    guidance: "Segera menuju titik kumpul aman resmi BPBD dengan masker dan kacamata pelindung.",
  },
};

export function ObservatoryPages({
  data,
  content,
  scenarios,
  activePage,
  onNavigatePage,
  detailTab,
  onDetailTabChange,
  focusAgri,
  onToggleAgri,
  evacuationSimOn,
  onToggleEvacuationSim,
  gamificationOn,
  onToggleGamification,
  spinPaused,
  onToggleSpin,
  userCoords,
  onUserCoordsChange,
  geoInfo,
  lastUpdatedText,
  onModeChange,
  onReplayControl,
  onManualLivePoll,
  onSendIotTest,
  onAddDevice,
  onDeleteDevice,
  onAddEvacuationPost,
  onDeleteEvacuationPost,
  onAddShelterZone,
  onDeleteShelterZone,
  adminSession,
  onAdminLogin,
  onAdminLogout,
  alerts,
  adminAlerts,
  alertMetrics,
  onAckAlert,
  onCreateAlert,
  tasks,
  taskSummary,
  onCreateTask,
  onUpdateTaskStatus,
  onDeleteTask,
  earthquakes,
  eqLoading,
  onFilterEarthquakes,
  myLocGeohazard,
  visuals,
  helicorders,
  notices,
  groundMovements,
  geohazardOverview,
  liveLevels,
  adminOverview,
  incidentReports,
  incidentTotalsAll,
  incidentTotalsVerified,
  onCreateIncidentReport,
  onUpdateIncidentVerification,
  onDeleteIncidentReport,
  officers,
  onCreateOfficer,
  onUpdateOfficer,
  onDeleteOfficer,
  onNotify,
  speech,
}: Props) {
  void onToggleEvacuationSim;
  void onToggleGamification;
  void alertMetrics; // metrik publik; dasbor memakai data per cakupan dari /api/admin/*

  const [roleView, setRoleView] = useState<RoleView>("user");
  const [selectedVolcanoId, setSelectedVolcanoId] = useState<string>(
    () => geoInfo.impactVolcanoes[0]?.volcano.id || geoInfo.closestFallback.volcano.id
  );

  // Otomatis fokus ke gunung terdekat setiap kali koordinat pengguna berubah (GPS/Preset/Manual)
  useEffect(() => {
    const primary = geoInfo.impactVolcanoes[0]?.volcano.id || geoInfo.closestFallback.volcano.id;
    setSelectedVolcanoId(primary);
  }, [userCoords.lat, userCoords.lon, geoInfo.closestFallback.volcano.id]);
  const [openDrawer, setOpenDrawer] = useState<"menu" | "devices" | null>(null);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [confirmLiveOpen, setConfirmLiveOpen] = useState(false);
  const [manualLat, setManualLat] = useState(String(userCoords.lat));
  const [manualLon, setManualLon] = useState(String(userCoords.lon));
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsDenied, setGpsDenied] = useState(false);
  const [showFallbackVolcano, setShowFallbackVolcano] = useState(false);
  const [newDeviceId, setNewDeviceId] = useState("");
  const [newDeviceLocation, setNewDeviceLocation] = useState("");
  const [loginUser, setLoginUser] = useState("petugas");
  const [loginPass, setLoginPass] = useState("");
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [ackName, setAckName] = useState("Warga Terdaftar");
  const [ackCondition, setAckCondition] = useState<"AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN">("AMAN");
  const [ackNotes, setAckNotes] = useState("");
  const [ackSubmitting, setAckSubmitting] = useState(false);
  const [ackDoneIds, setAckDoneIds] = useState<string[]>([]);
  const [alertModalOpen, setAlertModalOpen] = useState(false);

  const [newAlertTitle, setNewAlertTitle] = useState("");
  const [newAlertArea, setNewAlertArea] = useState("");
  const [newAlertRec, setNewAlertRec] = useState("");
  const [newAlertRecipients, setNewAlertRecipients] = useState("");
  const [creatingAlert, setCreatingAlert] = useState(false);
  const [newAlertVolcanoId, setNewAlertVolcanoId] = useState("");
  const [newAlertRadius, setNewAlertRadius] = useState("");
  // Level latihan hanya bisa dipilih di Mode Simulasi; di Live level selalu mengikuti status resmi PVMBG.
  const [drillAlertLevel, setDrillAlertLevel] = useState<number | null>(null);
  // null = ikut bawaan mode: latihan (Simulasi) langsung membunyikan sirene; Live harus dicentang sendiri
  const [alertSirenChoice, setAlertSirenChoice] = useState<boolean | null>(null);
  const [incVolcanoCode, setIncVolcanoCode] = useState("");
  const [incArea, setIncArea] = useState("");
  const [incDeaths, setIncDeaths] = useState("0");
  const [incMissing, setIncMissing] = useState("0");
  const [incInjured, setIncInjured] = useState("0");
  const [incEvacuated, setIncEvacuated] = useState("0");
  const [incSafe, setIncSafe] = useState("0");
  const [incShelter, setIncShelter] = useState("");
  const [incNotes, setIncNotes] = useState("");
  const [incSource, setIncSource] = useState("");
  const [savingIncident, setSavingIncident] = useState(false);
  const [adminSection, setAdminSection] = useState<AdminSectionId>("ringkasan");
  const [offUser, setOffUser] = useState("");
  const [offName, setOffName] = useState("");
  const [offPass, setOffPass] = useState("");
  const [offScope, setOffScope] = useState("MER");
  const [savingOfficer, setSavingOfficer] = useState(false);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPass, setResetPass] = useState("");
  const [confirmDeleteOfficer, setConfirmDeleteOfficer] = useState<string | null>(null);
  const [ewsDismissed, setEwsDismissed] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("magnovac_ews_dismissed");
      return raw ? (JSON.parse(raw) as string[]).slice(-50) : [];
    } catch {
      return [];
    }
  });
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskAssignee, setNewTaskAssignee] = useState("Tim TRC BPBD");
  const [newTaskArea, setNewTaskArea] = useState("Desa Penyangga KRB");
  const [newTaskPriority, setNewTaskPriority] = useState<"TINGGI" | "SEDANG" | "RENDAH">("TINGGI");
  const [newTaskNotes, setNewTaskNotes] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);

  const [eqSearch, setEqSearch] = useState("");
  const [eqStartDate, setEqStartDate] = useState("");
  const [eqEndDate, setEqEndDate] = useState("");
  const [geohazardFeedTab, setGeohazardFeedTab] = useState<"notices" | "gm" | "press">("notices");
  const [activeLightboxExtra, setActiveLightboxExtra] = useState<{
    title: string;
    imageUrl: string;
    caption: string;
  } | null>(null);
  const [photoBroken, setPhotoBroken] = useState(false);
  const [photoTakenAt, setPhotoTakenAt] = useState<string | null>(null);
  const [addingDevice, setAddingDevice] = useState(false);
  const [newPostName, setNewPostName] = useState("");
  const [newPostDist, setNewPostDist] = useState("8.5");
  const [newPostCapacity, setNewPostCapacity] = useState("450");
  const [newPostRoute, setNewPostRoute] = useState("");
  const [addingPost, setAddingPost] = useState(false);
  const [newShelterName, setNewShelterName] = useState("");
  const [newShelterSector, setNewShelterSector] = useState("");
  const [newShelterDist, setNewShelterDist] = useState("8.0");
  const [newShelterNotes, setNewShelterNotes] = useState("");
  const [addingShelter, setAddingShelter] = useState(false);
  const [liveVolcanoReports, setLiveVolcanoReports] = useState<
    Record<
      string,
      {
        level?: number;
        observed_at?: string;
        period_label?: string;
        report_timezone?: string;
        official_recommendation?: string;
        danger_zones?: DangerZones | null;
        wind_direction_deg?: number;
        wind_direction_label?: string;
        seismograph?: CurrentState["seismograph"];
      }
    >
  >({});

  const [brokenHeliIds, setBrokenHeliIds] = useState<Set<number>>(() => new Set());
  const [rainByVolcano, setRainByVolcano] = useState<Record<string, RainOutlook | null>>({});
  const liveVolcanoReportsRef = useRef(liveVolcanoReports);
  liveVolcanoReportsRef.current = liveVolcanoReports;

  // Level resmi PVMBG terkini: Merapi dari state utama, gunung lain dari laporan VAR / rekap /volcano/list/status-date
  const getLiveLevel = (v: { id: string; name: string; defaultLevel: number }): number => {
    if (v.id === "merapi") return data.current_state.confirmed_level;
    const fromReport = liveVolcanoReports[v.id]?.level;
    if (data.active_mode === "LIVE" && fromReport) return fromReport;
    return liveLevels[normalizeVolcanoKey(v.name)] ?? v.defaultLevel;
  };
  const isLevelOfficial = (v: { id: string; name: string }): boolean =>
    v.id === "merapi" ||
    (data.active_mode === "LIVE" && !!liveVolcanoReports[v.id]?.level) ||
    liveLevels[normalizeVolcanoKey(v.name)] !== undefined;

  const displayedVolcanoes: NearbyVolcanoEvaluation[] =
    geoInfo.impactVolcanoes.length > 0
      ? geoInfo.impactVolcanoes
      : showFallbackVolcano
        ? [geoInfo.closestFallback]
        : [];

  const selectedEval =
    displayedVolcanoes.find((item) => item.volcano.id === selectedVolcanoId) ||
    displayedVolcanoes[0] ||
    geoInfo.closestFallback;
  const activeShapeVariant = selectedEval?.volcano.shapeVariant || "merapi";
  const isMerapiFocus = !selectedEval || selectedEval.volcano.id === "merapi";

  // Ambil laporan VAR resmi untuk SEMUA gunung yang tampil di sekitar pengguna (berurutan, sekali per gunung)
  const reportAttemptedRef = useRef<Set<string>>(new Set());
  const displayedIdsKey = displayedVolcanoes.map((d) => d.volcano.id).join(",");
  const merapiHasLivePhoto = Boolean(data.current_state.seismograph.eruption?.visual_photo_url);
  useEffect(() => {
    const ids = Array.from(
      new Set([selectedEval?.volcano.id || "", ...displayedIdsKey.split(",")].filter(Boolean))
    );
    const pending = ids.filter((vId) => {
      if (vId === "merapi" && merapiHasLivePhoto) return false;
      return !reportAttemptedRef.current.has(vId);
    });
    if (pending.length === 0) return;
    pending.forEach((vId) => reportAttemptedRef.current.add(vId));
    let cancelled = false;
    void (async () => {
      for (const vId of pending) {
        try {
          const res = await fetch(`/api/volcano/${encodeURIComponent(vId)}/report`);
          const json = res.ok ? await res.json() : null;
          if (cancelled) return;
          if (json && json.ok) {
            setLiveVolcanoReports((prev) => ({ ...prev, [vId]: json }));
          } else {
            reportAttemptedRef.current.delete(vId);
          }
        } catch {
          reportAttemptedRef.current.delete(vId);
        }
      }
    })();
    return () => {
      cancelled = true;
      pending.forEach((vId) => {
        if (!liveVolcanoReportsRef.current[vId]) reportAttemptedRef.current.delete(vId);
      });
    };
  }, [selectedEval?.volcano.id, displayedIdsKey, merapiHasLivePhoto]);

  // Prakiraan hujan di puncak gunung terpilih (Open-Meteo lewat backend, cache 30 menit), sekali per gunung.
  const rainVolcano = selectedEval?.volcano;
  useEffect(() => {
    if (!rainVolcano || rainVolcano.id in rainByVolcano) return;
    let cancelled = false;
    void fetch(`/api/weather/summit?lat=${rainVolcano.lat}&lon=${rainVolcano.lon}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; rain?: RainOutlook | null } | null) => {
        if (!cancelled) setRainByVolcano((p) => ({ ...p, [rainVolcano.id]: j?.ok ? j.rain ?? null : null }));
      })
      .catch(() => {
        if (!cancelled) setRainByVolcano((p) => ({ ...p, [rainVolcano.id]: null }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rainVolcano?.id]);

  // Hanya stasiun gunung yang sedang dilihat (bukan 4 stasiun pertama se-Indonesia).
  const viewHelicorders = helicorders.filter((h) => h.volcano_code === MAGMA_CODE_BY_ID[selectedEval.volcano.id]);
  const fetchedVolcanoReport = liveVolcanoReports[selectedEval.volcano.id];
  const liveReport =
    !isMerapiFocus && data.active_mode === "LIVE" ? fetchedVolcanoReport : undefined;
  const viewReportProfile = selectedEval.volcano.reportProfile;

  const confirmedLevel = isMerapiFocus
    ? data.current_state.confirmed_level
    : liveReport?.level || getLiveLevel(selectedEval.volcano);
  const activeMeta = LEVEL_META[confirmedLevel] || LEVEL_META[1];
  const viewVolcanoName = isMerapiFocus ? data.current_state.volcano_name : selectedEval.volcano.name;
  const viewDistanceKm = isMerapiFocus ? geoInfo.merapiDistanceKm : selectedEval.distanceKm;
  const viewWindDeg = isMerapiFocus
    ? data.parameter_set.wind_direction_deg
    : liveReport?.wind_direction_deg ?? null;
  const viewWindLabel = isMerapiFocus
    ? data.parameter_set.wind_direction_label
    : liveReport?.wind_direction_label || "Belum tersedia";
  const { lat: vLat, lon: vLon } = selectedEval.volcano;
  // Lintang negatif = selatan (LS); dihitung dari angka, bukan dari teks label.
  const viewCoordsLabel = `${Math.abs(vLat).toFixed(3)}° ${vLat < 0 ? "LS" : "LU"}, ${Math.abs(vLon).toFixed(3)}° ${vLon < 0 ? "BB" : "BT"}`;
  const viewElevationM = isMerapiFocus
    ? data.current_state.seismograph.eruption?.elevation_m || 2968
    : selectedEval.volcano.elevation_m;
  const viewRegionLabel = isMerapiFocus
    ? "Sleman, Magelang, Boyolali, Klaten, DIY & Jawa Tengah"
    : selectedEval.volcano.province;
  const viewAuthor = isMerapiFocus
    ? cleanAuthorLabel(data.current_state.seismograph.climatology?.author || fetchedVolcanoReport?.seismograph?.climatology?.author || "")
    : cleanAuthorLabel(liveReport?.seismograph?.climatology?.author || "");
  const viewVisualObservation = isMerapiFocus
    ? data.current_state.seismograph.climatology?.visual_observation ||
      fetchedVolcanoReport?.seismograph?.climatology?.visual_observation ||
      ""
    : liveReport?.seismograph?.climatology?.visual_observation || "";
  const viewPeriodLabel = isMerapiFocus
    ? data.current_state.seismograph.climatology?.period_label || fetchedVolcanoReport?.seismograph?.climatology?.period_label || ""
    : liveReport?.seismograph?.climatology?.period_label || "";
  const viewPhotoUrl = isMerapiFocus
    ? data.current_state.seismograph.eruption?.visual_photo_url ||
      fetchedVolcanoReport?.seismograph?.eruption?.visual_photo_url ||
      ""
    : fetchedVolcanoReport?.seismograph?.eruption?.visual_photo_url || "";

  useEffect(() => {
    setPhotoBroken(false);
  }, [viewPhotoUrl, selectedEval?.volcano.id]);

  // Jam pengambilan foto dibaca server dari cap waktu yang tercetak di gambar (bukan dari periode laporan).
  useEffect(() => {
    setPhotoTakenAt(null);
    if (!viewPhotoUrl) return;
    let cancelled = false;
    void fetch(`/api/photo-time?url=${encodeURIComponent(viewPhotoUrl)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { taken_at?: string | null } | null) => {
        if (!cancelled) setPhotoTakenAt(j?.taken_at ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [viewPhotoUrl]);

  // Hanya data resmi: gunung tanpa laporan PVMBG yang termuat tidak diberi angka pengganti.
  const merapiSeis = officialSeis(data.current_state.seismograph, data.active_mode === "SIMULATION");
  const viewSeis = isMerapiFocus ? merapiSeis : officialSeis(liveReport?.seismograph, data.active_mode === "SIMULATION");
  const viewSeismoState: CurrentState = isMerapiFocus
    ? data.current_state
    : {
        ...data.current_state,
        volcano_id: selectedEval.volcano.id,
        volcano_name: selectedEval.volcano.name,
        confirmed_level: confirmedLevel,
        observed_at: liveReport?.observed_at || data.current_state.observed_at,
        seismograph: viewSeis as CurrentState["seismograph"],
        anomaly_flag: false,
        ash_impact_status:
          viewWindDeg === null
            ? "Arah sebaran abu belum tersedia dari sumber resmi"
            : `Arah angin puncak ke ${viewWindLabel} (${Math.round(viewWindDeg)}°)`,
      };

  const usingReferenceProfile = !isMerapiFocus && !liveReport;
  const viewReportObservedAt = fetchedVolcanoReport?.observed_at || viewSeismoState.observed_at;
  const viewReportTz =
    (!isMerapiFocus ? fetchedVolcanoReport?.report_timezone : "") ||
    (viewPeriodLabel.includes("WITA") ? "WITA" : viewPeriodLabel.includes("WIT") ? "WIT" : "WIB");
  const viewReportIana =
    viewReportTz === "WITA" ? "Asia/Makassar" : viewReportTz === "WIT" ? "Asia/Jayapura" : "Asia/Jakarta";
  const noticeTime = reportTimeFromNotice(
    isMerapiFocus ? data.current_state.report_id : (fetchedVolcanoReport as { report_id?: string } | undefined)?.report_id,
    viewReportTz
  );
  const viewReportTimeText = noticeTime
    ? noticeTime.timeText
    : usingReferenceProfile
    ? "Laporan resmi PVMBG untuk gunung ini belum termuat"
    : viewPeriodLabel
    ? `Periode ${viewPeriodLabel}`
    : `Data diambil pukul ${parseApiDate(viewReportObservedAt).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: viewReportIana,
      })} ${viewReportTz}`;
  const clim = viewSeis?.climatology;

  const viewHazardZones = getHazardZonesForVolcano(
    selectedEval.volcano,
    data.parameter_set.hazard_zones
  );
  const activeZone =
    viewHazardZones.find((z) => z.level === confirmedLevel) || viewHazardZones[0];
  const onlineDevices = data.devices.filter((d) => d.status === "ONLINE").length;

  const isSim = data.active_mode === "SIMULATION";

  // Warga hanya melihat alert yang radius targetnya mencakup lokasi mereka
  const targetedAlerts = alerts.filter((a) => a.is_targeted_to_you);
  const isAcked = (a: SmartAlert) => Boolean(a.you_acknowledged) || ackDoneIds.includes(a.id);
  // Alert yang masih perlu dijawab warga: terbit < 24 jam, belum dijawab, dan tidak tergantikan alert
  // lebih baru untuk gunung yang sama yang sudah dijawab. Aturan sama dengan layar darurat.
  // Alert yang sudah ditutup (mis. simulasi dikembalikan normal) tidak lagi meminta jawaban warga.
  const isRecentAlert = (a: SmartAlert) =>
    !a.closed_at && Date.now() - parseApiDate(a.issued_at).getTime() < 24 * 3600 * 1000;
  const pendingAlerts = targetedAlerts.filter(
    (a) =>
      isRecentAlert(a) &&
      !isAcked(a) &&
      !targetedAlerts.some(
        (o) =>
          o.id !== a.id &&
          o.volcano_id === a.volcano_id &&
          isAcked(o) &&
          parseApiDate(o.issued_at).getTime() >= parseApiDate(a.issued_at).getTime()
      )
  );
  // Kartu & tombol peringatan hanya untuk alert yang masih menunggu jawaban warga. Setelah dijawab,
  // kartu hilang (konfirmasi ditandai lewat notifikasi singkat); muncul lagi bila ada alert baru.
  const activeAlert: SmartAlert | undefined =
    pendingAlerts.find((a) => a.volcano_id === selectedEval?.volcano.id) || pendingAlerts[0];
  const ackPillText = (a: SmartAlert) =>
    a.target_recipients > 0
      ? `${a.ack_count}/${a.target_recipients} warga (${a.ack_ratio_pct}%)`
      : `${a.ack_count} warga sudah konfirmasi`;
  // Sumber teks rekomendasi: laporan VAR gunung terpilih, teks level aktif dasbor (Merapi; skenario saat Simulasi),
  // atau panduan umum buatan Magnovac bila laporan belum termuat (tidak boleh disebut rekomendasi PVMBG).
  const recFromReport = liveReport?.official_recommendation || "";
  const recFromDashboard = isMerapiFocus ? data.official_recommendation || "" : "";
  const recKind: "OFFICIAL" | "SCENARIO" | "GUIDANCE" = recFromReport
    ? "OFFICIAL"
    : recFromDashboard
      ? isSim
        ? "SCENARIO"
        : "OFFICIAL"
      : "GUIDANCE";
  const officialRecommendationText = recFromReport || recFromDashboard || activeMeta.guidance;
  const recTitle =
    recKind === "OFFICIAL"
      ? `Rekomendasi Resmi PVMBG (Level ${activeMeta.roman})`
      : recKind === "SCENARIO"
        ? `Rekomendasi Skenario Latihan (Level ${activeMeta.roman})`
        : `Panduan Umum Level ${activeMeta.roman} (laporan PVMBG belum termuat)`;
  const viewDangerZones = isMerapiFocus ? data.danger_zones : liveReport?.danger_zones;
  const trustedZones = recKind !== "GUIDANCE" ? viewDangerZones : null;
  const zoneRivers = trustedZones ? Array.from(new Set(trustedZones.sectors.flatMap((s) => s.rivers))) : [];
  const viewRain = rainByVolcano[selectedEval.volcano.id] ?? null;
  const dangerText = trustedZones
    ? describeDanger(trustedZones, selectedEval.distanceKm, selectedEval.bearingDeg, viewVolcanoName, recKind === "SCENARIO")
    : null;
  const rainText = viewRain
    ? describeRain(
        viewRain,
        viewVolcanoName,
        confirmedLevel,
        zoneRivers,
        recKind !== "GUIDANCE" ? officialRecommendationText : "",
        viewReportTz as LocalTz
      )
    : null;
  // Satu ringkasan suara untuk warga (terutama lansia): status, posisi terhadap zona, hujan/lahar, tindakan.
  const citizenSummary = [
    isSim ? "Ini latihan, bukan kejadian nyata." : "",
    `${viewVolcanoName}: status ${activeMeta.name}, Level ${activeMeta.roman}.`,
    dangerText ? `${dangerText.headline} ${dangerText.action}` : activeMeta.guidance,
    rainText && rainText.risk !== "RENDAH" ? `${rainText.headline} ${rainText.advice[0] || ""}` : "",
    "Ikuti selalu arahan BPBD dan petugas.",
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/–/g, " sampai ");

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    const res = await onAdminLogin(loginUser.trim(), loginPass);
    setLoggingIn(false);
    if (!res.ok) {
      setLoginError(res.error || "Username atau kata sandi salah.");
    } else {
      setLoginPass("");
    }
  };

  const handleQuickAckSubmit = async (
    alertObj: SmartAlert,
    condition: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN"
  ) => {
    setAckSubmitting(true);
    const ok = await onAckAlert(alertObj.id, {
      recipient_name: ackName.trim() || "Warga Magnovac",
      area_label: userCoords.label.split("(")[0].trim() || "Wilayah Sekitar",
      condition_status: condition,
      notes: ackNotes.trim(),
      lat: userCoords.lat,
      lon: userCoords.lon,
    });
    setAckSubmitting(false);
    if (ok) {
      setAckDoneIds((prev) => (prev.includes(alertObj.id) ? prev : [...prev, alertObj.id]));
      setAckNotes("");
      setAlertModalOpen(false);
    }
  };

  const officerScope = String(adminSession.scope || "NASIONAL").toUpperCase();
  const isNationalOfficer = officerScope === "NASIONAL";
  const scopeLabel = isNationalOfficer
    ? "Cakupan: Nasional (seluruh Indonesia)"
    : `Cakupan: Posko wilayah ${
        VOLCANO_CATALOG.find((v) => MAGMA_CODE_BY_ID[v.id] === officerScope)?.name || officerScope
      } (${officerScope})`;
  const alertVolcanoOptions = VOLCANO_CATALOG.filter(
    (v) => isNationalOfficer || MAGMA_CODE_BY_ID[v.id] === officerScope
  );
  const effectiveAlertVolcanoId = alertVolcanoOptions.some((v) => v.id === newAlertVolcanoId)
    ? newAlertVolcanoId
    : alertVolcanoOptions.find((v) => v.id === selectedEval.volcano.id)?.id ||
      alertVolcanoOptions[0]?.id ||
      selectedEval.volcano.id;
  const alertTargetVolcano =
    VOLCANO_CATALOG.find((v) => v.id === effectiveAlertVolcanoId) || selectedEval.volcano;
  const alertOfficialLevel = getLiveLevel(alertTargetVolcano);
  const alertTargetLevel = isSim && drillAlertLevel ? drillAlertLevel : alertOfficialLevel;
  const alertSoundSirens = alertSirenChoice ?? isSim;
  // Pilihan sirene tidak boleh terbawa antar mode (centang di latihan jangan ikut tercentang di Live).
  useEffect(() => {
    setAlertSirenChoice(null);
  }, [isSim]);
  const alertDefaultRadius = ({ 1: 5, 2: 8, 3: 15, 4: 20 } as Record<number, number>)[alertTargetLevel] || 15;
  // Latihan dengan level berbeda dari status saat ini: rekomendasi bawaan mengikuti level latihan, bukan
  // rekomendasi Level I yang sedang berlaku (mis. Level IV tidak boleh berisi "beraktivitas seperti biasa").
  const isDrillLevelOverride = isSim && drillAlertLevel !== null && drillAlertLevel !== alertOfficialLevel;
  const alertTargetOfficialRec = isDrillLevelOverride
    ? `Latihan Level ${LEVEL_META[alertTargetLevel]?.roman || alertTargetLevel} (${LEVEL_META[alertTargetLevel]?.name || ""}): ${
        LEVEL_META[alertTargetLevel]?.guidance || ""
      }`
    : alertTargetVolcano.id === selectedEval.volcano.id
      ? recKind === "GUIDANCE"
        ? ""
        : officialRecommendationText
      : liveVolcanoReports[alertTargetVolcano.id]?.official_recommendation || "";

  const handleCreateAlertSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const title = newAlertTitle.trim();
    if (!title) {
      onNotify("Judul peringatan harus diisi.");
      return;
    }
    const rec = newAlertRec.trim() || alertTargetOfficialRec;
    if (!rec) {
      onNotify("Rekomendasi resmi PVMBG untuk gunung ini belum termuat. Tempel teks rekomendasi resmi secara utuh.");
      return;
    }
    const radius = Math.min(100, Math.max(1, Number(newAlertRadius) || alertDefaultRadius));
    const tMeta = LEVEL_META[alertTargetLevel] || LEVEL_META[1];
    setCreatingAlert(true);
    const ok = await onCreateAlert({
      volcano_id: alertTargetVolcano.id,
      volcano_code: MAGMA_CODE_BY_ID[alertTargetVolcano.id],
      volcano_name: alertTargetVolcano.name,
      level: alertTargetLevel,
      title,
      summary: `${alertTargetVolcano.name} (Level ${tMeta.roman} — ${tMeta.name}): ${title}`,
      official_recommendation: rec,
      target_area: newAlertArea.trim() || `Radius ${radius} km dari puncak ${alertTargetVolcano.name}`,
      target_recipients: Math.max(0, Number(newAlertRecipients) || 0),
      target_lat: alertTargetVolcano.lat,
      target_lon: alertTargetVolcano.lon,
      target_radius_km: radius,
      mode: data.active_mode,
      sound_sirens: alertSoundSirens,
    });
    setCreatingAlert(false);
    if (ok) {
      setNewAlertTitle("");
      setNewAlertRec("");
    }
  };

  const incidentCodeOptions = VOLCANO_CATALOG.filter(
    (v) => isNationalOfficer || MAGMA_CODE_BY_ID[v.id] === officerScope
  );
  const effectiveIncCode =
    incVolcanoCode && incidentCodeOptions.some((v) => MAGMA_CODE_BY_ID[v.id] === incVolcanoCode)
      ? incVolcanoCode
      : MAGMA_CODE_BY_ID[incidentCodeOptions[0]?.id || "merapi"] || "MER";

  const handleCreateIncidentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!incArea.trim()) {
      onNotify("Isi nama dusun/desa lokasi laporan.");
      return;
    }
    if (!incSource.trim()) {
      onNotify("Sumber laporan wajib diisi (mis. Pusdalops BPBD, Kepala Dusun, Relawan Posko).");
      return;
    }
    const n = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
    setSavingIncident(true);
    const ok = await onCreateIncidentReport({
      volcano_code: effectiveIncCode,
      area_label: incArea.trim(),
      deaths: n(incDeaths),
      missing: n(incMissing),
      injured: n(incInjured),
      evacuated: n(incEvacuated),
      safe_count: n(incSafe),
      shelter_name: incShelter.trim(),
      notes: incNotes.trim(),
      source_note: incSource.trim(),
    });
    setSavingIncident(false);
    if (ok) {
      setIncDeaths("0");
      setIncMissing("0");
      setIncInjured("0");
      setIncEvacuated("0");
      setIncSafe("0");
      setIncNotes("");
    }
  };

  const handleCreateTaskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) {
      onNotify("Nama tugas mitigasi wajib diisi.");
      return;
    }
    setCreatingTask(true);
    const ok = await onCreateTask({
      volcano_id: selectedEval?.volcano.id || data.current_state.volcano_id,
      title: newTaskTitle.trim(),
      assignee: newTaskAssignee.trim() || "Tim Posko",
      target_area: newTaskArea.trim() || "Wilayah Sekitar",
      priority: newTaskPriority,
      notes: newTaskNotes.trim(),
    });
    setCreatingTask(false);
    if (ok) {
      setNewTaskTitle("");
      setNewTaskNotes("");
    }
  };

  const handleUseBrowserGps = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsDenied(true);
      onNotify("Browser tidak mendukung GPS otomatis; silakan pilih atau masukkan koordinat.");
      return;
    }
    setLocatingGps(true);
    setGpsDenied(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        setGpsDenied(false);
        setShowFallbackVolcano(false);
        setManualLat(String(lat));
        setManualLon(String(lon));
        onUserCoordsChange({ lat, lon, label: `GPS Anda (${lat}, ${lon})` });
        setLocatingGps(false);
        onNotify(`Koordinat GPS diperbarui: ${lat}, ${lon}`);
      },
      (err) => {
        // Hanya tandai ditolak bila kode 1 (PERMISSION_DENIED). Kode 2/3 (mis. PC tanpa sensor GPS): minta pilih manual.
        // Tidak menebak dari IP: setelah deploy, IP yang terlihat server adalah lokasi server, bukan warga.
        if (err.code === 1) {
          setLocatingGps(false);
          setGpsDenied(true);
          onNotify("Izin lokasi ditolak; silakan izinkan lokasi atau pilih wilayah manual.");
          return;
        }
        setLocatingGps(false);
        setGpsDenied(false);
        onNotify("Sensor lokasi perangkat tidak tersedia saat ini; silakan pilih wilayah contoh atau masukkan koordinat.");
      },
      { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 }
    );
  };

  const handleApplyManualCoords = () => {
    const lat = Number(manualLat);
    const lon = Number(manualLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      onNotify("Koordinat tidak valid (Latitude -90..90, Longitude -180..180).");
      return;
    }
    setGpsDenied(false);
    setShowFallbackVolcano(false);
    onUserCoordsChange({ lat, lon, label: `Koordinat (${lat.toFixed(3)}, ${lon.toFixed(3)})` });
    onNotify(`Lokasi diperbarui: ±${geoInfo.merapiDistanceKm.toFixed(1)} km dari Merapi.`);
  };

  const handleTriggerIot = () => {
    if (isSim) {
      void onSendIotTest("SIMULATION", confirmedLevel, false);
    } else {
      setConfirmLiveOpen(true);
    }
  };

  const handleSubmitAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    const idTrim = newDeviceId.trim();
    const locTrim = newDeviceLocation.trim();
    if (idTrim.length < 3 || locTrim.length < 3) {
      onNotify("Isi ID perangkat dan lokasi dusun (minimal 3 karakter).");
      return;
    }
    setAddingDevice(true);
    const ok = await onAddDevice(idTrim, locTrim);
    setAddingDevice(false);
    if (ok) {
      setNewDeviceId("");
      setNewDeviceLocation("");
    }
  };

  const handleSubmitAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPostName.trim();
    const cleanRoute = newPostRoute.trim();
    const dist = Number(newPostDist);
    const cap = Number(newPostCapacity);
    if (cleanName.length < 3 || cleanRoute.length < 3 || !Number.isFinite(dist) || dist <= 0 || !Number.isFinite(cap) || cap < 10) {
      onNotify("Isi nama pos, rute evakuasi, jarak (>0 km), dan kapasitas (>=10).");
      return;
    }
    setAddingPost(true);
    const ok = await onAddEvacuationPost({
      name: cleanName,
      distance_km: dist,
      capacity: Math.round(cap),
      route: cleanRoute,
    });
    setAddingPost(false);
    if (ok) {
      setNewPostName("");
      setNewPostRoute("");
    }
  };

  const handleSubmitAddShelter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newShelterName.trim();
    const cleanSector = newShelterSector.trim();
    const cleanNotes = newShelterNotes.trim();
    const dist = Number(newShelterDist);
    if (cleanName.length < 3 || cleanSector.length < 2 || cleanNotes.length < 3 || !Number.isFinite(dist) || dist < 0) {
      onNotify("Lengkapi nama zona, sektor aman, jarak minimum, dan catatan saran berlindung.");
      return;
    }
    setAddingShelter(true);
    const ok = await onAddShelterZone({
      name: cleanName,
      sector: cleanSector,
      min_distance_km: dist,
      notes: cleanNotes,
    });
    setAddingShelter(false);
    if (ok) {
      setNewShelterName("");
      setNewShelterSector("");
      setNewShelterNotes("");
    }
  };

  const localizedPlan = buildLocationAwareEvacuationPlan(
    userCoords,
    selectedEval,
    data.parameter_set.evacuation_posts,
    data.parameter_set.shelter_zones || []
  );

  // Tema Beranda selalu mengikuti tingkat aktivitas gunung yang sedang dilihat/fokus (mis. Sumbing Level I -> Hijau, Merapi Level III -> Jingga/Tembaga)
  const atmosphereLevel = confirmedLevel;

  // Kamera gunung di sekitar pengguna tampil lebih dulu
  const nearbyVolcanoKeys = new Set(displayedVolcanoes.map((d) => normalizeVolcanoKey(d.volcano.name)));
  const sortedVisuals = [...visuals].sort(
    (a, b) =>
      Number(nearbyVolcanoKeys.has(normalizeVolcanoKey(b.volcano_name))) -
      Number(nearbyVolcanoKeys.has(normalizeVolcanoKey(a.volcano_name)))
  );

  // Pantauan gunung api se-Indonesia dalam bahasa sederhana (dipakai di tampilan warga & dasbor petugas)
  const nationalPanel = (
                <section className="panel panel--full" aria-label="Pantauan gunung api Indonesia hari ini">
                  <div className="panel-title-row">
                    <div>
                      <h3 className="panel-heading" style={{ marginBottom: "2px" }}>
                        Pantauan Gunung Api Indonesia Hari Ini
                      </h3>
                      <p className="panel-subtitle">
                        Status resmi seluruh gunung api, foto kamera pos pengamatan, dan kabar letusan terbaru dari PVMBG.
                      </p>
                    </div>
                    <span className="magma-attrib-note">Sumber: MAGMA Indonesia, PVMBG</span>
                  </div>

                  {geohazardOverview?.level_counts && geohazardOverview.level_counts.length > 0 && (
                    <div className="overview-stat-pills" aria-label="Sebaran status gunung api nasional">
                      {geohazardOverview.level_counts.map((lc) => (
                        <span key={lc.level} className={`overview-stat-chip overview-stat-chip--l${lc.level}`}>
                          {lc.status}: <strong>{lc.count}</strong>
                        </span>
                      ))}
                      {geohazardOverview.statistics && (
                        <span className="overview-stat-chip">
                          Hari ini: {geohazardOverview.statistics.var ?? 0} laporan aktivitas • {geohazardOverview.statistics.ven ?? 0} kabar letusan • {geohazardOverview.statistics.vona ?? 0} peringatan penerbangan
                        </span>
                      )}
                    </div>
                  )}

                  {visuals.length > 0 && (
                    <div className="cctv-gallery-wrap">
                      <h4 className="panel-subheading">Kamera pos pengamatan ({visuals.length} kamera aktif — gunung terdekat ditampilkan lebih dulu)</h4>
                      <div className="cctv-gallery-grid">
                        {sortedVisuals.slice(0, 6).map((cam) => (
                          <button
                            key={cam.id}
                            type="button"
                            className="cctv-card-btn"
                            onClick={() =>
                              setActiveLightboxExtra({
                                title: `${cam.volcano_name} — ${cam.station} (${cam.sensor})`,
                                imageUrl: cam.image_url,
                                caption: `Diambil pada ${cam.captured_at} • ${cam.source_attribution}`,
                              })
                            }
                          >
                            <img src={cam.image_url} alt={`CCTV ${cam.volcano_name} ${cam.station}`} className="cctv-thumb-img" loading="lazy" />
                            <div className="cctv-card-meta">
                              <strong>{cam.volcano_name}</strong>
                              <span>{cam.station} • {cam.sensor}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="geohazard-feed-tabs" role="group" aria-label="Pilih jenis kabar terbaru">
                    <button
                      type="button"
                      className={`btn ${geohazardFeedTab === "notices" ? "btn--active" : ""}`}
                      aria-pressed={geohazardFeedTab === "notices"}
                      onClick={() => setGeohazardFeedTab("notices")}
                    >
                      Kabar letusan ({notices.length})
                    </button>
                    <button
                      type="button"
                      className={`btn ${geohazardFeedTab === "gm" ? "btn--active" : ""}`}
                      aria-pressed={geohazardFeedTab === "gm"}
                      onClick={() => setGeohazardFeedTab("gm")}
                    >
                      Tanah longsor ({groundMovements.length})
                    </button>
                    <button
                      type="button"
                      className={`btn ${geohazardFeedTab === "press" ? "btn--active" : ""}`}
                      aria-pressed={geohazardFeedTab === "press"}
                      onClick={() => setGeohazardFeedTab("press")}
                    >
                      Siaran pers ({geohazardOverview?.press_releases?.length || 0})
                    </button>
                  </div>

                  <div className="eq-items-scroll" style={{ marginTop: "10px" }} tabIndex={0} role="region" aria-label="Daftar kabar terbaru">
                    {geohazardFeedTab === "notices" &&
                      (notices.length === 0 ? (
                        <p className="panel-subtitle">Belum ada kabar letusan terbaru.</p>
                      ) : (
                        notices.slice(0, 6).map((nt) => (
                          <div key={nt.id} className="eq-item-row">
                            <span className={`eq-mag-badge ${nt.kind === "VONA" ? "eq-mag--mid" : "eq-mag--shallow"}`}>
                              {nt.kind}
                            </span>
                            <div className="eq-item-meta">
                              <strong>{nt.volcano_name} — {nt.status_or_code}</strong>
                              <span>{nt.issued_at} • {nt.summary}</span>
                              {nt.official_recommendation && (
                                <span style={{ color: "#132B57", fontWeight: 600 }}>
                                  Rekomendasi PVMBG: {nt.official_recommendation.slice(0, 220)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      ))}

                    {geohazardFeedTab === "gm" &&
                      (groundMovements.length === 0 ? (
                        <p className="panel-subtitle">Belum ada laporan gerakan tanah.</p>
                      ) : (
                        groundMovements.slice(0, 6).map((gm) => (
                          <div key={gm.id} className="eq-item-row">
                            <span className="eq-mag-badge" style={{ background: "#9333EA" }}>Longsor</span>
                            <div className="eq-item-meta">
                              <strong>{gm.title}</strong>
                              <span>{gm.city}, {gm.province} • {gm.occurred_at} ({gm.reporter})</span>
                              {gm.vulnerability && <span>{gm.vulnerability}</span>}
                            </div>
                          </div>
                        ))
                      ))}

                    {geohazardFeedTab === "press" &&
                      (geohazardOverview?.press_releases?.length ? (
                        geohazardOverview.press_releases.map((pr) => (
                          <div key={pr.id} className="eq-item-row">
                            <span className="eq-mag-badge eq-mag--deep">Pers</span>
                            <div className="eq-item-meta">
                              <strong>{pr.title}</strong>
                              <span>{pr.letter_number ? `${pr.letter_number} • ` : ""}{pr.date} • {pr.author}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="panel-subtitle">Belum ada siaran pers khusus terbaru.</p>
                      ))}
                  </div>
                </section>
  );

  const citizenPins = (adminOverview?.recent_acks || [])
    .filter((r) => typeof r.lat === "number" && typeof r.lon === "number")
    .map((r) => ({
      lat: r.lat as number,
      lon: r.lon as number,
      label: `${r.recipient_name} — ${r.area_label} (${ACK_STATUS_LABEL[r.condition_status] || r.condition_status})`,
      status: r.condition_status,
    }));

  // Peringatan darurat layar penuh: alert untuk lokasi warga, belum dikonfirmasi/ditutup, terbit < 24 jam
  const ewsAlert = pendingAlerts.find((a) => !ewsDismissed.includes(a.id));
  const ewsMeta = ewsAlert ? LEVEL_META[ewsAlert.level] || LEVEL_META[1] : null;
  const ewsHeadline = !ewsAlert
    ? ""
    : ewsAlert.level >= 4
      ? "Segera tinggalkan zona bahaya dan menuju titik kumpul bersama petugas."
      : ewsAlert.level === 3
        ? "Bersiap mengungsi. Prioritaskan lansia, anak, dan penyandang disabilitas."
        : ewsAlert.level === 2
          ? "Tingkatkan kewaspadaan dan jauhi area yang disebut dalam rekomendasi."
          : "Pantau informasi resmi dan ikuti arahan petugas setempat.";
  // "Ingatkan nanti" menunda semua peringatan yang sedang antre agar layar tidak muncul beruntun
  const dismissEws = (id: string) => {
    const pendingIds = targetedAlerts.filter((a) => !isAcked(a)).map((a) => a.id);
    setEwsDismissed((prev) => {
      const ids = Array.from(new Set([id, ...pendingIds]));
      const next = [...prev.filter((x) => !ids.includes(x)), ...ids].slice(-50);
      try {
        localStorage.setItem("magnovac_ews_dismissed", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  // Pos evakuasi terdekat untuk layar darurat. Hanya pos berkoordinat nyata (input posko atau katalog pos
  // regional); pos hasil proyeksi otomatis (isCustom tidak diisi) tidak ditampilkan agar tidak menyesatkan.
  const ewsNearestPost: EwsNearestPost | null = (() => {
    if (!ewsAlert || selectedEval?.volcano.id !== ewsAlert.volcano_id) return null;
    const real = localizedPlan.posts.filter((p) => typeof p.isCustom === "boolean");
    if (!real.length) return null;
    const p = [...real].sort((a, b) => a.distanceKm - b.distanceKm)[0];
    return {
      name: p.name,
      distanceKm: p.distanceKm,
      direction: compassDirectionFromDeg(bearingDegFromVolcano(userCoords.lat, userCoords.lon, p.lat, p.lon)).toLowerCase(),
      route: p.route,
    };
  })();
  const ewsSpokenText = !ewsAlert
    ? ""
    : [
        ewsAlert.mode === "SIMULATION" ? "Latihan. Ini bukan kejadian nyata." : "",
        `${ewsActionText(ewsAlert.level).toLowerCase()}.`,
        `Peringatan ${ewsAlert.volcano_name}. ${ewsHeadline}`,
        ewsNearestPost
          ? `Pos evakuasi terdekat: ${ewsNearestPost.name}, sekitar ${ewsNearestPost.distanceKm} kilometer ke arah ${ewsNearestPost.direction}.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
  const ewsSpokenRef = useRef("");
  ewsSpokenRef.current = ewsSpokenText;
  // Layar darurat tidak tampil di Dasbor Admin, jadi suaranya juga tidak diulang di sana
  const ewsOnAdminRef = useRef(false);
  ewsOnAdminRef.current = activePage === "admin";
  useEffect(() => {
    if (!ewsAlert || !speech.supported) return;
    const soundOff = () => {
      try {
        return localStorage.getItem("magnovac_ews_sound") === "off";
      } catch {
        return false;
      }
    };
    // Seperti siaran peringatan di Jepang, perintah diulang sampai warga menjawab atau menutup layar.
    // Pertama dibacakan setelah nada peringatan (±2 dtk) agar suara tidak bertumpuk; mengikuti tombol Bunyi.
    // Jangan memotong ucapan yang masih berjalan: pengulangan menunggu sampai suara selesai.
    const say = () => {
      if (!soundOff() && !ewsOnAdminRef.current && !speech.isBusy()) speech.speak(ewsSpokenRef.current);
    };
    const first = window.setTimeout(say, 2000);
    const repeat = window.setInterval(say, 20000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
      speech.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ewsAlert?.id]);

  const requestNotificationPermission = async () => {
    if (typeof Notification === "undefined") {
      onNotify("Browser ini belum mendukung notifikasi. Peringatan tetap muncul di layar saat aplikasi dibuka.");
      return;
    }
    const res = await Notification.requestPermission().catch(() => "denied" as NotificationPermission);
    setNotifPermission(res);
    onNotify(
      res === "granted"
        ? "Notifikasi peringatan darurat aktif."
        : "Izin notifikasi ditolak. Aktifkan lewat pengaturan situs di browser."
    );
  };

  // Menu samping dasbor petugas (gaya WordPress)
  const needHelpCount = adminOverview?.ack_summary.butuh_bantuan ?? 0;
  const unverifiedCount = incidentReports.filter((r) => r.verification !== "TERVERIFIKASI").length;
  const adminNavItems: Array<{ id: AdminSectionId; label: string; desc: string; badge?: number; tone?: "danger" | "warn" }> = [
    { id: "ringkasan", label: "Ringkasan", desc: "Gambaran cepat wilayah Anda dan hal yang perlu segera ditindaklanjuti." },
    { id: "alert", label: "Smart Alert", desc: "Kirim peringatan ke warga dalam radius tertentu dari puncak dan pantau konfirmasinya." },
    { id: "warga", label: "Kondisi Warga", desc: "Siapa yang sudah aman, sedang menuju pos, atau butuh bantuan — lengkap dengan lokasinya.", badge: needHelpCount, tone: "danger" },
    { id: "korban", label: "Korban & Pengungsi", desc: "Catat dan verifikasi laporan korban, pengungsi, dan warga selamat dari lapangan.", badge: unverifiedCount, tone: "warn" },
    { id: "tugas", label: "Tugas Mitigasi", desc: "Bagi tugas ke tim lapangan dan pantau progresnya.", badge: taskSummary.belum, tone: "warn" },
    { id: "pemantauan", label: "Pemantauan Gunung", desc: "Status resmi gunung api se-Indonesia, kamera pos, dan kabar letusan terbaru." },
    { id: "evakuasi", label: "Pos & Zona Aman", desc: "Kelola pos evakuasi, titik kumpul, dan saran zona berlindung." },
    { id: "perangkat", label: "Sirene IoT", desc: "Pantau dan uji node sirene dusun (MQTT)." },
    ...(isNationalOfficer
      ? [{ id: "petugas" as AdminSectionId, label: "Akun Petugas", desc: "Tambah, nonaktifkan, atau ganti sandi akun petugas posko per wilayah." }]
      : []),
    // Mode Live/Simulasi berlaku untuk seluruh aplikasi, jadi hanya Admin Pusat (server juga menolak posko).
    ...(isNationalOfficer
      ? [{ id: "data" as AdminSectionId, label: "Sumber Data", desc: "Pilih data Live MAGMA atau skenario simulasi untuk latihan." }]
      : []),
  ];
  const currentAdminNav = adminNavItems.find((n) => n.id === adminSection) || adminNavItems[0];
  // HP: navigasi bawah 4 tombol tetap (1 ketukan untuk aksi darurat); menu lain lewat "Lainnya".
  const ADMIN_PRIMARY_IDS: AdminSectionId[] = ["ringkasan", "alert", "warga"];
  const adminPrimaryNav = adminNavItems.filter((n) => ADMIN_PRIMARY_IDS.includes(n.id));
  const adminMoreNav = adminNavItems.filter((n) => !ADMIN_PRIMARY_IDS.includes(n.id));
  const adminMoreBadge = adminMoreNav.reduce((sum, n) => sum + (n.badge || 0), 0);
  const adminMoreActive = adminMoreNav.some((n) => n.id === adminSection);
  const [adminMoreOpen, setAdminMoreOpen] = useState(false);
  useEffect(() => {
    if (!adminMoreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAdminMoreOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adminMoreOpen]);
  useEffect(() => {
    if (activePage !== "admin") return;
    const el = document.querySelector(".wp-nav-item.is-active");
    if (el && "scrollIntoView" in el) {
      (el as HTMLElement).scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }
  }, [adminSection, activePage]);
  // Bilah status HP (theme-color) mengikuti warna atas halaman aktif agar menyatu dengan header
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const meta = document.querySelector('meta[name="theme-color"]');
      const screen = document.querySelector(".app-screen.is-active, .app-screen.page-transition-stage");
      if (!meta || !screen) return;
      const st = getComputedStyle(screen);
      const first = st.backgroundImage.match(/rgba?\([^)]*\)/)?.[0];
      const color = first || (st.backgroundColor !== "rgba(0, 0, 0, 0)" ? st.backgroundColor : "#132b57");
      meta.setAttribute("content", color);
    });
    return () => cancelAnimationFrame(id);
  }, [activePage, confirmedLevel, atmosphereLevel]);

  const goAdmin = (id: AdminSectionId) => {
    setAdminMoreOpen(false);
    if (id === adminSection) return;
    const order = adminNavItems.map((n) => n.id);
    slideTo(() => {
      setAdminSection(id);
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }, dirByIndex(order, adminSection, id));
  };

  const generatePassword = () => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    let out = "";
    const rnd = new Uint32Array(12);
    crypto.getRandomValues(rnd);
    rnd.forEach((v, i) => {
      out += chars[v % chars.length];
      if (i === 3 || i === 7) out += "-";
    });
    setOffPass(out);
  };

  const handleCreateOfficerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const uname = offUser.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(uname)) {
      onNotify("Username 3–40 karakter: huruf kecil, angka, titik, strip, atau garis bawah.");
      return;
    }
    if (offPass.length < 8) {
      onNotify("Kata sandi minimal 8 karakter. Tekan 'Buat sandi acak' bila perlu.");
      return;
    }
    setSavingOfficer(true);
    const ok = await onCreateOfficer({ username: uname, display_name: offName.trim(), password: offPass, scope: offScope });
    setSavingOfficer(false);
    if (ok) {
      setOffUser("");
      setOffName("");
      setOffPass("");
    }
  };

  const handleSwitchRole = (nextRole: RoleView) => {
    setRoleView(nextRole);
    if (nextRole === "admin") {
      onNavigatePage("admin");
    } else if (activePage === "admin") {
      onNavigatePage("explorer");
    }
  };

  const userPageLinks: Array<{ id: AppPage; label: string }> = [
    { id: "explorer", label: "Beranda" },
    { id: "detail", label: "Detail & KRB" },
    ...(evacuationSimOn ? [{ id: "evakuasi" as const, label: "Simulasi evakuasi" }] : []),
    { id: "edukasi", label: "Edukasi & mitigasi" },
    ...(gamificationOn ? [{ id: "gamifikasi" as const, label: "Gamifikasi" }] : []),
  ];

  const allNavLinks: Array<{ id: AppPage; label: string }> =
    roleView === "admin"
      ? [{ id: "admin", label: "Dasbor Admin" }, ...userPageLinks]
      : userPageLinks;

  return (
    <>
      {/* ====================================================================
          HALAMAN 1 <-> 2: BERANDA <-> DETAIL (Dual-Pane Push Transition)
         ==================================================================== */}
      {(activePage === "explorer" || activePage === "detail") && (
        <div className="screen-transition-stack">
        <section
          className={`app-screen screen-explorer screen-pane screen-pane--explorer ${
            activePage === "explorer" ? "is-active" : ""
          }`}
          data-volcano-level={atmosphereLevel}
          data-paused={spinPaused ? "true" : "false"}
          aria-label="Beranda Magnovac"
          aria-hidden={activePage !== "explorer"}
        >
          <div className="explorer-atmosphere" aria-hidden="true" />
          <div className="explorer-aurora-orb" aria-hidden="true" />
          <div
            className="explorer-wind-streams"
            style={{ transform: `rotate(${viewWindDeg}deg)` }}
            aria-hidden="true"
          >
            <span className="wind-streak wind-streak--1" />
            <span className="wind-streak wind-streak--2" />
            <span className="wind-streak wind-streak--3" />
            <span className="wind-streak wind-streak--4" />
          </div>
          <div className="explorer-particles" aria-hidden="true">
            {Array.from({ length: 20 }).map((_, idx) => (
              <span key={idx} className={`exp-particle exp-particle--${idx + 1}`} />
            ))}
          </div>
          <svg
            className="explorer-horizon-ridges"
            viewBox="0 0 1440 220"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M0,220 L0,148 L190,94 L390,142 L610,72 L830,136 L1060,84 L1260,128 L1440,86 L1440,220 Z"
              fill="currentColor"
              opacity="0.14"
            />
            <path
              d="M0,220 L0,168 L260,124 L470,170 L720,110 L960,166 L1200,122 L1440,152 L1440,220 Z"
              fill="currentColor"
              opacity="0.22"
            />
          </svg>

          <div className="explorer-inner">
            <header className="explorer-topbar">
              <button
                type="button"
                className="icon-btn menu-btn-pill"
                aria-label="Buka menu navigasi, dasbor admin, dan koordinat"
                aria-expanded={openDrawer === "menu"}
                onClick={() => setOpenDrawer("menu")}
              >
                <svg width="24" height="20" viewBox="0 0 28 22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <line x1="2" y1="4" x2="24" y2="4" />
                  <line x1="2" y1="11" x2="18" y2="11" />
                  <line x1="2" y1="18" x2="12" y2="18" />
                </svg>
                <span className="menu-btn-label">Menu</span>
              </button>

              <div className="explorer-topbar-right">
                <button
                  type="button"
                  className="role-quick-chip"
                  onClick={() => handleSwitchRole("admin")}
                  title="Buka Dasbor Admin Posko"
                >
                  Dasbor Admin
                </button>

                <button
                  type="button"
                  className={`mode-status-pill ${isSim ? "mode-status-pill--sim" : "mode-status-pill--live"}`}
                  onClick={() => setOpenDrawer("menu")}
                  title="Sumber data aktif"
                >
                  <span className="mode-pill-dot" aria-hidden="true" />
                  <span>{isSim ? "Simulasi" : "Live PVMBG"}</span>
                </button>

                <button
                  type="button"
                  className="hero-icon-circle"
                  onClick={onToggleSpin}
                  aria-pressed={spinPaused}
                  aria-label={spinPaused ? "Putar kembali animasi gunung" : "Jeda animasi gunung"}
                  title={spinPaused ? "Putar animasi" : "Jeda animasi"}
                >
                  {spinPaused ? (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <polygon points="6 4 20 12 6 20 6 4" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <rect x="6" y="4" width="4" height="16" rx="1" />
                      <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                  )}
                </button>
              </div>
            </header>

            <div className="explorer-context-head">
              <div className="magnovac-brand-tag" aria-label="Identitas Magnovac">
                <strong>Magnovac</strong> • Kenali Risikonya, Siapkan Responsnya
              </div>
              <h1 className="explorer-title">
                <span className="title-desktop-text">
                  {displayedVolcanoes.length > 1 ? "Siaga Gunung Berapi" : viewVolcanoName}
                </span>
                <span className="title-mobile-text">
                  {displayedVolcanoes.length > 1 ? "Siaga Gunung Berapi" : viewVolcanoName}
                </span>
              </h1>

              <div className="explorer-context-actions">
                <button
                  type="button"
                  className="context-location-line"
                  onClick={() => setOpenDrawer("menu")}
                >
                  <span aria-hidden="true">📍</span>
                  <span>
                    {userCoords.label.split("(")[0].trim()} · {geoInfo.impactVolcanoes.length} gunung dalam radius dampak
                  </span>
                  <span className="context-edit-tag">Ubah</span>
                </button>
                <button
                  type="button"
                  className="context-gps-quick-btn"
                  onClick={handleUseBrowserGps}
                  disabled={locatingGps}
                  title="Deteksi otomatis lokasi GPS saat ini"
                >
                  {locatingGps ? "Mencari GPS..." : "Gunakan GPS"}
                </button>
              </div>

              {gpsDenied && (
                <p className="gps-denied-pill" role="status">
                  Izin GPS ditolak — menggunakan koordinat manual/preset aktif.{" "}
                  <button type="button" onClick={() => setOpenDrawer("menu")}>
                    Atur koordinat
                  </button>
                </p>
              )}
            </div>

            {displayedVolcanoes.length === 0 ? (
              <div className="empty-volcano-stage">
                <article className="empty-volcano-card">
                  <span className="slide-status-pill slide-status-pill--safe">
                    <LevelShapeIcon level={1} size={14} />
                    <span>Luar Radius Dampak (&gt; 38 km)</span>
                  </span>
                  <h2 className="slide-planet-name">Wilayah Anda Relatif Aman</h2>
                  <p className="slide-planet-desc">
                    Tidak ada gunung api aktif dalam radius dampak 38 km dari{" "}
                    <strong>{userCoords.label.split("(")[0].trim()}</strong>. Gunung api terdekat adalah{" "}
                    <strong>{geoInfo.closestFallback.volcano.name}</strong> (±
                    {geoInfo.closestFallback.distanceKm.toFixed(1)} km).
                  </p>
                  <div className="empty-actions-row">
                    <button
                      type="button"
                      className="btn-primary-gold"
                      onClick={() => {
                        setShowFallbackVolcano(true);
                        setSelectedVolcanoId(geoInfo.closestFallback.volcano.id);
                      }}
                    >
                      Pantau {geoInfo.closestFallback.volcano.name}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-glass"
                      onClick={() => setOpenDrawer("menu")}
                    >
                      Ubah Lokasi
                    </button>
                  </div>
                </article>
              </div>
            ) : displayedVolcanoes.length === 1 ? (
              <div className="single-volcano-hero-stage">
                <VolcanoUnifiedCard
                  item={selectedEval}
                  level={confirmedLevel}
                  meta={activeMeta}
                  isMerapi={isMerapiFocus}
                  isSim={isSim}
                  isActive
                  windKmh={clim?.wind_speed_kmh ?? null}
                  windLabel={viewWindLabel}
                  windDeg={viewWindDeg}
                  quakeCount6h={viewSeis?.quake_count_6h ?? null}
                  levelOfficial={isLevelOfficial(selectedEval.volcano)}
                  dangerZones={viewDangerZones}
                  spinPaused={spinPaused}
                  onFocus={() => setSelectedVolcanoId(selectedEval.volcano.id)}
                  onOpenDetail={() => {
                    onDetailTabChange("ringkasan");
                    onNavigatePage("detail");
                  }}
                />
              </div>
            ) : (
              <div className="multi-volcano-stage">
                {(() => {
                  const activeIdx = Math.max(
                    0,
                    displayedVolcanoes.findIndex((v) => v.volcano.id === selectedEval.volcano.id)
                  );
                  const stepCarousel = (delta: number) => {
                    const nextIdx = (activeIdx + delta + displayedVolcanoes.length) % displayedVolcanoes.length;
                    setSelectedVolcanoId(displayedVolcanoes[nextIdx].volcano.id);
                  };
                  return (
                    <div className="multi-carousel-wrap">
                      <button
                        type="button"
                        className="carousel-nav-btn carousel-nav-btn--prev"
                        aria-label="Gunung terdampak sebelumnya"
                        onClick={() => stepCarousel(-1)}
                      >
                        ‹
                      </button>

                      <div
                        className="multi-volcano-carousel"
                        data-total={displayedVolcanoes.length}
                        role="list"
                        aria-label="Daftar gunung api dalam radius dampak"
                      >
                        {displayedVolcanoes.map((item, idx) => {
                          const isItemMerapi = item.volcano.id === "merapi";
                          const itemLvl = getLiveLevel(item.volcano);
                          const itemMeta = LEVEL_META[itemLvl] || LEVEL_META[1];
                          const itemLive =
                            !isItemMerapi && data.active_mode === "LIVE" ? liveVolcanoReports[item.volcano.id] : undefined;
                          const itemWindDeg = isItemMerapi
                            ? data.parameter_set.wind_direction_deg
                            : itemLive?.wind_direction_deg ?? null;
                          const itemWindLbl = isItemMerapi
                            ? data.parameter_set.wind_direction_label
                            : itemLive?.wind_direction_label || "Belum tersedia";
                          const itemWindKmh = isItemMerapi
                            ? data.current_state.seismograph.climatology?.wind_speed_kmh ?? null
                            : itemLive?.seismograph?.climatology?.wind_speed_kmh ?? null;
                          const isActive = idx === activeIdx;
                          const rel = (idx - activeIdx + displayedVolcanoes.length) % displayedVolcanoes.length;
                          const posAttr =
                            isActive
                              ? "center"
                              : rel === displayedVolcanoes.length - 1
                                ? "left"
                                : rel === 1
                                  ? "right"
                                  : "hidden";

                          return (
                            <div
                              key={item.volcano.id}
                              role="listitem"
                              className={`volcano-slide ${isActive ? "is-active" : ""}`}
                              data-pos={posAttr}
                            >
                              <VolcanoUnifiedCard
                                item={item}
                                level={itemLvl}
                                meta={itemMeta}
                                isMerapi={isItemMerapi}
                                isSim={isSim}
                                isActive={isActive}
                                windKmh={itemWindKmh}
                                windLabel={itemWindLbl}
                                windDeg={itemWindDeg}
                                quakeCount6h={
                                  isItemMerapi
                                    ? merapiSeis?.quake_count_6h ?? null
                                    : officialSeis(itemLive?.seismograph, isSim)?.quake_count_6h ?? null
                                }
                                levelOfficial={isLevelOfficial(item.volcano)}
                                dangerZones={isItemMerapi ? data.danger_zones : itemLive?.danger_zones}
                                spinPaused={spinPaused}
                                onFocus={() => setSelectedVolcanoId(item.volcano.id)}
                                onOpenDetail={() => {
                                  setSelectedVolcanoId(item.volcano.id);
                                  onDetailTabChange("ringkasan");
                                  onNavigatePage("detail");
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        className="carousel-nav-btn carousel-nav-btn--next"
                        aria-label="Gunung terdampak berikutnya"
                        onClick={() => stepCarousel(1)}
                      >
                        ›
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            <footer className="explorer-footer">
              <nav className="explorer-page-pills explorer-feature-dock" aria-label="Fitur dan halaman aplikasi">
                {userPageLinks
                  .filter((p) => p.id !== "explorer")
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="explorer-nav-pill"
                      onClick={() => onNavigatePage(p.id)}
                      title={
                        p.id === "edukasi"
                          ? "Panduan mitigasi, dampak abu, dan fokus pertanian & peternakan"
                          : undefined
                      }
                    >
                      {p.label}
                    </button>
                  ))}
                {activeAlert && pendingAlerts.length > 0 && (
                  <button
                    type="button"
                    className="explorer-nav-pill explorer-nav-pill--alert"
                    onClick={() => setAlertModalOpen(true)}
                  >
                    🔔 Peringatan untuk Wilayah Anda
                  </button>
                )}
              </nav>
            </footer>
          </div>
        </section>

      {/* ====================================================================
          HALAMAN 2: DETAIL WARGA (Putih Editorial + 3 Sub-Tab Bersih)
         ==================================================================== */}
        <section
          className={`app-screen screen-detail screen-pane screen-pane--detail ${
            activePage === "detail" ? "is-active" : ""
          }`}
          data-volcano-level={confirmedLevel}
          data-paused={spinPaused ? "true" : "false"}
          aria-label={`Detail ${activeMeta.name}`}
          aria-hidden={activePage !== "detail"}
        >
          <div className="detail-ambient-wash" aria-hidden="true" />

          {/* Kepala halaman sama dengan halaman Evakuasi/Edukasi/Gamifikasi agar warga tidak bingung berpindah halaman */}
          <header className="detail-topbar">
            <div className="detail-topbar-left">
              <button type="button" className="detail-back-btn" onClick={() => onNavigatePage("explorer")}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Beranda</span>
              </button>
              <button
                type="button"
                className="detail-menu-chip"
                onClick={() => setOpenDrawer("menu")}
                aria-label="Buka menu dan koordinat"
              >
                Menu
              </button>
            </div>

            <nav className="detail-subtabs" aria-label="Navigasi antar halaman">
              {userPageLinks.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`detail-subtab ${p.id === "detail" ? "is-active" : ""}`}
                  aria-current={p.id === "detail" ? "page" : undefined}
                  onClick={() => onNavigatePage(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </nav>

            <div className="detail-topbar-right">
              <span className="role-quick-chip" style={{ cursor: "default", color: "#132B57", background: "#EEF3FB", borderColor: "#CBD5E1" }}>
                📍 {userCoords.label.split("(")[0].trim()}
              </span>
            </div>
          </header>

          <div className="detail-head-wrap">
            <div className={`level-ribbon level-ribbon--${confirmedLevel}`} role="region" aria-label="Status gunung aktif">
              <div className="level-ribbon__lead">
                <LevelShapeIcon level={confirmedLevel} size={30} />
                <span className="level-ribbon__sentence">
                  {viewVolcanoName} — {activeMeta.name} (Level {activeMeta.roman}) • {isSim ? "Mode Simulasi" : "Live PVMBG"}
                </span>
              </div>
              <div className="detail-ribbon-actions">
                <SpeakButton text={citizenSummary} label="Dengarkan status" />
              <button
                type="button"
                className="detail-motion-btn"
                onClick={onToggleSpin}
                aria-pressed={spinPaused}
                aria-label={spinPaused ? "Putar kembali animasi gunung" : "Jeda animasi gunung"}
                title={spinPaused ? "Putar animasi" : "Jeda animasi"}
              >
                {spinPaused ? "▶" : "⏸"}
              </button>
              </div>
            </div>
            <nav className="detail-subtabs detail-subtabs--gliding detail-subtabs--4" role="tablist" aria-label="Pilih panel detail">
              <span
                className="subtab-glider subtab-glider--4"
                aria-hidden="true"
                style={{
                  transform: `translateX(${
                    detailTab === "ringkasan"
                      ? 0
                      : detailTab === "laporan"
                        ? 100
                        : detailTab === "seismograf"
                          ? 200
                          : 300
                  }%)`,
                }}
              />
              {(
                [
                  { id: "ringkasan", label: "Ringkasan" },
                  { id: "laporan", label: "Laporan" },
                  { id: "seismograf", label: "Seismogram" },
                  { id: "peta", label: "Zona & Peta" },
                ] as Array<{ id: DetailTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={detailTab === tab.id}
                  className={`detail-subtab ${detailTab === tab.id ? "is-active" : ""}`}
                  onClick={() => onDetailTabChange(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="subtabs-slide-stack">
            <div
              className="detail-layout subtab-pane"
              data-pos={detailTab === "ringkasan" ? "center" : "left"}
              aria-hidden={detailTab !== "ringkasan"}
            >
              <div
                key={`stage-${selectedEval.volcano.id}`}
                className="detail-stage-card volcano-switch-animate"
                data-volcano-level={confirmedLevel}
              >
                <div className="detail-stage-atmosphere" aria-hidden="true" />
                <div className="detail-stage-particles" aria-hidden="true">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <span key={idx} className={`stage-particle stage-particle--${idx + 1}`} />
                  ))}
                </div>

                <div className="detail-stage-hud">
                  <div className="detail-stage-wind">
                    {viewWindDeg !== null && <WindCompassDial deg={viewWindDeg} />}
                    <div>
                      <span className="detail-hud-kicker">Arah Hembusan Abu</span>
                      <strong className="detail-hud-val">
                        {viewWindDeg === null ? "Belum tersedia" : `${viewWindLabel} (${Math.round(viewWindDeg)}°)`}
                        {typeof clim?.wind_speed_kmh === "number" ? ` • ${Math.round(clim.wind_speed_kmh)} km/j` : ""}
                      </strong>
                    </div>
                  </div>
                  <span className="detail-drag-hint">Model 3D • Geser</span>
                </div>

                <div className="hero-planet-stage detail-planet-stage" title="Geser untuk memutar model 3D">
                  <LowPolyVolcanoCanvas
                    level={confirmedLevel}
                    size={356}
                    paused={spinPaused}
                    windDeg={viewWindDeg}
                    shapeVariant={activeShapeVariant}
                    draggable
                    ariaLabel={`Model 3D ${viewVolcanoName} level ${confirmedLevel}`}
                  />
                </div>

                <div className="detail-stage-footer">
                  <div className="detail-stage-telemetry">
                    <span>Elevasi {viewElevationM} mdpl</span>
                    <span>•</span>
                    <span>KRB {selectedEval.volcano.krbRadiusKm} km</span>
                    <span>•</span>
                    <span>{selectedEval.zoneLabel}</span>
                  </div>

                  {displayedVolcanoes.length > 1 && (
                    <div className="detail-volcano-pills" role="group" aria-label="Pilih gunung dalam radius dampak">
                      {displayedVolcanoes.map((vItem) => {
                        const isSel = vItem.volcano.id === selectedEval.volcano.id;
                        const vLvl = getLiveLevel(vItem.volcano);
                        const vMeta = LEVEL_META[vLvl] || LEVEL_META[1];
                        return (
                          <button
                            key={vItem.volcano.id}
                            type="button"
                            className={`detail-vpill ${isSel ? "is-active" : ""}`}
                            onClick={() => setSelectedVolcanoId(vItem.volcano.id)}
                          >
                            <span
                              className="detail-vpill-dot"
                              style={{ background: vMeta.accentHex }}
                              aria-hidden="true"
                            />
                            <span>{vItem.volcano.name.replace("Gunung ", "")}</span>
                            <span className="detail-vpill-km">{vItem.distanceKm.toFixed(0)} km</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div
                key={`summary-${selectedEval.volcano.id}-${confirmedLevel}`}
                className="detail-text-col detail-summary-card volcano-switch-animate"
              >
                <span className="detail-watermark" aria-hidden="true">
                  {confirmedLevel}
                </span>
                <span
                  className="detail-level-kicker"
                  style={{ background: activeMeta.accentHex, color: "#fff" }}
                >
                  {isMerapiFocus
                    ? isSim
                      ? `Simulasi • Level ${activeMeta.roman}`
                      : `Live • Level ${activeMeta.roman}`
                    : liveReport
                      ? `Live • Level ${activeMeta.roman}`
                      : `PVMBG • Level ${activeMeta.roman}`}
                </span>
                <h2 className="detail-title">
                  {viewVolcanoName} — {activeMeta.name}
                </h2>
                <p className="detail-description">
                  {viewVolcanoName} berada pada kondisi{" "}
                  <strong style={{ color: activeMeta.highlightColor, fontWeight: 700 }}>
                    {activeMeta.highlightText}
                  </strong>
                  . {selectedEval ? selectedEval.impactSummary : activeMeta.guidance}
                </p>

                <div className="detail-quick-facts" aria-label="Ringkasan kondisi terkini">
                  <div className="quick-fact">
                    <span className="quick-fact-label">Lokasi & Elevasi</span>
                    <span className="quick-fact-val">
                      {viewElevationM} mdpl • {selectedEval.zoneLabel}
                    </span>
                  </div>
                  <div className="quick-fact">
                    <span className="quick-fact-label">Posisi & Jarak Anda</span>
                    <span className="quick-fact-val">
                      ±{viewDistanceKm.toFixed(1)} km (Sisi {selectedEval?.bearingFromVolcano || geoInfo.bearingFromMerapi})
                    </span>
                  </div>
                  <div className="quick-fact">
                    <span className="quick-fact-label">Amplitudo gempa</span>
                    <span className="quick-fact-val">
                      {viewSeis ? `${viewSeis.amplitude_mm} mm (${viewSeis.quake_count_6h}x / 6 jam)` : "Belum tersedia"}
                    </span>
                  </div>
                  <div className="quick-fact">
                    <span className="quick-fact-label">Titik aman terdekat</span>
                    <span className="quick-fact-val">
                      {localizedPlan.posts[0]?.name || "Pos Aman Terdekat"}
                    </span>
                  </div>
                </div>

                <div className="detail-action-strip" aria-label="Panduan cepat sesuai lokasi">
                  <div className="detail-action-chip">
                    <span className="detail-action-title">Zona Berlindung</span>
                    <span className="detail-action-text">
                      {localizedPlan.shelters[0]?.name || "Koridor Aman Luar KRB"}
                    </span>
                  </div>
                  <div className="detail-action-chip">
                    <span className="detail-action-title">{recTitle}</span>
                    <span className="detail-action-text">{officialRecommendationText}</span>
                    <span className="magma-attrib-note">
                      {recKind === "OFFICIAL"
                        ? `Sumber: MAGMA Indonesia, PVMBG • ${lastUpdatedText}`
                        : recKind === "SCENARIO"
                          ? "Skenario latihan Magnovac, bukan rekomendasi PVMBG"
                          : "Ditulis Magnovac sebagai panduan umum, bukan rekomendasi PVMBG"}
                    </span>
                  </div>
                </div>

                <div className="citizen-speak-row">
                  <SpeakButton text={citizenSummary} label="Dengarkan ringkasan untuk saya" size="besar" />
                </div>
                {(trustedZones || viewRain) && (
                  <button type="button" className="btn btn--secondary zone-shortcut" onClick={() => onDetailTabChange("peta")}>
                    Cek zona bahaya, hujan &amp; lahar untuk rumah Anda →
                  </button>
                )}

                {activeAlert && (
                  <section className="smart-alert-ack-card" aria-label="Peringatan Pintar dan Konfirmasi Warga">
                    <div className="smart-alert-ack-head">
                      <div>
                        <span className="smart-alert-kicker">
                          Smart Alert • Level {LEVEL_META[activeAlert.level]?.roman || activeAlert.level} • {activeAlert.target_area}
                          {typeof activeAlert.distance_km === "number" ? ` • Anda ±${activeAlert.distance_km} km dari pusat` : ""}
                        </span>
                        <h3 className="smart-alert-title">{activeAlert.title}</h3>
                      </div>
                      <span className="ack-ratio-pill">
                        {ackPillText(activeAlert)}
                      </span>
                    </div>
                    <p className="smart-alert-desc">{activeAlert.summary}</p>
                    <p className="magma-attrib-note">
                      Rekomendasi PVMBG: {activeAlert.official_recommendation}
                    </p>
                    <div className="ack-quick-row">
                      <input
                        type="text"
                        aria-label="Nama atau KK warga"
                        className="ack-name-input"
                        value={ackName}
                        onChange={(e) => setAckName(e.target.value)}
                        placeholder="Nama / Posko warga"
                      />
                      <button
                        type="button"
                        className="ack-tap-btn ack-tap-btn--safe"
                        disabled={ackSubmitting}
                        onClick={() => void handleQuickAckSubmit(activeAlert, "AMAN")}
                      >
                        {isAcked(activeAlert)
                          ? "✓ Terkonfirmasi Aman"
                          : ackSubmitting
                            ? "Mengirim..."
                            : "✓ Saya Terima & Aman"}
                      </button>
                      <button
                        type="button"
                        className="ack-tap-btn ack-tap-btn--evac"
                        disabled={ackSubmitting}
                        onClick={() => void handleQuickAckSubmit(activeAlert, "SIAGA_EVAKUASI")}
                      >
                        Menuju Pos Evakuasi
                      </button>
                      <button
                        type="button"
                        className="ack-tap-btn ack-tap-btn--help"
                        disabled={ackSubmitting}
                        onClick={() => void handleQuickAckSubmit(activeAlert, "BUTUH_BANTUAN")}
                      >
                        Butuh Bantuan
                      </button>
                    </div>
                    <p className="magma-attrib-note" style={{ marginTop: "6px" }}>
                      Konfirmasi mengirim nama, kondisi, dan perkiraan lokasi Anda (dibulatkan ±100 m) hanya ke petugas posko.
                    </p>
                  </section>
                )}

                <div className="detail-media-wrap">
                  <button
                    type="button"
                    className="media-card-btn"
                    onClick={() => setBriefingOpen(true)}
                  >
                    <svg className="media-card-art" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                      <defs>
                        <linearGradient id="merapiMediaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#132B57" />
                          <stop offset="68%" stopColor="#264C96" />
                          <stop offset="100%" stopColor="#E8720C" stopOpacity="0.65" />
                        </linearGradient>
                      </defs>
                      <rect width="360" height="150" fill="url(#merapiMediaGrad)" />
                      <polygon points="0,150 95,62 190,150" fill="#182C54" />
                      <polygon points="105,150 212,38 335,150" fill="#21396A" />
                      <polygon points="196,54 212,38 228,54" fill="#F27D14" />
                    </svg>
                    <span className="media-play-badge" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="7 4 20 12 7 20 7 4" />
                      </svg>
                    </span>
                    <span className="media-caption-bar">
                      Ringkasan Pos & Jalur Level {activeMeta.roman}
                    </span>
                  </button>
                </div>

              </div>
            </div>

            {/* SUB-HALAMAN 2: LAPORAN GUNUNG API (Persis Format MAGMA PVMBG + 3 Gunung Terdekat) */}
            <div
              className="detail-panel-viewport subtab-pane"
              data-pos={
                detailTab === "laporan"
                  ? "center"
                  : detailTab === "ringkasan"
                    ? "right"
                    : "left"
              }
              aria-hidden={detailTab !== "laporan"}
            >
              <div className="two-col-grid">
                <article
                  key={`report-${selectedEval.volcano.id}`}
                  className="magma-report-card volcano-switch-animate"
                  aria-label={`Laporan ${viewVolcanoName}`}
                >
                  <button
                    type="button"
                    className="magma-report-banner magma-report-banner-btn"
                    onClick={() => setPhotoModalOpen(true)}
                    aria-label={`Perbesar foto pengamatan visual ${viewVolcanoName}`}
                  >
                    {viewPhotoUrl && !photoBroken ? (
                      <img
                        src={viewPhotoUrl}
                        alt={`Pengamatan visual ${viewVolcanoName}`}
                        className="magma-report-photo"
                        onLoad={() => setPhotoBroken(false)}
                        onError={() => setPhotoBroken(true)}
                      />
                    ) : null}
                    {renderVolcanoBackdropSvg({
                      idSuffix: `banner-${selectedEval.volcano.id}`,
                      shapeVariant: activeShapeVariant,
                      skyTop: viewReportProfile.skyTop,
                      skyMid: viewReportProfile.skyMid,
                      skyBottom: viewReportProfile.skyBottom,
                      peakColor: viewReportProfile.peakColor,
                      accentGlow: viewReportProfile.accentGlow,
                      level: confirmedLevel,
                      className: "magma-report-svg-fallback",
                    })}
                    <span className="magma-photo-stamp">
                      Foto: MAGMA Indonesia, PVMBG · {viewVolcanoName} ({viewElevationM} mdpl)
                      {photoTakenAt && ` · diambil ${photoTakenText(photoTakenAt)} ${viewReportTz}`}
                    </span>
                    <span className="magma-zoom-pill" aria-hidden="true">
                      🔍 Perbesar foto
                    </span>
                  </button>

                  <div className="magma-report-body">
                    <div className="magma-report-title-row">
                      <span className="magma-volcano-circle" aria-hidden="true">
                        <LevelShapeIcon level={confirmedLevel} size={18} />
                      </span>
                      <h3 className="magma-report-heading">
                        Laporan {viewVolcanoName}
                      </h3>
                    </div>

                    <div className="magma-activity-row">
                      <span className="magma-meta-label">Tingkat Aktivitas</span>
                      <span
                        className="magma-level-pill"
                        style={{ background: activeMeta.accentHex }}
                      >
                        Level {activeMeta.roman} ({activeMeta.name})
                      </span>
                    </div>

                    <div className="magma-author-row">
                      <span className="magma-meta-label">Pelapor / Penyusun:</span>
                      <strong className="magma-author-name">{viewAuthor}</strong>
                      <span className="magma-author-time">{viewReportTimeText}</span>
                    </div>

                    <div className="magma-visual-box" aria-label="Pengamatan visual gunung api">
                      <span className="magma-visual-kicker">Pengamatan Visual</span>
                      <p className="magma-visual-text">{viewVisualObservation}</p>
                    </div>

                    <hr className="magma-divider" />

                    <div className="magma-meta-grid">
                      <div className="magma-meta-item">
                        <span className="magma-meta-icon" aria-hidden="true">📅</span>
                        <div>
                          <span className="magma-meta-label">Laporan Terakhir</span>
                          <span className="magma-meta-val">
                            {noticeTime ? noticeTime.dateText : parseApiDate(viewReportObservedAt).toLocaleDateString("id-ID", {
                              timeZone: viewReportIana,
                              weekday: "long",
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                      </div>
                      <div className="magma-meta-item">
                        <span className="magma-meta-icon" aria-hidden="true">🕒</span>
                        <div>
                          <span className="magma-meta-label">Periode Laporan</span>
                          <span className="magma-meta-val">{viewPeriodLabel}</span>
                        </div>
                      </div>
                      <div className="magma-meta-item">
                        <span className="magma-meta-icon" aria-hidden="true">🌐</span>
                        <div>
                          <span className="magma-meta-label">Lokasi</span>
                          <span className="magma-meta-val">{viewRegionLabel}</span>
                        </div>
                      </div>
                      <div className="magma-meta-item">
                        <span className="magma-meta-icon" aria-hidden="true">🎯</span>
                        <div>
                          <span className="magma-meta-label">Koordinat</span>
                          <span className="magma-meta-val">{viewCoordsLabel}</span>
                        </div>
                      </div>
                      <div className="magma-meta-item">
                        <span className="magma-meta-icon" aria-hidden="true">⛰️</span>
                        <div>
                          <span className="magma-meta-label">Ketinggian</span>
                          <span className="magma-meta-val">{viewElevationM} mdpl.</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>

                <section className="panel" aria-label="Gunung api terdampak di sekitar lokasi Anda">
                  <h3 className="panel-heading">
                    Gunung dalam Radius Dampak ({geoInfo.impactVolcanoes.length})
                  </h3>
                  <p className="panel-subtitle" style={{ marginBottom: "10px" }}>
                    Titik Anda: <strong>{userCoords.label}</strong> ({userCoords.lat.toFixed(3)}, {userCoords.lon.toFixed(3)}). Dampak dihitung otomatis dari jarak puncak, KRB, dan arah tiupan angin.
                  </p>
                  <div className="nearby-eval-list">
                    {(geoInfo.impactVolcanoes.length > 0 ? geoInfo.impactVolcanoes : [geoInfo.closestFallback]).map((item, idx) => {
                      const lvl = getLiveLevel(item.volcano);
                      const meta = LEVEL_META[lvl] || LEVEL_META[1];
                      const active = item.volcano.id === (selectedEval?.volcano.id || "merapi");
                      return (
                        <button
                          key={item.volcano.id}
                          type="button"
                          className={`nearby-eval-card ${active ? "is-active" : ""}`}
                          onClick={() => setSelectedVolcanoId(item.volcano.id)}
                        >
                          <div className="nearby-eval-head">
                            <strong>
                              {idx + 1}. {item.volcano.name} ({item.distanceKm.toFixed(1)} km)
                            </strong>
                            <span
                              className="slide-status-pill"
                              style={{ background: meta.accentHex, color: "#fff", marginBottom: 0 }}
                            >
                              Level {meta.roman} ({meta.name})
                            </span>
                          </div>
                          <p className="panel-subtitle" style={{ textAlign: "left", marginTop: "4px" }}>
                            {item.impactSummary}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {nationalPanel}
              </div>
            </div>

            <div
              className="detail-panel-viewport subtab-pane"
              data-pos={
                detailTab === "seismograf"
                  ? "center"
                  : detailTab === "ringkasan" || detailTab === "laporan"
                    ? "right"
                    : "left"
              }
              aria-hidden={detailTab !== "seismograf"}
            >
              <div
                key={`seismo-${selectedEval.volcano.id}`}
                className="two-col-grid volcano-switch-animate"
              >
                <SeismographPanel
                  state={viewSeismoState}
                  helicorders={helicorders.filter(
                    (h) => h.volcano_code === MAGMA_CODE_BY_ID[selectedEval.volcano.id]
                  )}
                  globalPaused={spinPaused}
                />
                <div className="magma-right-stack">
                  {/* Grafik Erupsi & Guguran Lava + VONA */}
                  <section className="panel stagger-1" aria-label="Grafik Erupsi dan VONA PVMBG">
                    <div className="panel-title-row" style={{ marginBottom: "8px" }}>
                      <div>
                        <h3 className="panel-heading" style={{ marginBottom: "2px" }}>
                          Erupsi, Guguran Lava & VONA — {viewVolcanoName}
                        </h3>
                        <p className="panel-subtitle">
                          {viewCoordsLabel} • {viewElevationM} mdpl
                        </p>
                      </div>
                      <span
                        className={`vona-badge vona-badge--${(
                          viewSeis?.vona?.color_code || "none"
                        ).toLowerCase()}`}
                      >
                        VONA {viewSeis?.vona?.color_code || "belum tersedia"}
                      </span>
                    </div>

                    {displayedVolcanoes.length > 1 && (
                      <div className="btn-row" style={{ marginBottom: "10px" }}>
                        {displayedVolcanoes.map((vItem) => (
                          <button
                            key={vItem.volcano.id}
                            type="button"
                            className={`btn ${vItem.volcano.id === selectedEval.volcano.id ? "btn--active" : ""}`}
                            onClick={() => setSelectedVolcanoId(vItem.volcano.id)}
                          >
                            {vItem.volcano.name.replace("Gunung ", "")}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="erupsi-bars">
                      <div className="kegempaan-bar-row">
                        <div className="kegempaan-bar-label">
                          <span>Jarak luncur guguran lava {viewSeis?.eruption ? ` (${viewSeis.eruption.lava_avalanche_count}x)` : ""}</span>
                          <span className="kegempaan-bar-num">
                            <strong>{viewSeis?.eruption ? `${viewSeis.eruption.lava_max_distance_m} m` : "Belum tersedia"}</strong> / 5.000 m
                          </span>
                        </div>
                        <div className="kegempaan-bar-track">
                          <div
                            className="kegempaan-bar-fill"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  4,
                                  Math.round(((viewSeis?.eruption?.lava_max_distance_m ?? 0) / 5000) * 100)
                                )
                              )}%`,
                              background: activeMeta.accentHex,
                            }}
                          />
                        </div>
                      </div>

                      <div className="kegempaan-bar-row">
                        <div className="kegempaan-bar-label">
                          <span>Tinggi kolom asap / abu</span>
                          <span className="kegempaan-bar-num">
                            <strong>{viewSeis?.eruption ? `${viewSeis.eruption.ash_column_m} m` : "Belum tersedia"}</strong> di atas puncak
                          </span>
                        </div>
                        <div className="kegempaan-bar-track">
                          <div
                            className="kegempaan-bar-fill"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  4,
                                  Math.round(((viewSeis?.eruption?.ash_column_m ?? 0) / 3000) * 100)
                                )
                              )}%`,
                              background: "#1B569E",
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <p className="panel-subtitle" style={{ marginTop: "8px" }}>
                      <strong>VONA:</strong> {viewSeis?.vona?.summary || "Belum ada VONA yang termuat untuk gunung ini."}
                    </p>
                  </section>

                  {/* Klimatologi, Laju Angin & Periode Pengamatan ala MAGMA Web */}
                  <section className="panel stagger-2" aria-label="Klimatologi dan laju angin gunung api">
                    <h3 className="panel-heading">Klimatologi & Laju Angin</h3>
                    <div className="klimatologi-wind-banner">
                      {viewWindDeg !== null && <WindCompassDial deg={viewWindDeg} />}
                      <div>
                        <strong>
                          {viewWindDeg === null
                            ? "Arah angin belum tersedia dari sumber resmi"
                            : `Angin bertiup ke arah ${viewWindLabel} (${Math.round(viewWindDeg)}°)`}
                          {typeof clim?.wind_speed_kmh === "number" ? ` • ±${Math.round(clim.wind_speed_kmh)} km/jam` : ""}
                        </strong>
                        <div className="panel-subtitle">
                          {clim?.wind_source || (isSim ? "Data skenario simulasi (bukan laporan resmi)" : "Arah dari laporan PVMBG")}
                          {clim?.wind_model_time ? ` • ${clim.wind_model_time}` : ""}
                        </div>
                      </div>
                    </div>

                    <table className="data-table">
                      <tbody>
                        <tr>
                          <th scope="row">Periode pengamatan</th>
                          <td>{clim?.period_label || "Belum tersedia"}</td>
                        </tr>
                        <tr>
                          <th scope="row">Kalimat angin di laporan PVMBG</th>
                          <td>{clim?.official_wind_text || "Tidak dicantumkan pada laporan ini."}</td>
                        </tr>
                        <tr>
                          <th scope="row">Sumber data angin</th>
                          <td>{clim?.wind_attribution || clim?.wind_source || (isSim ? "Skenario simulasi Magnovac" : "Laporan PVMBG")}</td>
                        </tr>
                        <tr>
                          <th scope="row">Suhu & kelembaban</th>
                          <td>
                            {clim?.temp_c || "—"}
                            {clim?.humidity_pct && clim.humidity_pct !== clim.temp_c ? ` • Kelembaban ${clim.humidity_pct}` : ""}
                          </td>
                        </tr>
                        <tr>
                          <th scope="row">Tekanan udara</th>
                          <td>{clim?.pressure_mmhg || "—"}</td>
                        </tr>
                        <tr>
                          <th scope="row">Dampak abu & agri</th>
                          <td>{viewSeismoState.ash_impact_status}</td>
                        </tr>
                      </tbody>
                    </table>
                  </section>

                  <section className="panel eq-list-card stagger-2" aria-label="Titik gempa terkini MAGMA Indonesia dan BMKG">
                    <div className="panel-title-row">
                      <h3 className="panel-heading" style={{ marginBottom: 0 }}>
                        Gempa Terkini PVMBG & BMKG ({earthquakes.length})
                      </h3>
                      <span className="magma-attrib-note">Sumber: MAGMA Indonesia, PVMBG & BMKG TEWS</span>
                    </div>
                    <form
                      className="eq-filter-bar"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void onFilterEarthquakes(eqSearch, eqStartDate, eqEndDate);
                      }}
                    >
                      <input
                        type="text"
                        aria-label="Cari wilayah gempa"
                        className="eq-input"
                        value={eqSearch}
                        onChange={(e) => setEqSearch(e.target.value)}
                        placeholder="Cari wilayah (mis. Jawa, Maluku, Sulut)"
                      />
                      <label className="eq-date-field">
                        <span>Dari tanggal</span>
                        <input
                          type="date"
                          aria-label="Tanggal mulai gempa"
                          className="eq-input"
                          value={eqStartDate}
                          onChange={(e) => setEqStartDate(e.target.value)}
                        />
                      </label>
                      <label className="eq-date-field">
                        <span>Sampai tanggal</span>
                        <input
                          type="date"
                          aria-label="Tanggal akhir gempa"
                          className="eq-input"
                          value={eqEndDate}
                          onChange={(e) => setEqEndDate(e.target.value)}
                        />
                      </label>
                      <div className="eq-filter-btns">
                        <button type="submit" className="btn btn--active" disabled={eqLoading}>
                          {eqLoading ? "Memuat..." : "Filter"}
                        </button>
                        {(eqSearch || eqStartDate || eqEndDate) && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setEqSearch("");
                              setEqStartDate("");
                              setEqEndDate("");
                              void onFilterEarthquakes("", "", "");
                            }}
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </form>
                    <div className="eq-items-scroll" tabIndex={0} role="region" aria-label="Daftar gempa terkini">
                      {earthquakes.length === 0 ? (
                        <div className="eq-empty-box">
                          <p className="panel-subtitle">Tidak ada titik gempa cocok dengan filter saat ini.</p>
                          <button
                            type="button"
                            className="btn btn--active"
                            onClick={() => {
                              setEqSearch("");
                              setEqStartDate("");
                              setEqEndDate("");
                              void onFilterEarthquakes("", "", "");
                            }}
                          >
                            Tampilkan Semua Gempa Indonesia
                          </button>
                        </div>
                      ) : (
                        earthquakes.slice(0, 12).map((eq) => (
                          <div key={eq.id} className="eq-item-row">
                            <span
                              className={`eq-mag-badge ${
                                (eq.depth_km ?? 0) <= 20 ? "eq-mag--shallow" : (eq.depth_km ?? 0) <= 70 ? "eq-mag--mid" : "eq-mag--deep"
                              }`}
                            >
                              M {eq.magnitude !== null ? eq.magnitude.toFixed(1) : "-"}
                            </span>
                            <div className="eq-item-meta">
                              <strong>{eq.region || eq.title}</strong>
                              <span>
                                Kedalaman {eq.depth_km ?? "-"} km • {formatWib(eq.occurred_at)} • {eq.source_attribution}
                              </span>
                              {(eq.intensity || eq.tsunami_potential) && (
                                <span>
                                  {eq.intensity ? `Dirasakan: ${eq.intensity} ` : ""}
                                  {eq.tsunami_potential ? `• ${eq.tsunami_potential}` : ""}
                                </span>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  {viewHelicorders.length > 0 && (
                    <section className="panel stagger-2" aria-label="Rekaman seismogram helicorder PVMBG">
                      <div className="panel-title-row">
                        <h3 className="panel-heading" style={{ marginBottom: 0 }}>
                          Rekaman Getaran Asli {viewVolcanoName} ({viewHelicorders.length} stasiun)
                        </h3>
                        <span className="magma-attrib-note">Sumber: MAGMA Indonesia, PVMBG</span>
                      </div>
                      <HelicorderGuide trendHeadline={viewSeismoState.seismograph?.quake_trend?.headline} />
                      <div className="helicorder-grid">
                        {viewHelicorders.slice(0, 6).map((hl) => (
                          <button
                            key={hl.id}
                            type="button"
                            className="cctv-card-btn"
                            onClick={() =>
                              setActiveLightboxExtra({
                                title: `Helicorder ${hl.volcano_name} (${hl.scnl})`,
                                imageUrl: hl.image_url,
                                caption: `Stasiun ${hl.station} • Kanal ${hl.channel} • ${hl.source_attribution}`,
                              })
                            }
                          >
                            {brokenHeliIds.has(hl.id) ? (
                              <span className="cctv-thumb-img heli-unavailable">Gambar belum disediakan MAGMA</span>
                            ) : (
                              <img
                                src={hl.image_url}
                                alt={`Helicorder ${hl.volcano_name} ${hl.station}`}
                                className="cctv-thumb-img"
                                loading="lazy"
                                onError={() => setBrokenHeliIds((prev) => new Set(prev).add(hl.id))}
                              />
                            )}
                            <div className="cctv-card-meta">
                              <strong>{hl.volcano_name}</strong>
                              <span>{hl.station} ({hl.channel})</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            </div>

            <div
              className="detail-panel-viewport subtab-pane"
              data-pos={detailTab === "peta" ? "center" : "right"}
              aria-hidden={detailTab !== "peta"}
            >
              <div className="zone-cards-stack">
                {!trustedZones && (
                  <section className="danger-zone-box" aria-label="Zona bahaya resmi belum termuat">
                    <h4 className="danger-zone-title">Zona Bahaya Resmi PVMBG</h4>
                    <p className="danger-zone-headline">
                      Rekomendasi jarak aman dari laporan PVMBG untuk {viewVolcanoName} belum termuat di aplikasi.
                    </p>
                    <p className="danger-zone-sub">
                      Sementara pakai peta KRB acuan di bawah, dan ikuti arahan PVMBG, BPBD, serta petugas setempat.
                    </p>
                  </section>
                )}
                {trustedZones && (
                  <DangerZoneCard
                    zones={trustedZones}
                    distanceKm={selectedEval.distanceKm}
                    bearingDeg={selectedEval.bearingDeg}
                    volcanoName={viewVolcanoName}
                    isSimulation={recKind === "SCENARIO"}
                  />
                )}

                {viewRain && (
                  <LaharRainCard
                    rain={viewRain}
                    volcanoName={viewVolcanoName}
                    level={confirmedLevel}
                    rivers={zoneRivers}
                    recommendation={recKind !== "GUIDANCE" ? officialRecommendationText : ""}
                    tz={viewReportTz as LocalTz}
                  />
                )}

              </div>
              <div className="two-col-grid">
                <KrbEvacuationMap
                  parameterSet={data.parameter_set}
                  confirmedLevel={confirmedLevel}
                  devices={data.devices}
                  userDistanceKm={viewDistanceKm}
                  userBearing={selectedEval?.bearingFromVolcano || geoInfo.bearingFromMerapi}
                  userLabel={userCoords.label}
                  userCoords={userCoords}
                  focusedEval={selectedEval}
                  windDeg={viewWindDeg}
                  windLabel={viewWindLabel}
                  earthquakePins={earthquakes}
                  groundMovementPins={groundMovements}
                  myLocGeohazard={myLocGeohazard}
                />
                <section className="panel" aria-label="Zona bahaya dan koordinat pengguna">
                  <h3 className="panel-heading">Zona bahaya & jarak lokasi Anda</h3>
                  <p className="panel-subtitle" style={{ marginBottom: "10px" }}>
                    Koordinat aktif: {userCoords.label} (±{viewDistanceKm.toFixed(1)} km di sisi{" "}
                    {selectedEval?.bearingFromVolcano || geoInfo.bearingFromMerapi} dari {viewVolcanoName}).
                  </p>
                  {displayedVolcanoes.length > 1 && (
                    <div className="btn-row" style={{ marginBottom: "10px" }}>
                      {displayedVolcanoes.map((vItem) => (
                        <button
                          key={vItem.volcano.id}
                          type="button"
                          className={`btn ${vItem.volcano.id === selectedEval.volcano.id ? "btn--active" : ""}`}
                          onClick={() => setSelectedVolcanoId(vItem.volcano.id)}
                        >
                          {vItem.volcano.name.replace("Gunung ", "")} ({vItem.distanceKm.toFixed(0)} km)
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="btn-row" style={{ marginBottom: "12px" }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setOpenDrawer("menu")}
                    >
                      Ubah koordinat / gunakan GPS
                    </button>
                    {evacuationSimOn && (
                      <button
                        type="button"
                        className="btn btn--active"
                        onClick={() => onNavigatePage("evakuasi")}
                      >
                        Buka latihan evakuasi
                      </button>
                    )}
                  </div>
                  <table className="data-table">
                    <tbody>
                      {viewHazardZones.map((z) => (
                        <tr
                          key={z.level}
                          className={z.level === confirmedLevel ? "hazard-row-active" : undefined}
                        >
                          <th scope="row">
                            Level {z.level} {z.level === confirmedLevel ? "• Aktif" : ""} ({z.sectors})
                          </th>
                          <td>
                            {z.radius_km > 0 ? `Radius ${z.radius_km} km` : "Aman terkendali"} — {z.recommendation}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </div>
            </div>
          </div>

          <div className="detail-progress-track" aria-hidden="true">
            <div
              className="detail-progress-fill"
              style={{
                width: `${confirmedLevel * 25}%`,
                background: activeMeta.accentHex,
              }}
            />
          </div>
        </section>
        </div>
      )}

      {/* ====================================================================
          HALAMAN 3: DASBOR ADMIN POSKO / OPERATOR IoT (Terpisah Penuh Dari Warga)
         ==================================================================== */}
      {activePage === "admin" && (
        <section
          key="page-admin"
          className="app-screen screen-admin page-transition-stage"
          aria-label="Dasbor Admin Posko Magnovac"
        >
          <header className="detail-topbar detail-topbar--dark">
            <div className="detail-topbar-left">
              <button
                type="button"
                className="icon-btn menu-btn-pill"
                onClick={() => setOpenDrawer("menu")}
                aria-label="Buka menu navigasi"
              >
                <svg width="22" height="18" viewBox="0 0 28 22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <line x1="2" y1="4" x2="24" y2="4" />
                  <line x1="2" y1="11" x2="18" y2="11" />
                  <line x1="2" y1="18" x2="12" y2="18" />
                </svg>
                <span>Menu</span>
              </button>
              <span className="admin-badge-pill">Dasbor Admin Posko</span>
            </div>

            <div className="detail-topbar-right">
              {adminSession.authenticated && (
                <button
                  type="button"
                  className="role-quick-chip"
                  onClick={() => void onAdminLogout()}
                  title="Keluar sesi admin petugas"
                >
                  Keluar ({adminSession.username})
                </button>
              )}
              <button
                type="button"
                className="role-quick-chip"
                onClick={() => handleSwitchRole("user")}
              >
                Lihat Tampilan Warga
              </button>
            </div>
          </header>

          {!adminSession.authenticated ? (
            <div className="admin-login-wrap">
              <form className="admin-login-card" onSubmit={(e) => void handleLoginSubmit(e)} aria-label="Login Operator Posko Magnovac">
                <span className="smart-alert-kicker">Keamanan Posko Magnovac</span>
                <h2 className="admin-card-title">Masuk sebagai Petugas / Admin</h2>
                <p className="admin-card-sub">
                  Seluruh aksi kendali sensor, pengiriman Smart Alert, pembaruan tugas mitigasi, dan perubahan pos evakuasi dilindungi autentikasi petugas.
                </p>
                {loginError && (
                  <p className="admin-login-error" role="alert">
                    {loginError}
                  </p>
                )}
                <label className="admin-label" htmlFor="admin-login-user">Username Petugas</label>
                <input
                  id="admin-login-user"
                  type="text"
                  className="admin-input"
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  autoComplete="username"
                  required
                />
                <label className="admin-label" htmlFor="admin-login-pass">Kata Sandi</label>
                <div className="pass-field">
                  <input
                    id="admin-login-pass"
                    type={showLoginPass ? "text" : "password"}
                    className="admin-input"
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="Masukkan kata sandi posko"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="pass-toggle"
                    onClick={() => setShowLoginPass((v) => !v)}
                    aria-label={showLoginPass ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                    aria-pressed={showLoginPass}
                    title={showLoginPass ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  >
                    {showLoginPass ? (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                <button type="submit" className="admin-btn is-active" disabled={loggingIn}>
                  {loggingIn ? "Memverifikasi..." : "Masuk Dasbor Admin"}
                </button>
              </form>
            </div>
          ) : (
          <div className="wp-admin">
            <aside className="wp-sidebar" aria-label="Menu dasbor petugas">
              <div className="wp-sidebar-user">
                <span className="officer-avatar" aria-hidden="true">
                  {String(adminSession.username || "P").slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <strong>{adminSession.username}</strong>
                  <span>{isNationalOfficer ? "Admin Pusat Nasional" : `Posko ${SCOPE_NAME[officerScope] || officerScope}`}</span>
                </div>
              </div>
              <nav className="wp-nav">
                {adminNavItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`wp-nav-item ${adminSection === item.id ? "is-active" : ""}`}
                    aria-current={adminSection === item.id ? "page" : undefined}
                    onClick={() => goAdmin(item.id)}
                  >
                    <AdminNavIcon id={item.id} />
                    <span className="wp-nav-label">{item.label}</span>
                    {item.badge ? <span className={`wp-badge wp-badge--${item.tone || "warn"}`}>{item.badge}</span> : null}
                  </button>
                ))}
              </nav>
            </aside>

            {/* Portal ke <body>: induk layar memakai transform, sehingga position:fixed tidak menempel ke layar. */}
            {activePage === "admin" &&
              createPortal(
                <>
            <nav className="wp-bottom-nav" aria-label="Menu utama dasbor petugas (HP)">
              {adminPrimaryNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`wp-bottom-item ${adminSection === item.id ? "is-active" : ""}`}
                  aria-current={adminSection === item.id ? "page" : undefined}
                  onClick={() => goAdmin(item.id)}
                >
                  <span className="wp-bottom-icon">
                    <AdminNavIcon id={item.id} />
                    {item.badge ? <span className={`wp-badge wp-badge--${item.tone || "warn"} wp-bottom-badge`}>{item.badge}</span> : null}
                  </span>
                  <span className="wp-bottom-label">{item.id === "warga" ? "Warga" : item.label}</span>
                </button>
              ))}
              <button
                type="button"
                className={`wp-bottom-item ${adminMoreActive || adminMoreOpen ? "is-active" : ""}`}
                aria-expanded={adminMoreOpen}
                aria-controls="wp-more-sheet"
                onClick={() => setAdminMoreOpen((v) => !v)}
              >
                <span className="wp-bottom-icon">
                  <svg className="wp-nav-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                  {adminMoreBadge ? <span className="wp-badge wp-badge--warn wp-bottom-badge">{adminMoreBadge}</span> : null}
                </span>
                <span className="wp-bottom-label">{adminMoreActive ? currentAdminNav.label : "Lainnya"}</span>
              </button>
            </nav>
            {adminMoreOpen && (
              <div className="wp-more-backdrop" onClick={() => setAdminMoreOpen(false)}>
                <div
                  id="wp-more-sheet"
                  className="wp-more-sheet"
                  role="dialog"
                  aria-label="Menu lainnya"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="wp-more-head">
                    <strong>Menu lainnya</strong>
                    <button type="button" className="wp-more-close" aria-label="Tutup menu" onClick={() => setAdminMoreOpen(false)}>
                      ✕
                    </button>
                  </div>
                  {adminMoreNav.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`wp-nav-item ${adminSection === item.id ? "is-active" : ""}`}
                      aria-current={adminSection === item.id ? "page" : undefined}
                      onClick={() => goAdmin(item.id)}
                    >
                      <AdminNavIcon id={item.id} />
                      <span className="wp-nav-label">{item.label}</span>
                      {item.badge ? <span className={`wp-badge wp-badge--${item.tone || "warn"}`}>{item.badge}</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            )}
                </>,
                document.body
              )}

            <div className="wp-main">
              <div className="wp-page-head">
                <div>
                  <span className="wp-breadcrumb">Dasbor Petugas / {currentAdminNav.label}</span>
                  <h1 className="wp-page-title">{currentAdminNav.label}</h1>
                  <p className="wp-page-desc">{currentAdminNav.desc}</p>
                </div>
                {adminSection !== "alert" && (
                  <button type="button" className="admin-btn is-active wp-cta" onClick={() => goAdmin("alert")}>
                    + Smart Alert
                  </button>
                )}
              </div>

              <div key={adminSection} className="admin-content-grid wp-section-animate">
                {adminSection === "ringkasan" && (
                  <>
            <section className="admin-card admin-wide-card wp-glance" aria-label="Sekilas">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Sekilas</h2>
                  <p className="admin-card-sub">
                    {scopeLabel} • {data.current_state.volcano_name}: Level {activeMeta.roman} ({activeMeta.name}) • Mode{" "}
                    {isSim ? "Simulasi (latihan)" : "Live MAGMA"} • {lastUpdatedText}
                  </p>
                </div>
              </div>
              <div className="wp-glance-grid">
                <button type="button" className="wp-glance-tile wp-glance-tile--danger" onClick={() => goAdmin("warga")}>
                  <strong>{needHelpCount}</strong>
                  <span>warga butuh bantuan</span>
                </button>
                <button type="button" className="wp-glance-tile" onClick={() => goAdmin("warga")}>
                  <strong>{adminOverview?.ack_summary.aman ?? 0}</strong>
                  <span>warga melapor aman</span>
                </button>
                <button type="button" className="wp-glance-tile" onClick={() => goAdmin("alert")}>
                  <strong>{adminAlerts.reduce((n, al) => n + al.ack_count, 0)}</strong>
                  <span>konfirmasi dari {adminAlerts.length} Smart Alert</span>
                </button>
                <button type="button" className="wp-glance-tile wp-glance-tile--warn" onClick={() => goAdmin("korban")}>
                  <strong>{unverifiedCount}</strong>
                  <span>laporan lapangan belum diverifikasi</span>
                </button>
                <button type="button" className="wp-glance-tile" onClick={() => goAdmin("tugas")}>
                  <strong>
                    {taskSummary.selesai}/{taskSummary.total}
                  </strong>
                  <span>tugas mitigasi selesai</span>
                </button>
                <button type="button" className="wp-glance-tile" onClick={() => goAdmin("perangkat")}>
                  <strong>
                    {onlineDevices}/{data.devices.length}
                  </strong>
                  <span>sirene dusun online</span>
                </button>
              </div>
            </section>

            <section className="admin-card wp-widget" aria-label="Perlu tindakan sekarang">
              <div className="admin-card-header">
                <h2 className="admin-card-title">Perlu Tindakan Sekarang</h2>
                <button type="button" className="wp-link-btn" onClick={() => goAdmin("warga")}>
                  Lihat semua →
                </button>
              </div>
              {data.current_state.seismograph.quake_trend?.status === "MENINGKAT" && (
                <div className="admin-device-item quake-trend-admin-item">
                  <div>
                    <strong>
                      <span aria-hidden="true">▲</span> Tren gempa {data.current_state.volcano_name} meningkat
                      {data.active_mode === "SIMULATION" ? " (data latihan)" : ""}
                    </strong>
                    <div className="admin-meta-note">
                      {data.current_state.seismograph.quake_trend.headline} Tinjau kesiapan pos evakuasi, sirene, dan
                      daftar warga rentan.{" "}
                      {data.active_mode === "SIMULATION"
                        ? "Skenario latihan, bukan data atau status PVMBG."
                        : "Olahan dari laporan PVMBG, bukan perubahan status resmi."}
                    </div>
                  </div>
                </div>
              )}
              {(adminOverview?.need_help.length ?? 0) === 0 ? (
                <p className="admin-meta-note">Tidak ada warga yang meminta bantuan saat ini.</p>
              ) : (
                adminOverview?.need_help.slice(0, 5).map((r) => (
                  <div key={r.id} className="admin-device-item need-help-item">
                    <div>
                      <strong>{r.recipient_name}</strong> — {r.area_label}
                      <div className="admin-meta-note">
                        {formatWib(r.acknowledged_at)}
                        {typeof r.distance_to_volcano_km === "number" ? ` • ±${r.distance_to_volcano_km} km dari puncak` : ""}
                        {r.notes ? ` • ${r.notes}` : ""}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="admin-card wp-widget" aria-label="Aktivitas terbaru">
              <div className="admin-card-header">
                <h2 className="admin-card-title">Aktivitas Terbaru</h2>
                <button type="button" className="wp-link-btn" onClick={() => goAdmin("alert")}>
                  Buat Smart Alert →
                </button>
              </div>
              {adminAlerts.length === 0 ? (
                <p className="admin-meta-note">Belum ada Smart Alert. Mulai dari menu Smart Alert.</p>
              ) : (
                <ul className="wp-activity-list">
                  {adminAlerts.slice(0, 6).map((al) => (
                    <li key={al.id}>
                      <span className="wp-activity-time">{formatWib(al.issued_at)}</span>
                      <span>
                        <strong>{al.volcano_name}</strong> — {al.title}{" "}
                        <em>
                          ({al.ack_count} konfirmasi{al.ack_need_help ? `, ${al.ack_need_help} butuh bantuan` : ""})
                        </em>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {isNationalOfficer && (adminOverview?.elevated_volcanoes.length ?? 0) > 0 && (
              <section className="admin-card admin-wide-card wp-widget" aria-label="Gunung di atas normal">
                <div className="admin-card-header">
                  <h2 className="admin-card-title">Gunung di Atas Normal ({adminOverview?.elevated_volcanoes.length})</h2>
                  <button type="button" className="wp-link-btn" onClick={() => goAdmin("pemantauan")}>
                    Pemantauan lengkap →
                  </button>
                </div>
                <div className="wp-chip-row">
                  {adminOverview?.elevated_volcanoes
                    .slice()
                    .sort((x, y) => y.level - x.level)
                    .slice(0, 12)
                    .map((v) => (
                      <span key={v.normalized} className="wp-level-chip" style={{ borderColor: (LEVEL_META[v.level] || LEVEL_META[1]).accentHex }}>
                        <LevelShapeIcon level={v.level} size={12} /> {v.name} · {(LEVEL_META[v.level] || LEVEL_META[1]).name}
                      </span>
                    ))}
                </div>
              </section>
            )}
                  </>
                )}
                {adminSection === "alert" && (
                  <>
            <section className="admin-card admin-wide-card" aria-label="Pembuat Smart Alert dan Konfirmasi Warga">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Kirim Peringatan Baru</h2>
                  <p className="admin-card-sub">
                    Warga yang lokasinya berada di dalam radius akan langsung melihat peringatan layar penuh (plus bunyi,
                    getar, dan notifikasi HP bila diizinkan). Mode Simulasi otomatis ditandai LATIHAN agar tidak dikira kejadian nyata.
                  </p>
                </div>
                {notices.length > 0 && (
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={() => {
                      const top = notices[0];
                      const match = VOLCANO_CATALOG.find(
                        (v) => normalizeVolcanoKey(v.name) === normalizeVolcanoKey(top.volcano_name)
                      );
                      if (match) setNewAlertVolcanoId(match.id);
                      setNewAlertTitle(`${top.kind} ${top.volcano_name}: ${top.status_or_code}`);
                      setNewAlertArea("");
                      setNewAlertRec(top.official_recommendation || top.summary);
                    }}
                  >
                    Isi dari {notices[0].kind} Terbaru
                  </button>
                )}
              </div>
              <form className="alert-compose-form" onSubmit={(e) => void handleCreateAlertSubmit(e)}>
                <select
                  aria-label="Gunung api sumber peringatan"
                  className="admin-select"
                  value={effectiveAlertVolcanoId}
                  onChange={(e) => setNewAlertVolcanoId(e.target.value)}
                >
                  {alertVolcanoOptions.map((v) => {
                    const lv = getLiveLevel(v);
                    return (
                      <option key={v.id} value={v.id}>
                        {v.name} ({MAGMA_CODE_BY_ID[v.id] || "-"}) • Level {LEVEL_META[lv]?.roman || lv}
                      </option>
                    );
                  })}
                </select>
                {isSim ? (
                  <select
                    aria-label="Level latihan Smart Alert"
                    className="admin-select"
                    value={alertTargetLevel}
                    onChange={(e) => setDrillAlertLevel(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4].map((lv) => (
                      <option key={lv} value={lv}>
                        Latihan Level {LEVEL_META[lv]?.roman || lv} — {LEVEL_META[lv]?.name || ""}
                        {lv === alertOfficialLevel ? " (level simulasi saat ini)" : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="admin-meta-note" style={{ margin: 0 }}>
                    Level mengikuti status resmi PVMBG: Level {LEVEL_META[alertTargetLevel]?.roman || alertTargetLevel} —{" "}
                    {LEVEL_META[alertTargetLevel]?.name || ""}. Pindah ke Mode Simulasi untuk latihan level lain.
                  </p>
                )}
                <input
                  type="number"
                  min={1}
                  max={100}
                  aria-label="Radius sasaran peringatan dalam kilometer"
                  className="admin-input"
                  value={newAlertRadius}
                  onChange={(e) => setNewAlertRadius(e.target.value)}
                  placeholder={`Radius sasaran (km) — bawaan ${alertDefaultRadius} km`}
                />
                <input
                  type="text"
                  aria-label="Judul Smart Alert"
                  className="admin-input alert-compose-title"
                  value={newAlertTitle}
                  onChange={(e) => setNewAlertTitle(e.target.value)}
                  placeholder={`Judul alert ${alertTargetVolcano.name} (mis. Siaga Hujan Abu Sektor Selatan)`}
                />
                <input
                  type="text"
                  aria-label="Sektor wilayah target"
                  className="admin-input"
                  value={newAlertArea}
                  onChange={(e) => setNewAlertArea(e.target.value)}
                  placeholder={`Nama wilayah (bawaan: radius ${Number(newAlertRadius) || alertDefaultRadius} km dari puncak)`}
                />
                <textarea
                  aria-label="Rekomendasi resmi PVMBG"
                  className="admin-input alert-compose-rec"
                  rows={3}
                  value={newAlertRec}
                  onChange={(e) => setNewAlertRec(e.target.value)}
                  placeholder={
                    isDrillLevelOverride
                      ? `Kosongkan untuk memakai panduan latihan: ${alertTargetOfficialRec}`
                      : alertTargetOfficialRec
                        ? "Rekomendasi resmi PVMBG (otomatis terisi dari laporan terbaru)"
                        : "Tempel rekomendasi resmi PVMBG (belum termuat otomatis)"
                  }
                />
                <input
                  type="number"
                  aria-label="Jumlah target warga"
                  className="admin-input"
                  value={newAlertRecipients}
                  onChange={(e) => setNewAlertRecipients(e.target.value)}
                  placeholder="Perkiraan jumlah warga sasaran (opsional)"
                />
                <label className="alert-siren-toggle">
                  <input
                    type="checkbox"
                    checked={alertSoundSirens}
                    onChange={(e) => setAlertSirenChoice(e.target.checked)}
                  />
                  <span>
                    Bunyikan sirene dusun {LEVEL_META[alertTargetLevel]?.roman ? `(pola Level ${LEVEL_META[alertTargetLevel].roman})` : ""}
                    <small>
                      {isSim
                        ? "Pola latihan simulasi dikirim ke node sirene IoT (MQTT)."
                        : "Mode Live: sirene di lapangan benar-benar berbunyi. Centang hanya bila evakuasi memang diperintahkan."}
                    </small>
                  </span>
                </label>
                <button type="submit" className="admin-btn is-active" disabled={creatingAlert}>
                  {creatingAlert ? "Mengirim..." : alertSoundSirens ? "Kirim Smart Alert + Sirene" : "Kirim Smart Alert"}
                </button>
              </form>
              <div className="admin-alerts-list">
                {adminAlerts.length === 0 && (
                  <p className="admin-meta-note">Belum ada Smart Alert dalam cakupan wilayah Anda.</p>
                )}
                {adminAlerts.slice(0, 8).map((al) => (
                  <div key={al.id} className="admin-device-item">
                    <div>
                      <strong>
                        <span className="alert-source-chip">{al.source_type === "VEN" ? "Letusan (VEN) otomatis" : al.source_type === "MANUAL_ADMIN" ? "Manual petugas" : al.source_type === "STATUS_CHANGE" ? "Perubahan status" : al.source_type}
                        {al.mode === "SIMULATION" ? " • Latihan" : ""}</span>{" "}
                        {al.title}
                      </strong>
                      <div className="admin-meta-note">
                        {al.volcano_name} (Level {LEVEL_META[al.level]?.roman || al.level}) • {al.target_area}
                        {typeof al.target_radius_km === "number" ? ` • radius ${Math.round(al.target_radius_km)} km` : ""} • {formatWib(al.issued_at)}
                      </div>
                      <div className="admin-meta-note">
                        Aman {al.ack_safe ?? 0} • Menuju pos {al.ack_evacuating ?? 0} • <strong style={{ color: "#FCA5A5" }}>Butuh bantuan {al.ack_need_help ?? 0}</strong>
                      </div>
                    </div>
                    <span className="ack-ratio-pill">
                      {al.target_recipients > 0 ? `${al.ack_ratio_pct}%` : `${al.ack_count} konfirmasi`}
                    </span>
                  </div>
                ))}
              </div>
            </section>

                  </>
                )}
                {adminSection === "warga" && (
                  <>
            <section className="admin-card admin-wide-card" aria-label="Kondisi dan lokasi warga yang sudah konfirmasi">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Kondisi & Lokasi Warga</h2>
                  <p className="admin-card-sub">
                    Rekap konfirmasi warga dari Smart Alert dalam cakupan Anda. Titik lokasi dibulatkan ±100 m.
                    Sumber: tombol konfirmasi warga di aplikasi Magnovac.
                  </p>
                </div>
                <span className="admin-badge-pill">{scopeLabel}</span>
              </div>
              <div className="admin-kpi-grid">
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Total konfirmasi</span>
                  <strong className="admin-kpi-val">{adminOverview?.ack_summary.total ?? 0}</strong>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Aman</span>
                  <strong className="admin-kpi-val" style={{ color: "#86EFAC" }}>{adminOverview?.ack_summary.aman ?? 0}</strong>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Menuju pos evakuasi</span>
                  <strong className="admin-kpi-val" style={{ color: "#FDBA74" }}>{adminOverview?.ack_summary.siaga_evakuasi ?? 0}</strong>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Butuh bantuan</span>
                  <strong className="admin-kpi-val" style={{ color: "#FCA5A5" }}>{adminOverview?.ack_summary.butuh_bantuan ?? 0}</strong>
                </div>
              </div>

              {citizenPins.length > 0 ? (
                <div className="admin-citizen-map">
                  <OsmImpactRadarMap
                    userCoords={userCoords}
                    volcanoes={displayedVolcanoes.length > 0 ? displayedVolcanoes : [geoInfo.closestFallback]}
                    selectedId={selectedEval.volcano.id}
                    merapiLevel={data.current_state.confirmed_level}
                    focusedLevel={confirmedLevel}
                    windDeg={viewWindDeg}
                    onSelectVolcano={setSelectedVolcanoId}
                    heightPx={320}
                    citizenPins={citizenPins}
                    hideUserPin
                  />
                </div>
              ) : (
                <p className="admin-meta-note">Belum ada konfirmasi warga yang menyertakan lokasi.</p>
              )}

              {(adminOverview?.need_help.length ?? 0) > 0 && (
                <div className="need-help-list">
                  <h3 className="admin-label">Prioritas: warga butuh bantuan ({adminOverview?.need_help.length})</h3>
                  {adminOverview?.need_help.slice(0, 12).map((r) => (
                    <div key={r.id} className="admin-device-item need-help-item">
                      <div>
                        <strong>{r.recipient_name}</strong> — {r.area_label}
                        <div className="admin-meta-note">
                          {r.volcano_name || r.volcano_code} • {formatWib(r.acknowledged_at)}
                          {typeof r.distance_to_volcano_km === "number" ? ` • ±${r.distance_to_volcano_km} km dari puncak` : ""}
                          {typeof r.lat === "number" && typeof r.lon === "number" ? ` • ${r.lat.toFixed(3)}, ${r.lon.toFixed(3)}` : ""}
                        </div>
                        {r.notes && <div className="admin-meta-note">Catatan: {r.notes}</div>}
                      </div>
                      <span className="task-status-badge task-status-badge--belum">Butuh bantuan</span>
                    </div>
                  ))}
                </div>
              )}

              {(adminOverview?.recent_acks.length ?? 0) > 0 && (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Warga</th>
                        <th scope="col">Wilayah</th>
                        <th scope="col">Kondisi</th>
                        <th scope="col">Jarak ke puncak</th>
                        <th scope="col">Waktu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminOverview?.recent_acks.slice(0, 15).map((r) => (
                        <tr key={r.id}>
                          <td data-label="Warga">{r.recipient_name}</td>
                          <td data-label="Wilayah">{r.area_label} ({r.volcano_code})</td>
                          <td data-label="Kondisi">{ACK_STATUS_LABEL[r.condition_status] || r.condition_status}</td>
                          <td data-label="Jarak ke puncak">
                            {typeof r.distance_to_volcano_km === "number" ? `±${r.distance_to_volcano_km} km` : "—"}
                          </td>
                          <td data-label="Waktu">{formatWib(r.acknowledged_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

                  </>
                )}
                {adminSection === "korban" && (
                  <>
            <section className="admin-card admin-wide-card" aria-label="Laporan korban dan pengungsi">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Laporan Korban, Pengungsi & Warga Selamat</h2>
                  <p className="admin-card-sub">
                    Diisi petugas dari laporan lapangan (BPBD, posko, kepala dusun). Angka hanya dihitung resmi setelah
                    diverifikasi. MAGMA/PVMBG tidak menerbitkan data korban.
                  </p>
                </div>
              </div>
              <div className="admin-kpi-grid">
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Meninggal (terverifikasi)</span>
                  <strong className="admin-kpi-val">{incidentTotalsVerified.deaths}</strong>
                  <span className="admin-meta-note">Semua laporan: {incidentTotalsAll.deaths}</span>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Hilang</span>
                  <strong className="admin-kpi-val">{incidentTotalsVerified.missing}</strong>
                  <span className="admin-meta-note">Semua laporan: {incidentTotalsAll.missing}</span>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Luka-luka</span>
                  <strong className="admin-kpi-val">{incidentTotalsVerified.injured}</strong>
                  <span className="admin-meta-note">Semua laporan: {incidentTotalsAll.injured}</span>
                </div>
                <div className="admin-kpi-box">
                  <span className="admin-kpi-label">Mengungsi / selamat</span>
                  <strong className="admin-kpi-val">
                    {incidentTotalsVerified.evacuated} / {incidentTotalsVerified.safe_count}
                  </strong>
                  <span className="admin-meta-note">
                    Semua laporan: {incidentTotalsAll.evacuated} / {incidentTotalsAll.safe_count}
                  </span>
                </div>
              </div>

              <form className="admin-add-post-form incident-form" onSubmit={(e) => void handleCreateIncidentSubmit(e)}>
                <select
                  aria-label="Gunung api terkait laporan"
                  className="admin-select"
                  value={effectiveIncCode}
                  onChange={(e) => setIncVolcanoCode(e.target.value)}
                >
                  {incidentCodeOptions.map((v) => (
                    <option key={v.id} value={MAGMA_CODE_BY_ID[v.id]}>
                      {v.name} ({MAGMA_CODE_BY_ID[v.id]})
                    </option>
                  ))}
                </select>
                <input type="text" className="admin-input" aria-label="Dusun atau desa" value={incArea} onChange={(e) => setIncArea(e.target.value)} placeholder="Dusun / desa (mis. Dsn. Kalitengah Lor)" />
                <label className="incident-num"><span>Meninggal</span><input type="number" min={0} className="admin-input" value={incDeaths} onChange={(e) => setIncDeaths(e.target.value)} /></label>
                <label className="incident-num"><span>Hilang</span><input type="number" min={0} className="admin-input" value={incMissing} onChange={(e) => setIncMissing(e.target.value)} /></label>
                <label className="incident-num"><span>Luka</span><input type="number" min={0} className="admin-input" value={incInjured} onChange={(e) => setIncInjured(e.target.value)} /></label>
                <label className="incident-num"><span>Mengungsi</span><input type="number" min={0} className="admin-input" value={incEvacuated} onChange={(e) => setIncEvacuated(e.target.value)} /></label>
                <label className="incident-num"><span>Selamat / aman</span><input type="number" min={0} className="admin-input" value={incSafe} onChange={(e) => setIncSafe(e.target.value)} /></label>
                <input type="text" className="admin-input" aria-label="Lokasi pengungsian" value={incShelter} onChange={(e) => setIncShelter(e.target.value)} placeholder="Lokasi pengungsian (opsional)" />
                <input type="text" className="admin-input" aria-label="Sumber laporan" value={incSource} onChange={(e) => setIncSource(e.target.value)} placeholder="Sumber laporan (wajib), mis. Pusdalops BPBD Sleman" />
                <input type="text" className="admin-input" aria-label="Catatan laporan" value={incNotes} onChange={(e) => setIncNotes(e.target.value)} placeholder="Catatan (opsional)" />
                <button type="submit" className="admin-btn is-active" disabled={savingIncident}>
                  {savingIncident ? "Menyimpan..." : "Simpan Laporan Lapangan"}
                </button>
              </form>

              <div className="admin-alerts-list">
                {incidentReports.length === 0 && (
                  <p className="admin-meta-note">Belum ada laporan lapangan dalam cakupan Anda.</p>
                )}
                {incidentReports.slice(0, 12).map((r) => (
                  <div key={r.id} className="admin-device-item">
                    <div>
                      <strong>{r.area_label} ({r.volcano_code})</strong>
                      <div className="admin-meta-note">
                        Meninggal {r.deaths} • Hilang {r.missing} • Luka {r.injured} • Mengungsi {r.evacuated} • Selamat {r.safe_count}
                        {r.shelter_name ? ` • Pengungsian: ${r.shelter_name}` : ""}
                      </div>
                      <div className="admin-meta-note">
                        Sumber: {r.source_note} • Dilaporkan {r.reported_by} • {formatWib(r.updated_at)}
                      </div>
                      {r.notes && <div className="admin-meta-note">Catatan: {r.notes}</div>}
                    </div>
                    <div className="incident-actions">
                      <button
                        type="button"
                        className={`task-status-badge task-status-badge-btn ${r.verification === "TERVERIFIKASI" ? "task-status-badge--selesai" : "task-status-badge--proses"}`}
                        onClick={() =>
                          void onUpdateIncidentVerification(
                            r.id,
                            r.verification === "TERVERIFIKASI" ? "BELUM_TERVERIFIKASI" : "TERVERIFIKASI"
                          )
                        }
                        disabled={!isNationalOfficer}
                        title={
                          isNationalOfficer
                            ? "Ketuk untuk mengubah status verifikasi"
                            : "Verifikasi ditetapkan oleh Admin Pusat Nasional"
                        }
                      >
                        {r.verification === "TERVERIFIKASI" ? "✓ Terverifikasi" : "Belum terverifikasi"}
                      </button>
                      <button type="button" className="admin-btn admin-btn--danger" onClick={() => void onDeleteIncidentReport(r.id)}>
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

                  </>
                )}
                {adminSection === "tugas" && (
                  <>
            <section className="admin-card admin-wide-card" aria-label="Pelacak Tugas Mitigasi Posko">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Pelacak Tugas Mitigasi ({taskSummary.total})</h2>
                  <p className="admin-card-sub">
                    Koordinasi logistik, pembersihan jalur, dan kesiapan shelter oleh tim lapangan.
                  </p>
                </div>
              </div>
              <form className="admin-add-post-form" onSubmit={(e) => void handleCreateTaskSubmit(e)}>
                <input
                  type="text"
                  aria-label="Nama tugas mitigasi"
                  className="admin-input"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Tugas baru (mis. Siapkan stok masker N95 Kemalang)"
                />
                <input
                  type="text"
                  aria-label="Penanggung jawab tugas"
                  className="admin-input"
                  value={newTaskAssignee}
                  onChange={(e) => setNewTaskAssignee(e.target.value)}
                  placeholder="Penanggung jawab"
                />
                <input
                  type="text"
                  aria-label="Area target tugas"
                  className="admin-input"
                  value={newTaskArea}
                  onChange={(e) => setNewTaskArea(e.target.value)}
                  placeholder="Area target"
                />
                <select
                  aria-label="Prioritas tugas mitigasi"
                  className="admin-select"
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as "TINGGI" | "SEDANG" | "RENDAH")}
                >
                  <option value="TINGGI">Prioritas Tinggi</option>
                  <option value="SEDANG">Prioritas Sedang</option>
                  <option value="RENDAH">Prioritas Rendah</option>
                </select>
                <button type="submit" className="admin-btn is-active" disabled={creatingTask}>
                  {creatingTask ? "Menyimpan..." : "+ Tambah Tugas"}
                </button>
              </form>
              <div className="admin-tasks-list">
                {tasks.map((tk) => (
                  <div key={tk.id} className="mitigation-task-row">
                    <div>
                      <strong>{tk.title}</strong>
                      <div className="admin-meta-note">
                        {tk.assignee} • {tk.target_area} • Prioritas {tk.priority}
                      </div>
                    </div>
                    <div className="mitigation-task-actions">
                      <select
                        aria-label={`Status tugas ${tk.title}`}
                        className={`task-status-badge task-status-badge--${tk.status.toLowerCase()}`}
                        value={tk.status}
                        onChange={(e) =>
                          void onUpdateTaskStatus(tk.id, e.target.value as "BELUM" | "PROSES" | "SELESAI")
                        }
                      >
                        <option value="BELUM">BELUM</option>
                        <option value="PROSES">PROSES</option>
                        <option value="SELESAI">SELESAI</option>
                      </select>
                      <button
                        type="button"
                        className="admin-del-btn"
                        onClick={() => void onDeleteTask(tk.id)}
                        aria-label={`Hapus tugas ${tk.title}`}
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
            {/* Panel 1 Admin: Sumber Data & Engine Simulasi Anti-Flapping */}
                  </>
                )}
                {adminSection === "pemantauan" && (
                  <>
            {isNationalOfficer && (adminOverview?.elevated_volcanoes.length ?? 0) > 0 && (
              <section className="admin-card admin-wide-card" aria-label="Gunung api berstatus di atas normal">
                <div className="admin-card-header">
                  <div>
                    <h2 className="admin-card-title">Gunung Api di Atas Normal ({adminOverview?.elevated_volcanoes.length})</h2>
                    <p className="admin-card-sub">
                      Rekap status resmi seluruh Indonesia dari MAGMA <code>/api/v2/volcano/list/status-date</code>.
                    </p>
                  </div>
                </div>
                <div className="elevated-volcano-grid">
                  {adminOverview?.elevated_volcanoes
                    .slice()
                    .sort((a, b) => b.level - a.level)
                    .map((v) => {
                      const m = LEVEL_META[v.level] || LEVEL_META[1];
                      return (
                        <div key={v.normalized} className="elevated-volcano-chip" style={{ borderColor: m.accentHex }}>
                          <LevelShapeIcon level={v.level} size={14} />
                          <strong>{v.name}</strong>
                          <span style={{ color: m.accentHex }}>Level {m.roman} ({m.name})</span>
                          {v.date && <span className="admin-meta-note">sejak {v.date}</span>}
                        </div>
                      );
                    })}
                </div>
                <p className="magma-attrib-note">Sumber: MAGMA Indonesia, PVMBG</p>
              </section>
            )}

            <div className="admin-wide-card admin-national-wrap">{nationalPanel}</div>

                  </>
                )}
                {adminSection === "evakuasi" && (
                  <>
            <section className="admin-card admin-posts-card" aria-label="Kelola Pos Evakuasi dan Titik Kumpul">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Pos Evakuasi & Titik Kumpul</h2>
                  <p className="admin-card-sub">
                    <strong>{data.parameter_set.evacuation_posts.length} pos evakuasi</strong> aktif ditampilkan pada Peta KRB & Rute Evakuasi.
                  </p>
                </div>
              </div>

              <form className="admin-add-post-form" onSubmit={(e) => void handleSubmitAddPost(e)} aria-label="Form tambah pos evakuasi">
                <input
                  type="text"
                  aria-label="Nama pos evakuasi baru"
                  className="admin-input"
                  value={newPostName}
                  onChange={(e) => setNewPostName(e.target.value)}
                  placeholder="Nama pos (mis. Pos Kemalang Klaten)"
                />
                <input
                  type="text"
                  aria-label="Rute evakuasi menuju pos"
                  className="admin-input"
                  value={newPostRoute}
                  onChange={(e) => setNewPostRoute(e.target.value)}
                  placeholder="Rute aman (mis. Jl. Kemalang ke selatan)"
                />
                <input
                  type="number"
                  step="0.1"
                  aria-label="Jarak pos evakuasi dalam km"
                  className="admin-input"
                  value={newPostDist}
                  onChange={(e) => setNewPostDist(e.target.value)}
                  placeholder="Jarak (km)"
                />
                <input
                  type="number"
                  aria-label="Kapasitas warga pos evakuasi"
                  className="admin-input"
                  value={newPostCapacity}
                  onChange={(e) => setNewPostCapacity(e.target.value)}
                  placeholder="Kapasitas"
                />
                <button type="submit" className="admin-btn is-active" disabled={addingPost}>
                  {addingPost ? "Menyimpan..." : "+ Tambah pos"}
                </button>
              </form>

              <div className="admin-device-list">
                {data.parameter_set.evacuation_posts.map((post) => (
                  <div key={post.name} className="admin-device-item">
                    <div>
                      <strong>{post.name}</strong>
                      <div className="admin-meta-note">
                        {post.distance_km} km • Kapasitas {post.capacity} jiwa • {post.route}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-del-btn"
                      onClick={() => void onDeleteEvacuationPost(post.name)}
                      aria-label={`Hapus pos ${post.name}`}
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Panel 4 Admin: Saran Zona Berlindung & Area Aman */}
            <section className="admin-card admin-posts-card" aria-label="Kelola Saran Zona Berlindung">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Saran Zona Berlindung & Area Aman</h2>
                  <p className="admin-card-sub">
                    <strong>{(data.parameter_set.shelter_zones || []).length} saran zona berlindung</strong> aktif ditampilkan di tab Peta KRB Warga.
                  </p>
                </div>
              </div>

              <form className="admin-add-post-form" onSubmit={(e) => void handleSubmitAddShelter(e)} aria-label="Form tambah saran zona berlindung">
                <input
                  type="text"
                  aria-label="Nama saran zona berlindung"
                  className="admin-input"
                  value={newShelterName}
                  onChange={(e) => setNewShelterName(e.target.value)}
                  placeholder="Nama zona (mis. Zona Aman Luar KRB > 8 km)"
                />
                <input
                  type="text"
                  aria-label="Catatan saran zona berlindung"
                  className="admin-input"
                  value={newShelterNotes}
                  onChange={(e) => setNewShelterNotes(e.target.value)}
                  placeholder="Catatan aman (mis. Area tertutup bebas abu)"
                />
                <input
                  type="text"
                  aria-label="Sektor zona berlindung"
                  className="admin-input"
                  value={newShelterSector}
                  onChange={(e) => setNewShelterSector(e.target.value)}
                  placeholder="Sektor (mis. Selatan)"
                />
                <input
                  type="number"
                  step="0.5"
                  aria-label="Jarak minimum aman dalam km"
                  className="admin-input"
                  value={newShelterDist}
                  onChange={(e) => setNewShelterDist(e.target.value)}
                  placeholder="Min km"
                />
                <button type="submit" className="admin-btn is-active" disabled={addingShelter}>
                  {addingShelter ? "Menyimpan..." : "+ Tambah saran"}
                </button>
              </form>

              <div className="admin-device-list">
                {(data.parameter_set.shelter_zones || []).map((sz) => (
                  <div key={sz.name} className="admin-device-item">
                    <div>
                      <strong>{sz.name}</strong>
                      <div className="admin-meta-note">
                        {sz.sector} • &gt; {sz.min_distance_km} km • {sz.notes}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-del-btn"
                      onClick={() => void onDeleteShelterZone(sz.name)}
                      aria-label={`Hapus zona ${sz.name}`}
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            </section>
                  </>
                )}
                {adminSection === "perangkat" && (
                  <>
            <section className="admin-card" aria-label="Node IoT Dusun dan Uji Notifikasi MQTT">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Node Sirene IoT Dusun (MQTT)</h2>
                  <p className="admin-card-sub">
                    <strong>{onlineDevices} dari {data.devices.length} perangkat dusun aktif</strong> • Broker MQTT:{" "}
                    {data.mqtt_connected ? "Terhubung (QoS 1 + LWT)" : "Offline / Cadangan Lokal"}
                  </p>
                  <p className="admin-card-sub">
                    Simulasi Wokwi (<a href="https://wokwi.com/projects/483255877333465089" target="_blank" rel="noreferrer">buka proyek</a>) saat ini hanya untuk <strong>Gunung Merapi</strong> (perangkat <code>esp32-dusun-01</code>).
                  </p>
                </div>
                <button type="button" className="admin-btn is-active" onClick={handleTriggerIot}>
                  Uji notifikasi
                </button>
              </div>

              <form className="admin-add-device-form" onSubmit={(e) => void handleSubmitAddDevice(e)} aria-label="Form tambah perangkat dusun">
                <input
                  type="text"
                  aria-label="ID perangkat dusun baru"
                  className="admin-input"
                  value={newDeviceId}
                  onChange={(e) => setNewDeviceId(e.target.value)}
                  placeholder="ID perangkat (mis. esp32-kemalang-01)"
                />
                <input
                  type="text"
                  aria-label="Lokasi dusun perangkat"
                  className="admin-input"
                  value={newDeviceLocation}
                  onChange={(e) => setNewDeviceLocation(e.target.value)}
                  placeholder="Lokasi dusun (mis. Tegalmulyo, Klaten)"
                />
                <button type="submit" className="admin-btn is-active" disabled={addingDevice}>
                  {addingDevice ? "Menyimpan..." : "+ Tambah perangkat"}
                </button>
              </form>

              <div className="admin-device-list">
                {data.devices.map((d) => (
                  <div key={d.device_id} className="admin-device-item">
                    <div>
                      <strong>{d.device_id}</strong>
                      <div className="admin-meta-note">{d.location_label}</div>
                    </div>
                    <div className="admin-row-actions">
                      <span className={`device-badge ${d.status === "ONLINE" ? "is-online" : ""}`}>
                        {d.status}
                      </span>
                      <button
                        type="button"
                        className="admin-del-btn"
                        onClick={() => void onDeleteDevice(d.device_id)}
                        aria-label={`Hapus perangkat ${d.device_id}`}
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="admin-label" style={{ marginTop: "12px" }}>
                Log Event Rule Engine Terbaru
              </h3>
              <div className="admin-event-list">
                {data.events.slice(0, 3).map((ev) => (
                  <div key={ev.event_id} className="admin-event-row">
                    <span>
                      [{ev.mode}] Level {ev.level} — {ev.pattern}
                    </span>
                    <span className="admin-meta-note">{ev.urgency}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* Panel 3 Admin: Kelola Pos Evakuasi & Titik Kumpul */}
                  </>
                )}
                {adminSection === "petugas" && isNationalOfficer && (
                  <>
            <section className="admin-card admin-wide-card" aria-label="Kelola akun petugas">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Tambah Petugas</h2>
                  <p className="admin-card-sub">
                    Petugas wilayah hanya melihat dan mengurus gunung sesuai cakupannya. Sandi hanya disimpan dalam bentuk
                    hash PBKDF2 sehingga tidak bisa dilihat lagi — berikan langsung ke petugas yang bersangkutan.
                  </p>
                </div>
              </div>
              <form className="officer-form" onSubmit={(e) => void handleCreateOfficerSubmit(e)}>
                <label className="officer-field">
                  <span>Nama tampilan</span>
                  <input className="admin-input" value={offName} onChange={(e) => setOffName(e.target.value)} placeholder="mis. Posko Kemalang — Pak Budi" maxLength={80} />
                </label>
                <label className="officer-field">
                  <span>Username</span>
                  <input className="admin-input" value={offUser} onChange={(e) => setOffUser(e.target.value.toLowerCase())} placeholder="mis. posko-kemalang" autoComplete="off" maxLength={40} />
                </label>
                <label className="officer-field">
                  <span>Cakupan wilayah</span>
                  <select className="admin-select" value={offScope} onChange={(e) => setOffScope(e.target.value)}>
                    {SCOPE_LABELS.map(([code, name]) => (
                      <option key={code} value={code}>
                        {code === "NASIONAL" ? name : `${name} (${code})`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="officer-field">
                  <span>Kata sandi awal</span>
                  <div className="officer-pass-row">
                    <input className="admin-input" value={offPass} onChange={(e) => setOffPass(e.target.value)} placeholder="minimal 8 karakter" autoComplete="new-password" />
                    <button type="button" className="admin-btn" onClick={generatePassword}>
                      Buat sandi acak
                    </button>
                  </div>
                </label>
                <button type="submit" className="admin-btn is-active officer-submit" disabled={savingOfficer}>
                  {savingOfficer ? "Menyimpan..." : "+ Tambah Petugas"}
                </button>
              </form>
            </section>

            <section className="admin-card admin-wide-card" aria-label="Daftar akun petugas">
              <div className="admin-card-header">
                <h2 className="admin-card-title">Semua Petugas ({officers.length})</h2>
              </div>
              <div className="officer-list">
                {officers.map((o) => (
                  <div key={`${o.source}-${o.username}`} className={`officer-row ${o.active ? "" : "is-inactive"}`}>
                    <span className="officer-avatar" aria-hidden="true">
                      {(o.display_name || o.username).slice(0, 1).toUpperCase()}
                    </span>
                    <div className="officer-info">
                      <strong>{o.display_name || o.username}</strong>
                      <span className="admin-meta-note">
                        @{o.username} • {o.scope === "NASIONAL" ? "Admin Pusat Nasional" : `Posko ${SCOPE_NAME[o.scope] || o.scope} (${o.scope})`} •{" "}
                        {o.source === "ENV" ? "dari berkas .env" : `dibuat ${o.created_at ? formatWib(o.created_at) : ""}`}
                        {o.active ? "" : " • NONAKTIF"}
                      </span>
                      {resetFor === o.username && (
                        <div className="officer-pass-row" style={{ marginTop: "6px" }}>
                          <input className="admin-input" value={resetPass} onChange={(e) => setResetPass(e.target.value)} placeholder="Sandi baru (min. 8)" autoComplete="new-password" />
                          <button
                            type="button"
                            className="admin-btn is-active"
                            onClick={async () => {
                              if (resetPass.length < 8) {
                                onNotify("Sandi baru minimal 8 karakter.");
                                return;
                              }
                              if (await onUpdateOfficer(o.username, { password: resetPass })) {
                                setResetFor(null);
                                setResetPass("");
                              }
                            }}
                          >
                            Simpan
                          </button>
                          <button type="button" className="admin-btn" onClick={() => setResetFor(null)}>
                            Batal
                          </button>
                        </div>
                      )}
                    </div>
                    {o.source === "DASBOR" ? (
                      <div className="officer-actions">
                        <button type="button" className="admin-btn" onClick={() => void onUpdateOfficer(o.username, { active: !o.active })}>
                          {o.active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button type="button" className="admin-btn" onClick={() => { setResetFor(o.username); setResetPass(""); }}>
                          Ganti sandi
                        </button>
                        {confirmDeleteOfficer === o.username ? (
                          <button
                            type="button"
                            className="admin-btn admin-btn--danger"
                            onClick={() => {
                              setConfirmDeleteOfficer(null);
                              void onDeleteOfficer(o.username);
                            }}
                          >
                            Yakin hapus?
                          </button>
                        ) : (
                          <button type="button" className="admin-btn admin-btn--danger" onClick={() => setConfirmDeleteOfficer(o.username)}>
                            Hapus
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="officer-env-tag" title="Akun dari berkas .env hanya bisa diubah lewat berkas tersebut">
                        Terkunci (.env)
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
                  </>
                )}
                {adminSection === "data" && isNationalOfficer && (
                  <>
            <section className="admin-card" aria-label="Kendali sumber data dan mesin replay">
              <div className="admin-card-header">
                <div>
                  <h2 className="admin-card-title">Sumber Data & Replay Simulasi</h2>
                  <p className="admin-card-sub">
                    Status saat ini: <strong>{data.current_state.volcano_name} — {activeMeta.name} (Level {activeMeta.roman})</strong> • {lastUpdatedText}
                  </p>
                </div>
                <span className={`mode-status-pill ${isSim ? "mode-status-pill--sim" : "mode-status-pill--live"}`}>
                  <span className="mode-pill-dot" aria-hidden="true" />
                  <span>{isSim ? "SIMULATION" : "LIVE PVMBG"}</span>
                </span>
              </div>

              <div className="admin-btn-row" role="group" aria-label="Pilih sumber data">
                <button
                  type="button"
                  className={`admin-btn ${isSim ? "is-active" : ""}`}
                  onClick={() => onModeChange("SIMULATION")}
                >
                  Simulasi
                </button>
                <button
                  type="button"
                  className={`admin-btn ${!isSim ? "is-active" : ""}`}
                  onClick={() => onModeChange("LIVE")}
                >
                  Live PVMBG
                </button>
              </div>

              {isSim ? (
                <div className="admin-replay-box">
                  <label htmlFor="admin-scenario-select" className="admin-label">
                    Skenario Uji Coba
                  </label>
                  <select
                    id="admin-scenario-select"
                    className="admin-select"
                    value={data.replay.scenario_id}
                    onChange={(e) => void onReplayControl("load", e.target.value)}
                  >
                    {scenarios.map((sc) => (
                      <option key={sc.scenario_id} value={sc.scenario_id}>
                        {sc.title}
                      </option>
                    ))}
                  </select>

                  <div className="admin-btn-row">
                    <button
                      type="button"
                      className="admin-btn is-active"
                      onClick={() => void onReplayControl(data.replay.playing ? "pause" : "play")}
                    >
                      {data.replay.playing ? "Jeda skenario" : "Putar skenario"}
                    </button>
                    <button type="button" className="admin-btn" onClick={() => void onReplayControl("step")}>
                      Langkah berikutnya
                    </button>
                    <button type="button" className="admin-btn" onClick={() => void onReplayControl("reset")}>
                      Ulang dari awal
                    </button>
                  </div>

                  <p className="admin-meta-note">
                    Progres: Langkah {data.replay.current_step} / {data.replay.total_steps} — {data.replay.current_step_label}
                  </p>
                </div>
              ) : (
                <div className="admin-replay-box">
                  <p className="admin-meta-note">
                    {data.current_state.is_stale
                      ? `Peringatan: Data terakhir diperbarui ${data.current_state.stale_minutes} menit lalu. Sistem menahan alarm palsu.`
                      : "Terhubung ke portal laporan PVMBG (MAGMA Indonesia)."}
                  </p>
                  <button
                    type="button"
                    className="admin-btn is-active"
                    onClick={() => void onManualLivePoll()}
                  >
                    Periksa laporan terbaru sekarang
                  </button>
                </div>
              )}
            </section>

            {/* Panel 2 Admin: Jaringan Node ESP32 IoT, Tambah Perangkat, & Uji Sirine */}
                  </>
                )}
              </div>
            </div>
          </div>
          )}
        </section>
      )}

      {/* ====================================================================
          HALAMAN 4-6: EVAKUASI / EDUKASI / GAMIFIKASI (Halaman Mandiri Warga)
         ==================================================================== */}
      {(activePage === "evakuasi" || activePage === "edukasi" || activePage === "gamifikasi") && (
        <section
          key={`page-${activePage}`}
          className="app-screen screen-subpage page-transition-stage"
          aria-label={`Halaman ${activePage}`}
        >
          <header className="detail-topbar">
            <div className="detail-topbar-left">
              <button
                type="button"
                className="detail-back-btn"
                onClick={() => onNavigatePage("explorer")}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Beranda</span>
              </button>
              <button
                type="button"
                className="detail-menu-chip"
                onClick={() => setOpenDrawer("menu")}
              >
                Menu
              </button>
            </div>

            <nav className="detail-subtabs" aria-label="Navigasi antar halaman">
              {userPageLinks.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`detail-subtab ${activePage === p.id ? "is-active" : ""}`}
                  aria-current={activePage === p.id ? "page" : undefined}
                  onClick={() => onNavigatePage(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </nav>

            <div className="detail-topbar-right">
              <span className="role-quick-chip" style={{ cursor: "default", color: "#132B57", background: "#EEF3FB", borderColor: "#CBD5E1" }}>
                📍 {userCoords.label.split("(")[0].trim()}
              </span>
            </div>
          </header>

          <div className="subpage-content-wrap">
            <div className={`level-ribbon level-ribbon--${confirmedLevel}`} role="region" aria-label="Status gunung aktif">
              <div className="level-ribbon__lead">
                <LevelShapeIcon level={confirmedLevel} size={30} />
                <span className="level-ribbon__sentence">
                  {viewVolcanoName} — {activeMeta.name} (Level {activeMeta.roman}) • {isSim ? "Mode Simulasi" : "Live PVMBG"}
                </span>
              </div>
              <SpeakButton text={citizenSummary} label="Dengarkan status" />
            </div>

            {!content ? (
              <div className="panel">
                <p className="prose-block">Memuat materi halaman...</p>
              </div>
            ) : (
              <>
                {activePage === "evakuasi" && (
                  <BlockEvakuasi
                    content={content}
                    parameterSet={data.parameter_set}
                    volcanoName={viewVolcanoName}
                    localizedPosts={localizedPlan.posts}
                    onNotify={onNotify}
                  />
                )}
                {activePage === "evakuasi" && (
                  <FamilyPlanCard
                    volcanoName={viewVolcanoName}
                    level={confirmedLevel}
                    levelText={`${activeMeta.name} (Level ${activeMeta.roman})`}
                    riskHeadline={
                      dangerText
                        ? dangerText.headline
                        : `Rumah Anda sekitar ${selectedEval.distanceKm.toFixed(1)} km dari puncak. Zona bahaya resmi belum tersedia untuk gunung ini.`
                    }
                    isSimulation={isSim}
                    nearestPost={localizedPlan.posts[0]?.name}
                    onNotify={onNotify}
                  />
                )}
                {activePage === "edukasi" && (
                  <BlockEdukasi
                    content={content}
                    focusAgri={focusAgri}
                    onToggleAgri={onToggleAgri}
                  />
                )}
                {activePage === "gamifikasi" && (
                  <BlockGamifikasi questions={content.kuis || []} onNotify={onNotify} />
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* ====================================================================
          SLIDE-OVER DRAWERS HALUS (Buka & Tutup Smooth CSS Transitions)
         ==================================================================== */}
      <div
        className={`drawer-backdrop ${openDrawer ? "is-open" : ""}`}
        onClick={() => setOpenDrawer(null)}
        aria-hidden="true"
      />

      {/* 1. Menu Drawer Kiri */}
      <aside
        className={`app-drawer ${openDrawer === "menu" ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Menu navigasi, peran tampilan, dan koordinat"
        aria-hidden={openDrawer !== "menu"}
      >
          <div className="sheet-header">
            <h2 className="sheet-title">Menu & Lokasi</h2>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={() => setOpenDrawer(null)}
              aria-label="Tutup menu"
            >
              ✕
            </button>
          </div>

          <div className="drawer-section">
            <span className="sheet-field-label">Pilih Peran Tampilan</span>
            <div className="drawer-segmented">
              <button
                type="button"
                className={`drawer-seg-btn ${roleView === "user" ? "is-active" : ""}`}
                onClick={() => {
                  handleSwitchRole("user");
                  setOpenDrawer(null);
                }}
              >
                Mode Warga
              </button>
              <button
                type="button"
                className={`drawer-seg-btn ${roleView === "admin" ? "is-active" : ""}`}
                onClick={() => {
                  handleSwitchRole("admin");
                  setOpenDrawer(null);
                }}
              >
                Dasbor Admin
              </button>
            </div>
          </div>

          <div className="drawer-section">
            <span className="sheet-field-label">Pindah Halaman</span>
            <div className="drawer-nav-grid">
              {allNavLinks.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`drawer-nav-btn ${activePage === p.id ? "is-active" : ""}`}
                  onClick={() => {
                    onNavigatePage(p.id);
                    setOpenDrawer(null);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {!(window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() && (
            <div className="drawer-section">
              <span className="sheet-field-label">Aplikasi Android</span>
              <a className="drawer-primary-btn drawer-apk-link" href="/magnovac.apk" download="Magnovac.apk">
                Unduh aplikasi Android (APK)
              </a>
              <p className="sheet-note">Pasang di HP Android 6 ke atas; izinkan &quot;instal dari sumber tidak dikenal&quot;.</p>
            </div>
          )}

          <div className="drawer-section">
            <span className="sheet-field-label">Koordinat Pengguna & Gunung Terdekat</span>
            <p className="sheet-note">
              Terdekat: <strong>{geoInfo.nearestName}</strong> • Fokus aktif: <strong>{viewVolcanoName}</strong> (±{viewDistanceKm.toFixed(1)} km sisi {selectedEval?.bearingFromVolcano || geoInfo.bearingFromMerapi}).
            </p>
            <button
              type="button"
              className="drawer-primary-btn"
              onClick={handleUseBrowserGps}
              disabled={locatingGps}
            >
              {locatingGps ? "Membaca GPS..." : "Gunakan GPS Lokasi Saya"}
            </button>

            <button
              type="button"
              className={`drawer-notif-btn ${notifPermission === "granted" ? "is-on" : ""}`}
              onClick={() => void requestNotificationPermission()}
              disabled={notifPermission === "granted" || notifPermission === "unsupported"}
            >
              {notifPermission === "granted"
                ? "🔔 Notifikasi peringatan darurat aktif"
                : notifPermission === "unsupported"
                  ? "Browser ini belum mendukung notifikasi"
                  : notifPermission === "denied"
                    ? "🔕 Notifikasi diblokir — buka pengaturan situs"
                    : "🔔 Aktifkan notifikasi peringatan darurat"}
            </button>

            <select
              aria-label="Pilih wilayah contoh koordinat"
              className="drawer-select"
              value=""
              onChange={(e) => {
                const found = PRESET_USER_LOCATIONS.find((loc) => loc.label === e.target.value);
                if (found) {
                  setGpsDenied(false);
                  setShowFallbackVolcano(false);
                  setManualLat(String(found.lat));
                  setManualLon(String(found.lon));
                  onUserCoordsChange(found);
                  onNotify(`Lokasi disetel ke ${found.label}`);
                }
              }}
            >
              <option value="">-- Pilih wilayah contoh koordinat --</option>
              {PRESET_USER_LOCATIONS.map((loc) => (
                <option key={loc.label} value={loc.label}>
                  {loc.label}
                </option>
              ))}
            </select>

            <div className="coord-input-row">
              <input
                type="text"
                aria-label="Latitude pengguna"
                className="drawer-input"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                placeholder="Lat (-7.68)"
              />
              <input
                type="text"
                aria-label="Longitude pengguna"
                className="drawer-input"
                value={manualLon}
                onChange={(e) => setManualLon(e.target.value)}
                placeholder="Lon (110.41)"
              />
              <button type="button" className="drawer-action-btn" onClick={handleApplyManualCoords}>
                Terapkan
              </button>
            </div>

            <p className="sheet-note" style={{ marginTop: "8px" }}>
              Katalog siap ekstensifikasi: {VOLCANO_CATALOG.map((v) => v.name.replace("Gunung ", "")).join(", ")}.
            </p>
          </div>
      </aside>

      {/* Devices Drawer Kanan */}
      <aside
        className={`app-drawer app-drawer--right ${openDrawer === "devices" ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Status perangkat peringatan dusun"
        aria-hidden={openDrawer !== "devices"}
      >
          <div className="sheet-header">
            <h2 className="sheet-title">Perangkat IoT Dusun</h2>
            <button
              type="button"
              className="sheet-close-btn"
              onClick={() => setOpenDrawer(null)}
              aria-label="Tutup daftar perangkat"
            >
              ✕
            </button>
          </div>

          <div className="drawer-section">
            <p className="sheet-note">
              Broker MQTT: {data.mqtt_connected ? "Terhubung" : "Mode cadangan lokal (0 perangkat online)"}.
            </p>
            <ul className="device-drawer-list">
              {data.devices.map((d) => (
                <li key={d.device_id} className="device-drawer-row">
                  <div>
                    <strong>{d.device_id}</strong>
                    <div className="sheet-note" style={{ margin: 0 }}>{d.location_label}</div>
                  </div>
                  <span className={`device-badge ${d.status === "ONLINE" ? "is-online" : ""}`}>
                    {d.status}
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="drawer-primary-btn"
              style={{ marginTop: "12px" }}
              onClick={() => {
                setOpenDrawer(null);
                handleSwitchRole("admin");
              }}
            >
              Kelola di Dasbor Admin
            </button>
          </div>
      </aside>

      {/* Modal Briefing Media & Ringkasan */}
      {briefingOpen && (
        <div
          className="briefing-backdrop modal-backdrop-animate"
          role="dialog"
          aria-modal="true"
          aria-label={`Ringkasan ${viewVolcanoName}`}
          onClick={() => setBriefingOpen(false)}
        >
          <div className="briefing-modal modal-reveal-animate" onClick={(e) => e.stopPropagation()}>
            <div className="briefing-header">
              <h2 className="briefing-title">
                {viewVolcanoName} — {activeMeta.name} (Level {activeMeta.roman})
              </h2>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setBriefingOpen(false)}
                aria-label="Tutup ringkasan"
              >
                ✕
              </button>
            </div>
            <div className="briefing-stage">
              <LowPolyVolcanoCanvas
                level={confirmedLevel}
                size={215}
                paused={spinPaused}
                windDeg={viewWindDeg}
                shapeVariant={activeShapeVariant}
                draggable
              />
            </div>
            <p className="briefing-caption">{activeMeta.guidance}</p>
            <div className="facts-grid">
              <div className="fact-tile">
                <span className="fact-label">Zona Bahaya</span>
                <span className="fact-value">{activeZone ? `${activeZone.radius_km} km` : "0 km"}</span>
              </div>
              <div className="fact-tile">
                <span className="fact-label">Jarak Anda</span>
                <span className="fact-value">±{viewDistanceKm.toFixed(1)} km</span>
              </div>
              <div className="fact-tile">
                <span className="fact-label">Amplitudo</span>
                <span className="fact-value">{viewSeis ? `${viewSeis.amplitude_mm} mm` : "—"}</span>
              </div>
              <div className="fact-tile">
                <span className="fact-label">Arah Angin</span>
                <span className="fact-value">{viewWindLabel}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Perbesar Foto Pengamatan Visual Gunung Api */}
      {photoModalOpen && (
        <div
          className="briefing-backdrop modal-backdrop-animate"
          role="dialog"
          aria-modal="true"
          aria-label={`Foto Pengamatan Visual ${viewVolcanoName}`}
          onClick={() => setPhotoModalOpen(false)}
        >
          <div className="photo-lightbox-modal modal-reveal-animate" onClick={(e) => e.stopPropagation()}>
            <div className="briefing-header">
              <h2 className="briefing-title">
                Pengamatan Visual — {viewVolcanoName}
              </h2>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setPhotoModalOpen(false)}
                aria-label="Tutup foto visual"
              >
                ✕
              </button>
            </div>
            <div className="photo-lightbox-frame">
              {viewPhotoUrl && !photoBroken ? (
                <img
                  src={viewPhotoUrl}
                  alt={`Foto visual resolusi penuh ${viewVolcanoName}`}
                  className="photo-lightbox-img"
                  onLoad={() => setPhotoBroken(false)}
                  onError={() => setPhotoBroken(true)}
                />
              ) : (
                renderVolcanoBackdropSvg({
                  idSuffix: `lightbox-${selectedEval.volcano.id}`,
                  shapeVariant: activeShapeVariant,
                  skyTop: viewReportProfile.skyTop,
                  skyMid: viewReportProfile.skyMid,
                  skyBottom: viewReportProfile.skyBottom,
                  peakColor: viewReportProfile.peakColor,
                  accentGlow: viewReportProfile.accentGlow,
                  level: confirmedLevel,
                  className: "photo-lightbox-svg",
                })
              )}
            </div>
            <p className="photo-lightbox-caption">
              <strong>Pelapor: {viewAuthor}</strong> • {viewPeriodLabel}
              <br />
              {viewVisualObservation}
            </p>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Live IoT Test */}
      {confirmLiveOpen && (
        <div className="briefing-backdrop" role="dialog" aria-modal="true" aria-label="Konfirmasi uji notifikasi pada mode Live">
          <div className="briefing-modal" style={{ maxWidth: "460px" }}>
            <div className="briefing-header">
              <h2 className="briefing-title">Konfirmasi uji notifikasi pada mode Live</h2>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setConfirmLiveOpen(false)}
                aria-label="Tutup konfirmasi"
              >
                ✕
              </button>
            </div>
            <p className="briefing-caption" style={{ textAlign: "left" }}>
              Anda akan mengirim perintah bunyi & indikator nyata ke perangkat IoT dusun pada mode Live. Pastikan seluruh warga atau petugas sudah diberi tahu bahwa ini hanyalah uji perangkat.
            </p>
            <div className="btn-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setConfirmLiveOpen(false)}>
                Batal
              </button>
              <button
                type="button"
                className="btn btn--active"
                onClick={() => {
                  setConfirmLiveOpen(false);
                  void onSendIotTest("LIVE", confirmedLevel, true);
                }}
              >
                Ya, kirim uji Live
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Smart Alert & Konfirmasi Warga (Beranda 1-Tap Ack) */}
      {ewsAlert && ewsMeta && activePage !== "admin" && (
        <EmergencyAlertOverlay
          alert={ewsAlert}
          levelRoman={ewsMeta.roman}
          levelName={ewsMeta.name}
          accentHex={ewsMeta.accentHex}
          headline={ewsHeadline}
          nearestPost={ewsNearestPost}
          submitting={ackSubmitting}
          onAck={(cond) => void handleQuickAckSubmit(ewsAlert, cond)}
          onDismiss={() => dismissEws(ewsAlert.id)}
          onOpenDetail={() => {
            dismissEws(ewsAlert.id);
            const target = displayedVolcanoes.find((d) => d.volcano.id === ewsAlert.volcano_id);
            if (target) setSelectedVolcanoId(target.volcano.id);
            onDetailTabChange("peta");
            onNavigatePage("detail");
          }}
        />
      )}

      {alertModalOpen && activeAlert && (
        <div
          className="briefing-backdrop modal-backdrop-animate"
          role="dialog"
          aria-modal="true"
          aria-label="Smart Alert dan Konfirmasi Warga Magnovac"
          onClick={() => setAlertModalOpen(false)}
        >
          <div className="briefing-modal modal-reveal-animate" style={{ maxWidth: "520px" }} onClick={(e) => e.stopPropagation()}>
            <div className="briefing-header">
              <div>
                <span className="smart-alert-kicker">
                  Smart Alert • {activeAlert.volcano_name} (Level {activeAlert.level})
                </span>
                <h2 className="briefing-title">{activeAlert.title}</h2>
              </div>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setAlertModalOpen(false)}
                aria-label="Tutup jendela peringatan"
              >
                ✕
              </button>
            </div>

            <div className="smart-alert-modal-meta">
              <span className="ack-ratio-pill">
                {ackPillText(activeAlert)}
              </span>
              <span className="magma-attrib-note">
                {alertSourceText(activeAlert)} • Target: {activeAlert.target_area}
              </span>
            </div>

            <p className="briefing-caption" style={{ textAlign: "left", marginTop: "8px" }}>
              {activeAlert.summary}
            </p>
            <div className="magma-visual-box" style={{ marginBottom: "12px" }}>
              <span className="magma-visual-kicker">Rekomendasi Resmi PVMBG</span>
              <p className="magma-visual-text">{activeAlert.official_recommendation}</p>
            </div>

            <div className="ack-modal-form">
              <label className="admin-label" htmlFor="modal-ack-name">Nama / Perwakilan Keluarga</label>
              <input
                id="modal-ack-name"
                type="text"
                className="admin-input"
                value={ackName}
                onChange={(e) => setAckName(e.target.value)}
                placeholder="Nama warga / RT"
              />
              <label className="admin-label" htmlFor="modal-ack-cond">Kondisi Saat Ini</label>
              <select
                id="modal-ack-cond"
                className="admin-select"
                value={ackCondition}
                onChange={(e) =>
                  setAckCondition(e.target.value as "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN")
                }
              >
                <option value="AMAN">Aman & Memahami Arahan</option>
                <option value="SIAGA_EVAKUASI">Bersiap / Menuju Jalur Evakuasi</option>
                <option value="BUTUH_BANTUAN">Butuh Bantuan Evakuasi / Logistik</option>
              </select>
              <label className="admin-label" htmlFor="modal-ack-notes">Catatan Singkat (Opsional)</label>
              <input
                id="modal-ack-notes"
                type="text"
                className="admin-input"
                value={ackNotes}
                onChange={(e) => setAckNotes(e.target.value)}
                placeholder="Mis. kondisi lansia / kebutuhan masker"
              />
              <button
                type="button"
                className="ack-tap-btn ack-tap-btn--safe"
                disabled={ackSubmitting}
                onClick={() => void handleQuickAckSubmit(activeAlert, ackCondition)}
              >
                {isAcked(activeAlert)
                  ? "✓ Konfirmasi Tercatat (Perbarui Kondisi)"
                  : ackSubmitting
                    ? "Mengirim konfirmasi..."
                    : "✓ Konfirmasi Saya Terima Arahan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Zoom CCTV / Helicorder */}
      {activeLightboxExtra && (
        <div
          className="briefing-backdrop modal-backdrop-animate"
          role="dialog"
          aria-modal="true"
          aria-label={activeLightboxExtra.title}
          onClick={() => setActiveLightboxExtra(null)}
        >
          <div className="photo-lightbox-modal modal-reveal-animate" onClick={(e) => e.stopPropagation()}>
            <div className="briefing-header">
              <h2 className="briefing-title">{activeLightboxExtra.title}</h2>
              <button
                type="button"
                className="sheet-close-btn"
                onClick={() => setActiveLightboxExtra(null)}
                aria-label="Tutup gambar"
              >
                ✕
              </button>
            </div>
            <div className="photo-lightbox-frame">
              <img
                src={activeLightboxExtra.imageUrl}
                alt={activeLightboxExtra.title}
                className="photo-lightbox-img"
              />
            </div>
            <p className="photo-lightbox-caption">{activeLightboxExtra.caption}</p>
          </div>
        </div>
      )}
    </>
  );
}
