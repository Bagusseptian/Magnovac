export type DataMode = "LIVE" | "SIMULATION";
export type NavBlock = "pantauan" | "evakuasi" | "edukasi" | "gamifikasi";

export interface HazardZone {
  level: number;
  radius_km: number;
  sectors: string;
  recommendation: string;
}

export interface EvacuationPost {
  name: string;
  distance_km: number;
  route: string;
  capacity: number;
  lat?: number | null;
  lon?: number | null;
}

export interface AgriThreshold {
  ash_mm: number;
  water_turbidity_risk: string;
  warning_active: boolean;
}

export interface QuakeTypeStat {
  quake_type: string;
  count: number;
  amp_min_mm: number;
  amp_max_mm: number;
  duration_range_sec: string;
}

export interface DailyQuakePoint {
  date: string;
  tektonik_jauh: number;
  tektonik_lokal?: number;
  vulkanik_dangkal: number;
  vulkanik_dalam?: number;
  hybrid: number;
  low_freq: number;
  guguran: number;
  hembusan: number;
  lainnya?: number;
}

export interface QuakeTrendCategory {
  key: string;
  label: string;
  meaning: string;
  recent_avg: number;
  baseline_avg: number;
  ratio: number | null;
  direction: "NAIK" | "TURUN" | "STABIL";
}

/** Olahan Magnovac dari laporan VAR PVMBG (backend app/quake_trend.py). Bukan status resmi. */
export interface QuakeTrend {
  status: "MENINGKAT" | "STABIL" | "MENURUN" | "DATA_KURANG";
  headline: string;
  report_days: number;
  recent_dates: string[];
  baseline_from: string;
  baseline_to: string;
  baseline_days: number;
  categories: QuakeTrendCategory[];
  actions: string[];
  disclaimer: string;
}

export interface ClimatologyInfo {
  weather: string;
  wind_speed_label: string;
  wind_speed_kmh: number | null;
  wind_direction_label: string;
  official_wind_text?: string;
  wind_source?: string;
  wind_model_time?: string;
  wind_attribution?: string;
  temp_c: string;
  humidity_pct: string;
  pressure_mmhg: string;
  period_label: string;
  author: string;
  visual_observation?: string;
}

export interface VonaInfo {
  color_code: "GREEN" | "YELLOW" | "ORANGE" | "RED" | null;
  issued_at: string;
  ash_cloud: string;
  summary: string;
  source_url: string;
}

export interface EruptionMetrics {
  lava_avalanche_count: number;
  lava_max_distance_m: number;
  river_sectors: string;
  ash_column_m: number;
  visual_photo_url: string;
  visual_photo_caption?: string;
  elevation_m: number;
  volcano_coords_label: string;
}

export interface SeismographReading {
  amplitude_mm: number;
  frequency_hz: number;
  quake_count_6h: number;
  dominant_event: string;
  is_illustrative: boolean;
  quake_breakdown?: QuakeTypeStat[];
  quake_history_series?: DailyQuakePoint[];
  climatology?: ClimatologyInfo;
  vona?: VonaInfo;
  eruption?: EruptionMetrics;
  quake_trend?: QuakeTrend | null;
}

export interface ShelterSuggestion {
  name: string;
  sector: string;
  min_distance_km: number;
  notes: string;
}

export interface ParameterSet {
  id: string;
  volcano_id: string;
  volcano_name: string;
  region: string;
  level: number;
  level_label: string;
  hazard_zones: HazardZone[];
  evacuation_posts: EvacuationPost[];
  shelter_zones?: ShelterSuggestion[];
  wind_direction_deg: number;
  wind_direction_label: string;
  ash_dispersion_sectors: string[];
  agri_thresholds: AgriThreshold;
}

export interface CurrentState {
  volcano_id: string;
  volcano_name: string;
  mode: DataMode;
  report_id: string;
  confirmed_level: number;
  level_label: string;
  pending_level: number | null;
  pending_streak: number;
  previous_level: number | null;
  level_delta: number;
  observed_at: string;
  fetched_at: string;
  stale_minutes: number;
  is_stale: boolean;
  fetch_error: string | null;
  activity_summary: string;
  wind_status: string;
  ash_impact_status: string;
  iot_trigger_active: boolean;
  agri_warning_active: boolean;
  anomaly_flag: boolean;
  seismograph: SeismographReading;
  official_recommendation?: string;
  source_attribution?: string;
  updated_at: string;
}

export interface EventItem {
  event_id: string;
  volcano_id: string;
  mode: DataMode;
  event_type: string;
  urgency: string;
  level: number;
  pattern: string;
  message: string;
  issued_at: string;
  expires_at: string;
}

export interface DeviceItem {
  device_id: string;
  volcano_id: string;
  location_label: string;
  status: "ONLINE" | "OFFLINE";
  last_ack_at: string | null;
  last_ack_event_id: string | null;
  last_mode: DataMode;
  last_level: number;
  rssi: number | null;
  last_seen_at: string | null;
}

export interface ReplayStatus {
  scenario_id: string;
  scenario_title: string;
  playing: boolean;
  speed: 1 | 10 | 60;
  current_step: number;
  total_steps: number;
  current_step_label: string;
}

export interface DashboardPayload {
  active_mode: DataMode;
  parameter_set: ParameterSet;
  current_state: CurrentState;
  devices: DeviceItem[];
  events: EventItem[];
  replay: ReplayStatus;
  mqtt_connected: boolean;
  /** Teks rekomendasi level aktif: PVMBG (Live, sama dengan laporan VAR) atau skenario (Simulasi). Kosong bila tidak terverifikasi. */
  official_recommendation?: string;
  danger_zones?: DangerZones | null;
}

/** Zona bahaya yang dibaca dari teks rekomendasi PVMBG (backend/app/danger_zones.py). */
export interface DangerSector {
  label: string;
  /** Busur searah jarum jam [mulai, akhir], derajat dari utara. */
  arcs: [number, number][];
  km: number;
  rivers: string[];
  sentence: string;
}

export interface DangerZones {
  radius_km: number | null;
  radius_sentence: string;
  sectors: DangerSector[];
  crater_only: boolean;
  max_km: number | null;
}

export interface ScenarioSummary {
  scenario_id: string;
  title: string;
  description: string;
}

export interface EvacuationScenario {
  id: string;
  title: string;
  target_level: number;
  assembly_point: string;
  safe_route: string;
  steps: string[];
}

export interface VideoItem {
  id: string;
  title: string;
  duration: string;
  status: string;
  status_label: string;
  caption_summary: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
}

export interface ContentBundle {
  edukasi: {
    sebelum: string[];
    saat: string[];
    sesudah: string[];
  };
  impacts: {
    lingkungan: string;
    kesehatan: string;
    infrastruktur: string;
    sumber_air: string;
  };
  agri: {
    tanaman: string;
    ternak: string;
    mesin: string;
    pembersihan: string;
  };
  videos: VideoItem[];
  sources: string[];
  evakuasi: {
    checklist: string[];
  };
  evacuation_scenarios: EvacuationScenario[];
  kuis: QuizQuestion[];
}

export interface AdminSession {
  authenticated: boolean;
  username?: string | null;
  role?: string | null;
  scope?: string | null;
  expires_at?: string | null;
}

export interface AlertAck {
  id: string;
  alert_id: string;
  recipient_name: string;
  area_label: string;
  condition_status: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";
  notes: string;
  lat?: number | null;
  lon?: number | null;
  acknowledged_at: string;
  response_time_sec: number;
}

export interface SmartAlert {
  id: string;
  volcano_id: string;
  volcano_code?: string | null;
  volcano_name: string;
  level: number;
  source_type: string;
  title: string;
  summary: string;
  official_recommendation: string;
  source_attribution: string;
  target_area: string;
  target_recipients: number;
  target_lat?: number | null;
  target_lon?: number | null;
  target_radius_km?: number;
  distance_km?: number | null;
  is_targeted_to_you?: boolean;
  you_acknowledged?: boolean;
  your_condition?: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN" | null;
  mode: DataMode;
  issued_at: string;
  closed_at?: string | null;
  ack_count: number;
  ack_safe?: number;
  ack_evacuating?: number;
  ack_need_help?: number;
  ack_ratio_pct: number;
  avg_response_sec: number;
  recent_acks: AlertAck[];
}

export interface AlertMetrics {
  total_alerts: number;
  total_acks: number;
  overall_ack_ratio_pct: number;
  avg_response_sec: number;
}

export interface MitigationTask {
  id: string;
  volcano_id: string;
  title: string;
  assignee: string;
  target_area: string;
  priority: "TINGGI" | "SEDANG" | "RENDAH";
  status: "BELUM" | "PROSES" | "SELESAI";
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface MitigationSummary {
  total: number;
  belum: number;
  proses: number;
  selesai: number;
}

export interface EarthquakeItem {
  id: string;
  title: string;
  occurred_at: string;
  magnitude: number | null;
  depth_km: number | null;
  lat: number | null;
  lon: number | null;
  region: string;
  nearest_city?: string;
  intensity?: string;
  tsunami_potential?: string;
  recommendation?: string;
  thumbnail_url?: string | null;
  summary: string;
  source_url?: string | null;
  source_attribution: string;
}

export interface VisualStationItem {
  id: string;
  volcano_code: string;
  volcano_name: string;
  station: string;
  sensor: string;
  captured_at: string;
  image_url: string;
  source_attribution: string;
}

export interface HelicorderItem {
  id: number;
  volcano_code: string;
  volcano_name: string;
  scnl: string;
  station: string;
  channel: string;
  image_url: string;
  source_attribution: string;
}

export interface VolcanoNoticeItem {
  id: string;
  kind: "VEN" | "VONA";
  volcano_code: string;
  volcano_name: string;
  issued_at: string;
  status_or_code: string;
  summary: string;
  official_recommendation: string;
  lat?: number | null;
  lon?: number | null;
  photo_url?: string | null;
  share_url?: string | null;
  source_attribution: string;
}

export interface VolcanoLevelItem {
  name: string;
  normalized: string;
  level: number;
  status: string;
  date: string;
}

export interface IncidentReport {
  id: string;
  volcano_code: string;
  area_label: string;
  lat?: number | null;
  lon?: number | null;
  deaths: number;
  missing: number;
  injured: number;
  evacuated: number;
  safe_count: number;
  shelter_name: string;
  notes: string;
  source_note: string;
  verification: "BELUM_TERVERIFIKASI" | "TERVERIFIKASI";
  reported_by: string;
  reported_at: string;
  updated_at: string;
}

export interface IncidentTotals {
  reports: number;
  deaths: number;
  missing: number;
  injured: number;
  evacuated: number;
  safe_count: number;
}

export interface AdminAckRow {
  id: string;
  alert_id: string;
  volcano_name: string;
  volcano_code: string;
  recipient_name: string;
  area_label: string;
  condition_status: "AMAN" | "SIAGA_EVAKUASI" | "BUTUH_BANTUAN";
  notes: string;
  lat?: number | null;
  lon?: number | null;
  distance_to_volcano_km?: number | null;
  acknowledged_at: string;
}

export interface AdminOverview {
  scope: string;
  ack_summary: {
    total: number;
    aman: number;
    siaga_evakuasi: number;
    butuh_bantuan: number;
  };
  need_help: AdminAckRow[];
  recent_acks: AdminAckRow[];
  incident_totals_all: IncidentTotals;
  incident_totals_verified: IncidentTotals;
  elevated_volcanoes: VolcanoLevelItem[];
  geohazard_overview: GeohazardOverview | null;
}

export interface GroundMovementItem {
  id: string;
  title: string;
  reporter: string;
  occurred_at: string;
  lat: number | null;
  lon: number | null;
  province: string;
  city: string;
  district: string;
  vulnerability: string;
  recommendation: string;
  share_url?: string | null;
  source_attribution: string;
}

export interface PressReleaseItem {
  id: string;
  title: string;
  date: string;
  author: string;
  letter_number: string;
  volcano_name?: string | null;
  thumbnail_url?: string | null;
  detail_url?: string | null;
  source_attribution: string;
}

export interface GeohazardOverview {
  ok: boolean;
  fetched_at: string;
  source_attribution: string;
  level_counts: Array<{ level: number; status: string; count: number }>;
  statistics: { var?: number; ven?: number; vona?: number };
  rektek: Record<string, { date?: string; context?: string; url?: string }>;
  press_releases: PressReleaseItem[];
}

export interface GeohazardMyLocation {
  ok: boolean;
  is_stale?: boolean;
  stale_minutes?: number;
  fetched_at?: string;
  source_attribution?: string;
  data?: {
    success?: boolean;
    data?: {
      provinsi?: string;
      kab_kota?: string;
      volcano?: {
        namobj?: string;
        remark?: string;
        indga?: number;
      } | null;
      ground_movement?: {
        unsur?: string;
        keterangan?: string;
        wilayah?: string;
      } | null;
    };
  };
}

export interface OfficerAccount {
  username: string;
  display_name: string;
  scope: string;
  source: "ENV" | "DASBOR";
  active: boolean;
  created_at?: string | null;
  created_by?: string | null;
}
