export type DataMode = "LIVE" | "SIMULATION";
export type UserProfile = "anak" | "dewasa" | "disabilitas";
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
  vulkanik_dangkal: number;
  hybrid: number;
  low_freq: number;
  guguran: number;
  hembusan: number;
}

export interface ClimatologyInfo {
  weather: string;
  wind_speed_label: string;
  wind_speed_kmh: number;
  wind_direction_label: string;
  temp_c: string;
  humidity_pct: string;
  pressure_mmhg: string;
  period_label: string;
  author: string;
  visual_observation?: string;
}

export interface VonaInfo {
  color_code: "GREEN" | "YELLOW" | "ORANGE" | "RED";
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
  response?: ResponseSummary | null;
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
  steps: Record<UserProfile, string[]>;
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
  profile: UserProfile;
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

// --- Acknowledgement + Mitigation Tracker (backend: app/response.py) ---
export type TaskStatus = "TODO" | "DOING" | "DONE";

export interface RecipientItem {
  recipient_id: string;
  volcano_id: string;
  name: string;
  role: string;
  area: string;
}

export interface AckSummary {
  event_id: string;
  event_message: string;
  issued_at: string;
  recipients_total: number;
  acked: number;
  ack_rate: number;
  median_ack_seconds: number | null;
  pending: RecipientItem[];
  acked_recipients: RecipientItem[];
}

export interface TaskItem {
  task_id: string;
  volcano_id: string;
  event_id: string | null;
  mode: DataMode;
  title: string;
  assignee: string;
  due_at: string | null;
  status: TaskStatus;
  note: string;
  updated_at: string;
}

export interface ResponseSummary {
  latest_ack: AckSummary | null;
  tasks_total: number;
  tasks_done: number;
  tasks: TaskItem[];
  recipients: RecipientItem[];
}
