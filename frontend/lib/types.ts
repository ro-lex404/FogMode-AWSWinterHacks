export type TransferProfile =
  | "solo_light"
  | "family_luggage"
  | "elderly_wheelchair"
  | "inter_station_cab";

export type TelemetryMode = "REPLAY" | "LIVE";

export type RiskState = "SAFE" | "AT_RISK" | "MISSED";

export type TelemetryConfidence = "HIGH" | "DEGRADED" | "STALE";

export type DataSourceType = "LIVE_API" | "REPLAY_SIMULATION" | "FALLBACK_CACHE";

export type ReplayScenarioName =
  | "NORMAL"
  | "FOG_SPIKE"
  | "TELEMETRY_DROPOUT"
  | "MISSED_CONNECTION"
  | "RECOVERED";

export type FallbackSourceType =
  | "LIVE_DEPARTURE"
  | "CURATED_FALLBACK"
  | "SCHEDULED_BUS";

export interface FallbackRoute {
  route_key: string;
  departure_time: string;
  service_name: string;
  mode: "TRAIN" | "BUS" | string;
  duration_mins: number;
  station_note: string;
  source?: FallbackSourceType | string;
  platform?: string | null;
  delay_minutes?: number | null;
  terminus?: string | null;
  status?: string | null;
  terminus_mismatch?: boolean;
}

export interface NotificationDecision {
  should_notify: boolean;
  reason: "INITIAL_RISK" | "WORSENED" | "RECOVERED" | null;
  previous_notified_state: RiskState | null;
  new_notified_state: RiskState;
}

export interface EvaluationResult {
  risk_state: RiskState;
  margin_mins: number;
  effective_arrival: string;
  earliest_reachable_departure: string;
  transfer_buffer_mins: number;
  base_transfer_mins: number;
  profile_modifier_mins: number;
  reported_delay_mins: number;
  telemetry_age_mins: number;
  staleness_penalty_mins: number;
  telemetry_confidence: TelemetryConfidence;
  notification: NotificationDecision;
  fallbacks: FallbackRoute[];
}

export interface TelemetrySnapshot {
  train_number: string;
  reported_delay_mins: number;
  last_ping_timestamp: string;
  source: string;
  data_source: DataSourceType;
  last_station: string;
  scenario_step: number | null;
  scenario_name: string | null;
  note: string;
  fallback_used: boolean;
}

export interface AlertDispatchResult {
  sent: boolean;
  dry_run: boolean;
  reason?: string;
  message_id: string | null;
  subject?: string;
  message?: string;
}

export type AgentSynthesizer =
  | "BEDROCK_NOVA_MICRO"
  | "GEMINI_FLASH_LITE"
  | "DETERMINISTIC_FALLBACK"
  | string;

export interface IndicativeFare {
  min_inr: number;
  max_inr: number;
  classes_label: string;
  source: "ESTIMATED_DISTANCE" | string;
  disclaimer: string;
}

export interface AgentConnectionOption {
  train_number: string;
  train_name: string;
  departure_iso: string;
  arrival_iso: string;
  date_label: string;
  departure_label: string;
  arrival_label: string;
  duration_min: number;
  distance_km: number;
  train_type: string;
  total_halts: number;
  run_days: string[];
  source: "RAILRADAR_BETWEEN" | "FIXTURE_BETWEEN" | "CURATED_FALLBACK" | string;
  indicative_fare?: IndicativeFare;
}

export interface BoardingPoint {
  code: string;
  name: string;
  state: string;
  distance_km: number;
  is_primary_junction: boolean;
  platform: string | null;
  maps_url: string;
}

export interface FaqSnippet {
  id: string;
  question: string;
  answer: string;
}

export interface AgentBrief {
  trigger_state: string;
  synthesizer: AgentSynthesizer;
  summary: string;
  next_connections: AgentConnectionOption[];
  boarding_points: BoardingPoint[];
  faq_used: FaqSnippet[];
  generated_at: string;
}

export interface AgentAssistPayload {
  trip_id?: string;
  junction_code?: string;
  destination_code?: string;
  earliest_iso?: string;
  question?: string;
  user_lat?: number;
  user_lng?: number;
  include_live_lookup?: boolean;
  telemetry_mode?: TelemetryMode;
}

export interface RoutesBetweenTrain {
  train_number: string;
  train_name: string;
  train_type: string;
  departure_iso: string;
  arrival_iso: string;
  departure_label: string;
  arrival_label: string;
  date_label: string;
  duration_min: number;
  distance_km: number;
  run_days: string[];
  source: "RAILRADAR_BETWEEN" | "FIXTURE_BETWEEN" | "CURATED_FALLBACK" | string;
  fare: IndicativeFare;
}

export interface NearestHubOption {
  code: string;
  name: string;
  distance_km: number;
}

export interface RoutesBetweenResponse {
  from_code: string;
  to_code: string;
  source: "RAILRADAR_BETWEEN" | "FIXTURE_BETWEEN" | "CURATED_FALLBACK" | "NONE" | string;
  direct_trains: RoutesBetweenTrain[];
  nearest_destination_hubs: NearestHubOption[];
}

export type TripType = "CONNECTION" | "DIRECT";

export interface TripRecord {
  trip_id: string;
  trip_type?: TripType;
  user_email: string;
  leg1_train: string;
  leg2_train: string;
  leg1_scheduled_arrival: string;
  leg2_scheduled_departure: string;
  junction_code: string;
  destination_code: string;
  transfer_profile: TransferProfile;
  base_transfer_mins: number;
  delay_threshold_min?: number;
  telemetry_mode: TelemetryMode;
  replay_step: number;
  active: boolean;
  current_state: RiskState;
  last_notified_state: RiskState | null;
  last_notified_at: string | null;
  margin_mins: number;
  telemetry_confidence: TelemetryConfidence;
  agent_brief?: AgentBrief | null;
  last_updated_at: string;
}

export interface TripApiResponse {
  trip: TripRecord;
  evaluation: EvaluationResult;
  telemetry: TelemetrySnapshot;
  data_source?: DataSourceType;
  alert?: AlertDispatchResult;
  subscription?: {
    subscribed: boolean;
    dry_run: boolean;
    email?: string;
  } | null;
}

export interface CreateTripPayload {
  trip_type?: TripType;
  leg1_train: string;
  leg2_train: string;
  leg1_scheduled_arrival: string;
  leg2_scheduled_departure: string;
  junction_code: string;
  destination_code: string;
  transfer_profile: TransferProfile;
  base_transfer_mins?: number;
  delay_threshold_min?: number;
  user_email?: string;
  telemetry_mode: TelemetryMode;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  scenarioLabel: string;
  riskState: RiskState;
  previousNotifiedState: RiskState | null;
  newNotifiedState: RiskState;
  marginMins: number;
  confidence: TelemetryConfidence;
  shouldNotify: boolean;
  reason: NotificationDecision["reason"];
  dryRun: boolean;
  suppressedType: "NONE" | "DUPLICATE" | "HYSTERESIS" | "INITIAL_SAFE";
  note: string;
}
