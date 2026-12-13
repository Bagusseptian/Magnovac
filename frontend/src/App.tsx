import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AdminOverview,
  AdminSession,
  AlertMetrics,
  ContentBundle,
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
  OfficerAccount,
  MitigationTask,
  ScenarioSummary,
  SmartAlert,
  VisualStationItem,
  VolcanoLevelItem,
  VolcanoNoticeItem,
} from "./types";
import { useSpeech } from "./hooks/useSpeech";
import { canSlide, dirByIndex, slideTo } from "./utils/slideTransition";

const PAGE_ORDER = ["explorer", "detail", "evakuasi", "edukasi", "gamifikasi", "admin"] as const;
const DETAIL_TAB_ORDER = ["ringkasan", "laporan", "seismograf", "peta"] as const;
import {
  ObservatoryPages,
  type AppPage,
  type DetailTab,
} from "./components/ObservatoryPages";
import {
  evaluateImpactVolcanoes,
  PRESET_USER_LOCATIONS,
  type Coordinates,
} from "./utils/volcanoGeo";

const API_BASE = "";
// Versi API backend yang dibutuhkan frontend ini (lihat GET /api/health -> api_version)
const REQUIRED_API_VERSION = "2.4";

/** Ubah `detail` error FastAPI (string atau daftar error validasi 422) menjadi kalimat yang aman ditampilkan. */
export function apiErrorText(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: unknown; loc?: unknown };
    const loc = Array.isArray(first?.loc) ? String(first.loc[first.loc.length - 1] ?? "") : "";
    const msg = typeof first?.msg === "string" ? first.msg : "data tidak valid";
    return `${fallback} (${loc ? `${loc}: ` : ""}${msg})`;
  }
  return fallback;
}
const ADMIN_TOKEN_KEY = "magnovac_admin_token";
const CITIZEN_CLIENT_KEY = "magnovac_citizen_client_id";

function getOrCreateCitizenToken(): string {
  try {
    const existing = localStorage.getItem(CITIZEN_CLIENT_KEY);
    if (existing) return existing;
    const generated = `warga-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(CITIZEN_CLIENT_KEY, generated);
    return generated;
  } catch {
    return "warga-browser";
  }
}

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [content, setContent] = useState<ContentBundle | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [activePage, setActivePage] = useState<AppPage>("explorer");
  const [detailTab, setDetailTab] = useState<DetailTab>("ringkasan");
  const [focusAgri, setFocusAgri] = useState(true);
  const [evacuationSimOn, setEvacuationSimOn] = useState(true);
  const [gamificationOn, setGamificationOn] = useState(true);
  const [spinPaused, setSpinPaused] = useState(false);
  const [userCoords, setUserCoords] = useState<Coordinates>(PRESET_USER_LOCATIONS[0]);
  const [toast, setToast] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  });
  const [adminSession, setAdminSession] = useState<AdminSession>({ authenticated: false });
  const [alerts, setAlerts] = useState<SmartAlert[]>([]);
  const [alertMetrics, setAlertMetrics] = useState<AlertMetrics>({
    total_alerts: 0,
    total_acks: 0,
    overall_ack_ratio_pct: 0,
    avg_response_sec: 0,
  });
  const [tasks, setTasks] = useState<MitigationTask[]>([]);
  const [taskSummary, setTaskSummary] = useState<MitigationSummary>({
    total: 0,
    belum: 0,
    proses: 0,
    selesai: 0,
  });
  const [earthquakes, setEarthquakes] = useState<EarthquakeItem[]>([]);
  const [eqLoading, setEqLoading] = useState(false);
  const [myLocGeohazard, setMyLocGeohazard] = useState<GeohazardMyLocation | null>(null);
  const [visuals, setVisuals] = useState<VisualStationItem[]>([]);
  const [helicorders, setHelicorders] = useState<HelicorderItem[]>([]);
  const [notices, setNotices] = useState<VolcanoNoticeItem[]>([]);
  const [groundMovements, setGroundMovements] = useState<GroundMovementItem[]>([]);
  const [geohazardOverview, setGeohazardOverview] = useState<GeohazardOverview | null>(null);
  const [liveLevels, setLiveLevels] = useState<Record<string, number>>({});
  const [adminAlerts, setAdminAlerts] = useState<SmartAlert[]>([]);
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [incidentReports, setIncidentReports] = useState<IncidentReport[]>([]);
  const [incidentTotalsAll, setIncidentTotalsAll] = useState<IncidentTotals>({
    reports: 0,
    deaths: 0,
    missing: 0,
    injured: 0,
    evacuated: 0,
    safe_count: 0,
  });
  const [incidentTotalsVerified, setIncidentTotalsVerified] = useState<IncidentTotals>({
    reports: 0,
    deaths: 0,
    missing: 0,
    injured: 0,
    evacuated: 0,
    safe_count: 0,
  });
  const [citizenToken] = useState<string>(() => getOrCreateCitizenToken());
  const [officers, setOfficers] = useState<OfficerAccount[]>([]);
  const [backendVersion, setBackendVersion] = useState<string | null>(null);
  const prevLevelRef = useRef<number | null>(null);
  const speech = useSpeech();

  const geoInfo = useMemo(() => {
    const merapiLvl = dashboard?.current_state.confirmed_level ?? 3;
    const merapiWind = dashboard?.parameter_set.wind_direction_deg ?? 0;
    const res = evaluateImpactVolcanoes(userCoords, merapiLvl, merapiWind, liveLevels);
    return {
      nearestName: res.closestFallback.volcano.name,
      merapiDistanceKm: res.merapiEval.distanceKm,
      bearingFromMerapi: res.merapiEval.bearingFromVolcano,
      impactVolcanoes: res.impactVolcanoes,
      closestFallback: res.closestFallback,
    };
  }, [userCoords, dashboard, liveLevels]);

  const showToast = useCallback((raw: unknown) => {
    const msg = typeof raw === "string" ? raw : apiErrorText(raw, "Terjadi kesalahan");
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const loadContent = useCallback(async () => {
    const res = await fetch(`${API_BASE}/api/content`);
    if (res.ok) {
      setContent((await res.json()) as ContentBundle);
    }
  }, []);

  const loadAlertsAndTasks = useCallback(async () => {
    try {
      const [alRes, tkRes] = await Promise.all([
        fetch(
          `${API_BASE}/api/alerts?lat=${userCoords.lat}&lng=${userCoords.lon}&client_token=${encodeURIComponent(citizenToken)}`
        ),
        fetch(`${API_BASE}/api/mitigation/tasks`),
      ]);
      if (alRes.ok) {
        const aj = (await alRes.json()) as { alerts?: SmartAlert[]; metrics?: AlertMetrics };
        if (Array.isArray(aj.alerts)) setAlerts(aj.alerts);
        if (aj.metrics) setAlertMetrics(aj.metrics);
      }
      if (tkRes.ok) {
        const tj = (await tkRes.json()) as { tasks?: MitigationTask[]; summary?: MitigationSummary };
        if (Array.isArray(tj.tasks)) setTasks(tj.tasks);
        if (tj.summary) setTaskSummary(tj.summary);
      }
    } catch {
      // Abaikan gangguan sementara
    }
  }, [userCoords.lat, userCoords.lon, citizenToken]);

  const loadLiveLevels = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v2/volcano/levels`);
      if (res.ok) {
        const json = (await res.json()) as { items?: VolcanoLevelItem[] };
        if (Array.isArray(json.items)) {
          const map: Record<string, number> = {};
          for (const it of json.items) {
            if (it.normalized) map[it.normalized] = it.level;
          }
          setLiveLevels(map);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const loadEarthquakes = useCallback(async (search = "", startDate = "", endDate = "") => {
    setEqLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set("search", search);
      if (startDate) qs.set("start_date", startDate);
      if (endDate) qs.set("end_date", endDate);
      const qStr = qs.toString() ? `?${qs.toString()}` : "";
      const res = await fetch(`${API_BASE}/api/earthquakes${qStr}`);
      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; items?: EarthquakeItem[] };
        if (json.ok && Array.isArray(json.items)) {
          setEarthquakes(json.items);
        }
      }
    } catch {
      // Abaikan
    } finally {
      setEqLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { api_version?: string } | null) => {
        if (j) setBackendVersion(j.api_version || "lama");
      })
      .catch(() => {
        // backend belum hidup: layar memuat akan tetap tampil
      });
  }, []);
  const backendOutdated = backendVersion !== null && backendVersion !== REQUIRED_API_VERSION;

  const loadInitial = useCallback(async () => {
    try {
      const [dashRes, scRes] = await Promise.all([
        fetch(`${API_BASE}/api/dashboard`),
        fetch(`${API_BASE}/api/replay/scenarios`),
      ]);
      if (dashRes.ok) {
        setDashboard((await dashRes.json()) as DashboardPayload);
      }
      if (scRes.ok) {
        const json = (await scRes.json()) as ScenarioSummary[];
        setScenarios(Array.isArray(json) ? json : []);
      }
      void loadAlertsAndTasks();
    } catch {
      // Server belum bisa dihubungi: layar memuat tetap tampil dan mencoba lagi otomatis.
    }
  }, [loadAlertsAndTasks]);

  // Selama data belum ada: coba hubungi server lagi tiap 5 detik, dan setelah 8 detik
  // beri tahu pengguna bahwa server belum merespons (bukan memuat tanpa akhir).
  const [loadingSlow, setLoadingSlow] = useState(false);
  const hasDashboard = dashboard !== null;
  useEffect(() => {
    if (hasDashboard) {
      setLoadingSlow(false);
      return;
    }
    const slowId = window.setTimeout(() => setLoadingSlow(true), 8000);
    const retryId = window.setInterval(() => void loadInitial(), 5000);
    return () => {
      window.clearTimeout(slowId);
      window.clearInterval(retryId);
    };
  }, [hasDashboard, loadInitial]);

  const loadMagmaV2Feeds = useCallback(async () => {
    try {
      // Helicorder memuat ±17 halaman MAGMA saat cache kosong; jangan tahan feed lain.
      void fetch(`${API_BASE}/api/v2/helicorders`)
        .then(async (helRes) => {
          if (!helRes.ok) return;
          const j = (await helRes.json()) as { items?: HelicorderItem[] };
          if (Array.isArray(j.items)) setHelicorders(j.items);
        })
        .catch(() => undefined);
      const [visRes, notRes, gmRes, ovRes] = await Promise.all([
        fetch(`${API_BASE}/api/v2/visuals`),
        fetch(`${API_BASE}/api/v2/volcano/notices`),
        fetch(`${API_BASE}/api/v2/ground-movements`),
        fetch(`${API_BASE}/api/v2/geohazard-overview`),
      ]);
      if (visRes.ok) {
        const j = (await visRes.json()) as { items?: VisualStationItem[] };
        if (Array.isArray(j.items)) setVisuals(j.items);
      }
      if (notRes.ok) {
        const j = (await notRes.json()) as { items?: VolcanoNoticeItem[] };
        if (Array.isArray(j.items)) setNotices(j.items);
      }
      if (gmRes.ok) {
        const j = (await gmRes.json()) as { items?: GroundMovementItem[] };
        if (Array.isArray(j.items)) setGroundMovements(j.items);
      }
      if (ovRes.ok) {
        const j = (await ovRes.json()) as GeohazardOverview;
        if (j && j.ok) setGeohazardOverview(j);
      }
    } catch {
      // Abaikan gangguan sementara
    }
  }, []);

  useEffect(() => {
    void loadInitial();
    void loadEarthquakes();
    void loadMagmaV2Feeds();
    void loadLiveLevels();
    const tId = window.setInterval(() => {
      void loadLiveLevels();
    }, 600_000);
    return () => window.clearInterval(tId);
  }, [loadInitial, loadEarthquakes, loadMagmaV2Feeds, loadLiveLevels]);

  useEffect(() => {
    void loadAlertsAndTasks();
  }, [loadAlertsAndTasks]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/api/geohazard/my-location?lat=${userCoords.lat}&lng=${userCoords.lon}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: GeohazardMyLocation | null) => {
        if (!cancelled && json && json.ok) {
          setMyLocGeohazard(json);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userCoords.lat, userCoords.lon]);

  useEffect(() => {
    if (!adminToken) {
      setAdminSession({ authenticated: false });
      return;
    }
    fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((r) => (r.ok ? r.json() : { authenticated: false }))
      .then((sess: AdminSession) => {
        if (!sess.authenticated) {
          setAdminToken("");
          try {
            sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          } catch {
            // ignore
          }
        }
        setAdminSession(sess);
      })
      .catch(() => setAdminSession({ authenticated: false }));
  }, [adminToken]);

  // Bila izin GPS browser sudah diberikan sebelumnya, otomatis posisikan aplikasi pada lokasi pengguna
  useEffect(() => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    // Di APK Android, membaca GPS saat aplikasi dibuka memunculkan dialog izin tanpa diminta warga.
    // Di sana GPS hanya dibaca saat tombol "Gunakan GPS" ditekan.
    const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap?.isNativePlatform?.()) return;
    const permApi = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (!permApi || typeof permApi.query !== "function") return;

    let cancelled = false;
    permApi
      .query({ name: "geolocation" })
      .then((status) => {
        if (cancelled || status.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (cancelled) return;
            const lat = Number(pos.coords.latitude.toFixed(4));
            const lon = Number(pos.coords.longitude.toFixed(4));
            setUserCoords({ lat, lon, label: `Lokasi GPS (${lat}, ${lon})` });
          },
          () => {
            // GPS gagal: biarkan lokasi saat ini; warga bisa memilih wilayah atau mengisi koordinat sendiri.
            // Tidak menebak dari IP: setelah deploy, IP yang terlihat server adalah lokasi server, bukan warga.
          },
          { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 }
        );
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  useEffect(() => {
    // EventSource berhenti permanen bila sambungan ulang mendapat respons error (mis. backend sedang
    // restart di balik proxy Vite), sehingga layar membeku. Sambungkan ulang sendiri dengan jeda bertahap.
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryDelay = 1000;
    let stopped = false;
    const connect = () => {
      if (stopped) return;
      es = new EventSource(`${API_BASE}/api/stream`);
      es.onmessage = (event) => {
        retryDelay = 1000;
        try {
          const next = JSON.parse(event.data) as DashboardPayload;
          setDashboard(next);
          void loadAlertsAndTasks();
        } catch {
          // Keepalive
        }
      };
      es.onerror = () => {
        if (es?.readyState !== EventSource.CLOSED) return; // browser masih mencoba sendiri
        es.close();
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15000);
      };
    };
    connect();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [loadAlertsAndTasks]);

  useEffect(() => {
    if (!dashboard) return;
    const lvl = dashboard.current_state.confirmed_level;
    const label = dashboard.current_state.level_label;
    if (prevLevelRef.current !== null && prevLevelRef.current !== lvl) {
      const announcement = `Perubahan status: ${dashboard.current_state.volcano_name} kini berstatus ${label}, Level ${lvl}.`;
      setLiveAnnouncement(announcement);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(lvl >= 3 ? [250, 120, 250] : [180]);
      }
    }
    prevLevelRef.current = lvl;
  }, [dashboard]);

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (adminToken) {
        headers.set("Authorization", `Bearer ${adminToken}`);
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        setAdminToken("");
        setAdminSession({ authenticated: false });
        try {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        } catch {
          // ignore
        }
        showToast("Sesi petugas diperlukan — silakan login petugas posko.");
      }
      return res;
    },
    [adminToken, showToast]
  );

  const handleAdminLogin = async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json()) as {
        authenticated?: boolean;
        username?: string;
        role?: string;
        token?: string;
        expires_at?: string;
        detail?: string;
      };
      if (res.ok && json.token) {
        setAdminToken(json.token);
        setAdminSession({
          authenticated: true,
          username: json.username,
          role: json.role,
          scope: (json as { scope?: string }).scope || "NASIONAL",
          expires_at: json.expires_at,
        });
        try {
          sessionStorage.setItem(ADMIN_TOKEN_KEY, json.token);
        } catch {
          // ignore
        }
        showToast(`Selamat bertugas, ${json.username}`);
        return { ok: true };
      }
      // 422 = isian tidak lolos validasi (mis. sandi terlalu pendek). Detailnya berupa daftar objek,
      // bukan teks; tampilkan pesan yang sama dengan sandi salah agar tidak membocorkan aturan sandi.
      if (res.status === 422) {
        return { ok: false, error: "Nama pengguna atau kata sandi petugas tidak sesuai." };
      }
      return { ok: false, error: apiErrorText(json.detail, "Login petugas gagal.") };
    } catch {
      return { ok: false, error: "Gagal terhubung ke server autentikasi." };
    }
  };

  const loadAdminData = useCallback(async () => {
    if (!adminToken || !adminSession.authenticated) return;
    try {
      // Overview pulls live MAGMA panels (seconds when live); it must not hold back the alert list.
      void adminFetch(`${API_BASE}/api/admin/overview`)
        .then(async (ovRes) => {
          if (ovRes.ok) setAdminOverview((await ovRes.json()) as AdminOverview);
        })
        .catch(() => undefined);
      const [alRes, incRes] = await Promise.all([
        adminFetch(`${API_BASE}/api/admin/alerts`),
        adminFetch(`${API_BASE}/api/admin/incident-reports`),
      ]);
      if (alRes.ok) {
        const aj = (await alRes.json()) as { alerts?: SmartAlert[] };
        if (Array.isArray(aj.alerts)) setAdminAlerts(aj.alerts);
      }
      if ((adminSession.scope || "NASIONAL").toUpperCase() === "NASIONAL") {
        const ofRes = await adminFetch(`${API_BASE}/api/admin/officers`);
        if (ofRes.ok) {
          const oj = (await ofRes.json()) as { officers?: OfficerAccount[] };
          if (Array.isArray(oj.officers)) setOfficers(oj.officers);
        }
      } else {
        setOfficers([]);
      }
      if (incRes.ok) {
        const ij = (await incRes.json()) as {
          reports?: IncidentReport[];
          totals_all?: IncidentTotals;
          totals_verified?: IncidentTotals;
        };
        if (Array.isArray(ij.reports)) setIncidentReports(ij.reports);
        if (ij.totals_all) setIncidentTotalsAll(ij.totals_all);
        if (ij.totals_verified) setIncidentTotalsVerified(ij.totals_verified);
      }
    } catch {
      // ignore
    }
  }, [adminToken, adminSession.authenticated, adminSession.scope, adminFetch]);

  useEffect(() => {
    if (adminSession.authenticated) {
      void loadAdminData();
    } else {
      setAdminAlerts([]);
      setAdminOverview(null);
      setIncidentReports([]);
    }
  }, [adminSession.authenticated, loadAdminData]);

  const handleAdminLogout = async () => {
    await fetch(`${API_BASE}/api/auth/logout`, { method: "POST" }).catch(() => {});
    setAdminToken("");
    setAdminSession({ authenticated: false });
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // ignore
    }
    showToast("Sesi petugas diakhiri");
  };

  const handleAckAlert = async (
    alertId: string,
    ack: {
      recipient_name: string;
      area_label: string;
      condition_status: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";
      notes: string;
      lat?: number | null;
      lon?: number | null;
    }
  ): Promise<boolean> => {
    const res = await fetch(`${API_BASE}/api/alerts/${encodeURIComponent(alertId)}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...ack, client_token: citizenToken }),
    });
    if (res.ok) {
      const payload = (await res.json()) as { already_acknowledged?: boolean };
      await loadAlertsAndTasks();
      if (adminSession.authenticated) void loadAdminData();
      showToast(
        payload.already_acknowledged
          ? "Status kondisi Anda diperbarui (tanpa menggandakan jumlah konfirmasi)"
          : "Konfirmasi penerimaan & kondisi Anda tercatat"
      );
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal mencatat konfirmasi"));
    return false;
  };

  const handleCreateAlert = async (payload: {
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
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/alerts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, source_type: "MANUAL_ADMIN" }),
    });
    if (res.ok) {
      await loadAlertsAndTasks();
      await loadAdminData();
      const body = (await res.json().catch(() => ({}))) as { siren?: { requested: boolean; delivered: boolean } };
      if (body.siren?.requested) {
        showToast(
          body.siren.delivered
            ? "Smart Alert dikirim ke warga & sirene dusun dibunyikan"
            : "Smart Alert dikirim ke warga, tetapi broker MQTT belum terhubung — sirene tidak berbunyi"
        );
      } else {
        showToast("Smart Alert dikirim ke warga & relawan");
      }
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal mengirim Smart Alert"));
    return false;
  };

  const handleCreateIncidentReport = async (payload: {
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
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/admin/incident-reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await loadAdminData();
      showToast("Laporan kondisi warga/korban disimpan");
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal menyimpan laporan lapangan"));
    return false;
  };

  const handleUpdateIncidentVerification = async (
    reportId: string,
    verification: "BELUM_TERVERIFIKASI" | "TERVERIFIKASI"
  ): Promise<void> => {
    const res = await adminFetch(`${API_BASE}/api/admin/incident-reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verification }),
    });
    if (res.ok) {
      await loadAdminData();
      showToast(`Status verifikasi diubah ke ${verification}`);
    } else {
      const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal mengubah verifikasi"));
    }
  };

  const handleDeleteIncidentReport = async (reportId: string): Promise<void> => {
    const res = await adminFetch(`${API_BASE}/api/admin/incident-reports/${encodeURIComponent(reportId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadAdminData();
      showToast("Laporan lapangan dihapus");
    }
  };

  const handleCreateOfficer = async (payload: {
    username: string;
    display_name: string;
    password: string;
    scope: string;
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/admin/officers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await loadAdminData();
      showToast(`Akun petugas ${payload.username} dibuat`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal membuat akun petugas"));
    return false;
  };

  const handleUpdateOfficer = async (
    username: string,
    patch: { active?: boolean; password?: string }
  ): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/admin/officers/${encodeURIComponent(username)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await loadAdminData();
      showToast(patch.password ? `Sandi ${username} diganti` : `Status akun ${username} diperbarui`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal memperbarui akun petugas"));
    return false;
  };

  const handleDeleteOfficer = async (username: string): Promise<void> => {
    const res = await adminFetch(`${API_BASE}/api/admin/officers/${encodeURIComponent(username)}`, { method: "DELETE" });
    if (res.ok) {
      await loadAdminData();
      showToast(`Akun ${username} dihapus`);
    } else {
      const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal menghapus akun petugas"));
    }
  };

  const handleCreateTask = async (task: {
    volcano_id: string;
    title: string;
    assignee: string;
    target_area: string;
    priority: "TINGGI" | "SEDANG" | "RENDAH";
    notes: string;
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/mitigation/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(task),
    });
    if (res.ok) {
      await loadAlertsAndTasks();
      showToast("Tugas mitigasi ditambahkan");
      return true;
    }
    return false;
  };

  const handleUpdateTaskStatus = async (
    taskId: string,
    status: "BELUM" | "PROSES" | "SELESAI"
  ): Promise<void> => {
    const res = await adminFetch(`${API_BASE}/api/mitigation/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await loadAlertsAndTasks();
      showToast(`Status tugas diperbarui menjadi ${status}`);
    }
  };

  const handleDeleteTask = async (taskId: string): Promise<void> => {
    const res = await adminFetch(`${API_BASE}/api/mitigation/tasks/${encodeURIComponent(taskId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadAlertsAndTasks();
      showToast("Tugas mitigasi dihapus");
    }
  };

  const handleModeChange = async (nextMode: DataMode) => {
    const res = await adminFetch(`${API_BASE}/api/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: nextMode }),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(nextMode === "SIMULATION" ? "Mode Simulasi aktif" : "Mode Live PVMBG aktif");
    }
  };

  const handleReplayControl = async (
    action: "load" | "play" | "pause" | "step" | "reset",
    scenario?: string,
    speed?: 1 | 10 | 60
  ) => {
    const res = await adminFetch(`${API_BASE}/api/replay/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, scenario, speed }),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
    }
  };

  const handleManualLivePoll = async () => {
    const res = await adminFetch(`${API_BASE}/api/live/poll`, { method: "POST" });
    if (res.ok) {
      const next = (await res.json()) as DashboardPayload;
      setDashboard(next);
      showToast(
        next.current_state.is_stale
          ? "Data terbaru gagal diambil; kondisi terakhir dipertahankan"
          : "Laporan terbaru diperbarui"
      );
    }
  };

  const handleSendIotTest = async (mode: DataMode, level: number, confirmedLive: boolean) => {
    const res = await adminFetch(`${API_BASE}/api/iot/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        level,
        volcano_id: dashboard?.current_state.volcano_id || "merapi",
        confirmed_live: confirmedLive,
      }),
    });
    if (res.ok) {
      showToast(mode === "SIMULATION" ? "Uji notifikasi simulasi dikirim" : "Notifikasi uji mode Live dikirim");
      void loadInitial();
    } else if (res.status !== 401) {
      const err = (await res.json()) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal mengirim uji notifikasi"));
    }
  };

  const handleAddDevice = async (deviceId: string, locationLabel: string): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/devices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        location_label: locationLabel,
        volcano_id: dashboard?.current_state.volcano_id || "merapi",
      }),
    });
    if (res.ok) {
      const next = (await res.json()) as DashboardPayload;
      setDashboard(next);
      showToast(`Perangkat ${deviceId} berhasil ditambahkan`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal menambahkan perangkat"));
    return false;
  };

  const handleDeleteDevice = async (deviceId: string) => {
    const res = await adminFetch(`${API_BASE}/api/devices/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(`Perangkat ${deviceId} dihapus`);
    } else if (res.status !== 401) {
      const err = (await res.json()) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal menghapus perangkat"));
    }
  };

  const handleAddEvacuationPost = async (post: {
    name: string;
    distance_km: number;
    route: string;
    capacity: number;
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/evacuation-posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(post),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(`Pos evakuasi "${post.name}" ditambahkan`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal menambahkan pos evakuasi"));
    return false;
  };

  const handleDeleteEvacuationPost = async (name: string) => {
    const res = await adminFetch(`${API_BASE}/api/evacuation-posts?name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(`Pos evakuasi "${name}" dihapus`);
    } else if (res.status !== 401) {
      const err = (await res.json()) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal menghapus pos evakuasi"));
    }
  };

  const handleAddShelterZone = async (shelter: {
    name: string;
    sector: string;
    min_distance_km: number;
    notes: string;
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/shelter-zones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(shelter),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(`Zona berlindung "${shelter.name}" ditambahkan`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: unknown };
    showToast(apiErrorText(err.detail, "Gagal menambahkan saran zona berlindung"));
    return false;
  };

  const handleDeleteShelterZone = async (name: string) => {
    const res = await adminFetch(`${API_BASE}/api/shelter-zones?name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardPayload);
      showToast(`Zona berlindung "${name}" dihapus`);
    } else if (res.status !== 401) {
      const err = (await res.json()) as { detail?: unknown };
      showToast(apiErrorText(err.detail, "Gagal menghapus zona berlindung"));
    }
  };

  const handleToggleGamification = (enabled: boolean) => {
    setGamificationOn(enabled);
    if (!enabled && activePage === "gamifikasi") {
      setActivePage("explorer");
    }
  };

  const handleToggleEvacuation = (enabled: boolean) => {
    setEvacuationSimOn(enabled);
    if (!enabled && activePage === "evakuasi") {
      setActivePage("explorer");
    }
  };

  const lastUpdatedText = dashboard?.current_state.is_stale
    ? `Data terakhir disinkronkan ${dashboard.current_state.stale_minutes} menit lalu`
    : dashboard?.current_state.fetched_at
      ? `${dashboard.active_mode === "SIMULATION" ? "Data simulasi diperbarui" : "Disinkronkan dari MAGMA"} pukul ${new Date(dashboard.current_state.fetched_at).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Jakarta",
        })} WIB`
      : "Memuat sinkronisasi data";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Langsung ke isi utama
      </a>

      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {backendOutdated && (
        <div className="backend-outdated-banner" role="alert">
          <strong>Server backend masih versi lama ({backendVersion}).</strong> Hentikan proses backend lalu jalankan ulang
          (<code>jalankan-dev.bat</code> atau <code>uvicorn app.main:app --reload</code>) agar Smart Alert, akun petugas,
          dan laporan lapangan berfungsi.
        </div>
      )}

      <main id="main-content" tabIndex={-1} className="app-main">
        {!dashboard ? (
          <div className="loading-screen">
            <div className="loading-card" role="status" aria-live="polite">
              <div className={`loading-mark${loadingSlow ? " is-slow" : ""}`} aria-hidden="true">
                <span className="loading-ring" />
                <svg viewBox="0 0 64 64" width="44" height="44">
                  <path d="M6 52 L26 18 L30 22 L34 18 L58 52 Z" fill="currentColor" />
                  <path d="M26 18 L30 22 L34 18 L32 15 L28 15 Z" fill="#f96d4b" />
                </svg>
              </div>
              <p className="loading-brand">Magnovac</p>
              <h1 className="loading-title">{loadingSlow ? "Server belum terhubung" : "Memuat data pemantauan"}</h1>
              <p className="loading-text">
                {loadingSlow
                  ? "Aplikasi mencoba menghubungkan ulang setiap 5 detik. Periksa koneksi internet Anda."
                  : "Menghubungkan ke server Magnovac…"}
              </p>
              {loadingSlow && (
                <div className="loading-actions">
                  <button type="button" className="loading-retry" onClick={() => void loadInitial()}>
                    Coba lagi
                  </button>
                  <a className="loading-official" href="https://magma.esdm.go.id" target="_blank" rel="noopener noreferrer">
                    Info resmi: magma.esdm.go.id
                  </a>
                </div>
              )}
            </div>
          </div>
        ) : (
          <ObservatoryPages
            data={dashboard}
            content={content}
            scenarios={scenarios}
            activePage={activePage}
            onNavigatePage={(p) => {
              const go = () => {
                setActivePage(p);
                // "instant": html memakai scroll-behavior smooth, yang bertabrakan dengan animasi geser
                window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
              };
              if (p === activePage) go();
              else slideTo(go, dirByIndex(PAGE_ORDER, activePage, p));
            }}
            detailTab={detailTab}
            onDetailTabChange={(t) => {
              if (t === detailTab) return;
              slideTo(() => {
                setDetailTab(t);
                // Pindah tab saat sudah menggulir jauh: bawa warga ke awal panel baru, bukan ke tengahnya
                const nav = document.querySelector(".detail-subtabs--gliding");
                const top = nav ? nav.getBoundingClientRect().top : 0;
                if (top < 0) window.scrollBy({ top: top - 8, behavior: canSlide() ? ("instant" as ScrollBehavior) : "smooth" });
              }, dirByIndex(DETAIL_TAB_ORDER, detailTab, t));
            }}
            focusAgri={focusAgri}
            onToggleAgri={setFocusAgri}
            evacuationSimOn={evacuationSimOn}
            onToggleEvacuationSim={handleToggleEvacuation}
            gamificationOn={gamificationOn}
            onToggleGamification={handleToggleGamification}
            spinPaused={spinPaused}
            onToggleSpin={() => setSpinPaused((p) => !p)}
            userCoords={userCoords}
            onUserCoordsChange={setUserCoords}
            geoInfo={geoInfo}
            lastUpdatedText={lastUpdatedText}
            onModeChange={(m) => void handleModeChange(m)}
            onReplayControl={handleReplayControl}
            onManualLivePoll={handleManualLivePoll}
            onSendIotTest={handleSendIotTest}
            onAddDevice={handleAddDevice}
            onDeleteDevice={handleDeleteDevice}
            onAddEvacuationPost={handleAddEvacuationPost}
            onDeleteEvacuationPost={handleDeleteEvacuationPost}
            onAddShelterZone={handleAddShelterZone}
            onDeleteShelterZone={handleDeleteShelterZone}
            adminSession={adminSession}
            onAdminLogin={handleAdminLogin}
            onAdminLogout={handleAdminLogout}
            alerts={alerts}
            adminAlerts={adminAlerts}
            alertMetrics={alertMetrics}
            onAckAlert={handleAckAlert}
            onCreateAlert={handleCreateAlert}
            tasks={tasks}
            taskSummary={taskSummary}
            onCreateTask={handleCreateTask}
            onUpdateTaskStatus={handleUpdateTaskStatus}
            onDeleteTask={handleDeleteTask}
            earthquakes={earthquakes}
            eqLoading={eqLoading}
            onFilterEarthquakes={loadEarthquakes}
            myLocGeohazard={myLocGeohazard}
            visuals={visuals}
            helicorders={helicorders}
            notices={notices}
            groundMovements={groundMovements}
            geohazardOverview={geohazardOverview}
            liveLevels={liveLevels}
            adminOverview={adminOverview}
            incidentReports={incidentReports}
            incidentTotalsAll={incidentTotalsAll}
            incidentTotalsVerified={incidentTotalsVerified}
            onCreateIncidentReport={handleCreateIncidentReport}
            onUpdateIncidentVerification={handleUpdateIncidentVerification}
            onDeleteIncidentReport={handleDeleteIncidentReport}
            officers={officers}
            onCreateOfficer={handleCreateOfficer}
            onUpdateOfficer={handleUpdateOfficer}
            onDeleteOfficer={handleDeleteOfficer}
            onNotify={showToast}
            speech={speech}
          />
        )}
      </main>

      <footer className={`site-footer ${activePage === "explorer" ? "site-footer--explorer" : ""}`}>
        <strong>Magnovac</strong> — Kenali Risikonya, Siapkan Responsnya • Sumber data:{" "}
        <strong>MAGMA Indonesia, PVMBG</strong> (bukan kanal peringatan resmi PVMBG).
      </footer>

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          {String(toast)}
        </div>
      )}
    </div>
  );
}
