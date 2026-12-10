import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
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
  MitigationSummary,
  MitigationTask,
  ScenarioSummary,
  SmartAlert,
  UserProfile,
  VisualStationItem,
  VolcanoNoticeItem,
} from "./types";
import { useSpeech } from "./hooks/useSpeech";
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
  const [profile, setProfile] = useState<UserProfile>("dewasa");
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
  const [citizenToken] = useState<string>(() => getOrCreateCitizenToken());
  const prevLevelRef = useRef<number | null>(null);
  const speech = useSpeech();

  const geoInfo = useMemo(() => {
    const merapiLvl = dashboard?.current_state.confirmed_level ?? 3;
    const merapiWind = dashboard?.parameter_set.wind_direction_deg ?? 0;
    const res = evaluateImpactVolcanoes(userCoords, merapiLvl, merapiWind);
    return {
      nearestName: res.closestFallback.volcano.name,
      merapiDistanceKm: res.merapiEval.distanceKm,
      bearingFromMerapi: res.merapiEval.bearingFromVolcano,
      impactVolcanoes: res.impactVolcanoes,
      closestFallback: res.closestFallback,
    };
  }, [userCoords, dashboard]);

  useEffect(() => {
    document.documentElement.setAttribute("data-profile", profile);
  }, [profile]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const loadContent = useCallback(async (selectedProfile: UserProfile) => {
    const res = await fetch(`${API_BASE}/api/content?profile=${selectedProfile}`);
    if (res.ok) {
      setContent((await res.json()) as ContentBundle);
    }
  }, []);

  const loadAlertsAndTasks = useCallback(async () => {
    try {
      const [alRes, tkRes] = await Promise.all([
        fetch(`${API_BASE}/api/alerts`),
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

  const loadInitial = useCallback(async () => {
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
  }, [loadAlertsAndTasks]);

  const loadMagmaV2Feeds = useCallback(async () => {
    try {
      const [visRes, helRes, notRes, gmRes, ovRes] = await Promise.all([
        fetch(`${API_BASE}/api/v2/visuals`),
        fetch(`${API_BASE}/api/v2/helicorders`),
        fetch(`${API_BASE}/api/v2/volcano/notices`),
        fetch(`${API_BASE}/api/v2/ground-movements`),
        fetch(`${API_BASE}/api/v2/geohazard-overview`),
      ]);
      if (visRes.ok) {
        const j = (await visRes.json()) as { items?: VisualStationItem[] };
        if (Array.isArray(j.items)) setVisuals(j.items);
      }
      if (helRes.ok) {
        const j = (await helRes.json()) as { items?: HelicorderItem[] };
        if (Array.isArray(j.items)) setHelicorders(j.items);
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
  }, [loadInitial, loadEarthquakes, loadMagmaV2Feeds]);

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
          (err) => {
            if (cancelled || err.code === 1) return;
            fetch(`${API_BASE}/api/geolocate`)
              .then((res) => (res.ok ? res.json() : null))
              .then((ip) => {
                if (!cancelled && ip && ip.ok && typeof ip.lat === "number") {
                  setUserCoords({ lat: ip.lat, lon: ip.lon, label: ip.label || "Lokasi Jaringan" });
                }
              })
              .catch(() => {});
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
    void loadContent(profile);
  }, [loadContent, profile]);

  useEffect(() => {
    const es = new EventSource(`${API_BASE}/api/stream`);
    es.onmessage = (event) => {
      try {
        const next = JSON.parse(event.data) as DashboardPayload;
        setDashboard(next);
        void loadAlertsAndTasks();
      } catch {
        // Keepalive
      }
    };
    return () => es.close();
  }, []);

  useEffect(() => {
    if (!dashboard) return;
    const lvl = dashboard.current_state.confirmed_level;
    const label = dashboard.current_state.level_label;
    if (prevLevelRef.current !== null && prevLevelRef.current !== lvl) {
      const announcement = `Perubahan status: ${dashboard.current_state.volcano_name} kini berstatus ${label}, Level ${lvl}.`;
      setLiveAnnouncement(announcement);
      if (profile === "disabilitas") {
        speech.speak(announcement);
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(lvl >= 3 ? [250, 120, 250] : [180]);
        }
      }
    }
    prevLevelRef.current = lvl;
  }, [dashboard, profile, speech]);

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
      return { ok: false, error: json.detail || "Login petugas gagal." };
    } catch {
      return { ok: false, error: "Gagal terhubung ke server autentikasi." };
    }
  };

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
      showToast(
        payload.already_acknowledged
          ? "Status kondisi Anda diperbarui (tanpa menggandakan jumlah konfirmasi)"
          : "Konfirmasi penerimaan & kondisi Anda tercatat"
      );
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    showToast(err.detail || "Gagal mencatat konfirmasi");
    return false;
  };

  const handleCreateAlert = async (payload: {
    volcano_id: string;
    volcano_name: string;
    level: number;
    title: string;
    summary: string;
    official_recommendation: string;
    target_area: string;
    target_recipients: number;
    mode: DataMode;
  }): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/alerts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, source_type: "MANUAL_ADMIN" }),
    });
    if (res.ok) {
      await loadAlertsAndTasks();
      showToast("Smart Alert dikirim ke warga & relawan");
      return true;
    }
    return false;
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
      const err = (await res.json()) as { detail?: string };
      showToast(err.detail || "Gagal mengirim uji notifikasi");
    }
  };

  const handleAddDevice = async (
    deviceId: string,
    locationLabel: string,
    status: "ONLINE" | "OFFLINE"
  ): Promise<boolean> => {
    const res = await adminFetch(`${API_BASE}/api/devices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        location_label: locationLabel,
        status,
        volcano_id: dashboard?.current_state.volcano_id || "merapi",
      }),
    });
    if (res.ok) {
      const next = (await res.json()) as DashboardPayload;
      setDashboard(next);
      showToast(`Perangkat ${deviceId} berhasil ditambahkan`);
      return true;
    }
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    showToast(err.detail || "Gagal menambahkan perangkat");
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
      const err = (await res.json()) as { detail?: string };
      showToast(err.detail || "Gagal menghapus perangkat");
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
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    showToast(err.detail || "Gagal menambahkan pos evakuasi");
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
      const err = (await res.json()) as { detail?: string };
      showToast(err.detail || "Gagal menghapus pos evakuasi");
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
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    showToast(err.detail || "Gagal menambahkan saran zona berlindung");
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
      const err = (await res.json()) as { detail?: string };
      showToast(err.detail || "Gagal menghapus zona berlindung");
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
    ? `Data terakhir diperbarui ${dashboard.current_state.stale_minutes} menit lalu`
    : dashboard?.current_state.fetched_at
      ? `Diperbarui pukul ${new Date(dashboard.current_state.fetched_at).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })} WIB`
      : "Memuat pembaruan data";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Langsung ke isi utama
      </a>

      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <main id="main-content" tabIndex={-1} className="app-main">
        {!dashboard ? (
          <div className="loading-screen" role="status" aria-label="Memuat data pemantauan gunung api">
            <div className="loading-skeleton-card">
              <div className="skeleton-orb" />
              <div className="skeleton-line skeleton-line--lg" />
              <div className="skeleton-line skeleton-line--md" />
              <p className="prose-block" style={{ color: "#dce7ff", marginTop: "12px" }}>
                Memuat data pemantauan Magnovac...
              </p>
            </div>
          </div>
        ) : (
          <ObservatoryPages
            data={dashboard}
            content={content}
            profile={profile}
            onProfileChange={setProfile}
            scenarios={scenarios}
            activePage={activePage}
            onNavigatePage={(p) => {
              setActivePage(p);
              window.scrollTo(0, 0);
            }}
            detailTab={detailTab}
            onDetailTabChange={setDetailTab}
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
          {toast}
        </div>
      )}
    </div>
  );
}
