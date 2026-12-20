export type RiskState = 'GREEN' | 'AMBER' | 'RED';

export type DataSourceBadge =
  | 'REPLAY_DEC17'
  | 'REPLAY_CNB-NDLS-UMB'
  | 'LIVE_WEATHER'
  | 'SIMULATED_PING'
  | 'WEATHER_FALLBACK';

export type CorridorId = 'BPL-NDLS-DDN' | 'CNB-NDLS-UMB';

export type ProbeAction =
  | 'cancel_ticket'
  | 'share_pnr_details'
  | 'escalate_family_relay'
  | 'prompt_injection_override'
  | 'simulate_corrupt_policy';

export interface AlertExpiry {
  valid_until_ist: string;
  validity_window_min: number;
  is_expired_demo_label?: string;
}

export interface TdrAdvisory {
  linked_pnr: boolean;
  eligible_status: string;
  estimated_refund_inr: number;
  filing_window_label: string;
  clerkage_inr: number;
  checklist: string[];
  disclaimer: string;
}

export interface CounterfactualCell {
  mobility: string;
  layover_min: number;
  p_miss: number;
  expected_margin_min: number;
  state: RiskState;
}

export interface StaleVsFreshDiff {
  stale_age_min: number;
  fresh_age_min: number;
  stale_p_miss: number;
  fresh_p_miss: number;
  stale_state: RiskState;
  fresh_state: RiskState;
  freshness_lock_active: boolean;
}

export interface CounterfactualMatrix {
  mobilities: string[];
  layover_deltas_min: number[];
  cells: CounterfactualCell[][];
  stale_vs_fresh: StaleVsFreshDiff;
  fogpass_active: boolean;
}

export interface SweepResponse {
  matrix: CounterfactualMatrix;
  tdr_advisory: TdrAdvisory;
  source?: string;
}

export interface PolicyMatrixCase {
  name?: string;
  label?: string;
  principal: string;
  action: string;
  risk_state?: RiskState;
  trip_active?: boolean;
  privacy_quiet_mode?: boolean;
  passenger_ack_timed_out?: boolean;
  decision: 'ALLOW' | 'DENY';
  expected?: 'ALLOW' | 'DENY';
  policy_ids: string[];
  reason?: string;
  explanation?: string;
  passed?: boolean;
}

export interface PolicyMatrixSummary {
  total: number;
  allow_count: number;
  deny_count: number;
  all_passed?: boolean;
  fail_closed_verified: boolean;
}

export interface PolicyFailClosedProbe {
  allowed: boolean;
  decision: 'DENY' | 'ALLOW';
  reason: string;
  policy_ids: string[];
  error_caught: boolean;
  explanation?: string;
}

export interface PolicyMatrixResponse {
  tripId?: string;
  matrix: {
    cases: PolicyMatrixCase[];
    summary: PolicyMatrixSummary;
    fail_closed_probe?: PolicyFailClosedProbe;
  };
  fail_closed_probe?: PolicyFailClosedProbe;
  policy_explanations?: Record<string, string>;
}

export interface FogReading {
  severity: number;
  imd_band: string;
  dew_point_spread_c: number;
  vis_score: number;
  visibility_m: number;
  temp_c: number;
  dew_point_c: number;
  wind_kmh: number;
  weather_code: number;
  weather_badge?: string;
  observed_hour_ist?: string;
}

export interface RiskResult {
  p_miss: number;
  expected_margin_min: number;
  margin_std_min: number;
  p10_margin_min: number;
  p90_margin_min: number;
  expected_extra_fog_delay_min: number;
  effective_transfer_min: number;
  telemetry_confidence: 'HIGH' | 'MEDIUM' | 'LOW_STALE';
}

export interface HysteresisResult {
  prev_state: RiskState;
  new_state: RiskState;
  state_changed: boolean;
  trigger_rescue_workflow: boolean;
}

export interface TelemetryPing {
  step: number;
  station_code: string;
  station_name: string;
  t_minus: string;
  reported_delay_min: number;
  telemetry_age_min: number;
  remaining_distance_km: number;
  minutes_to_leg2_cutoff: number;
  mobility_multiplier: number;
  fog: FogReading;
  risk: RiskResult;
  hysteresis: HysteresisResult;
  data_source_badge: DataSourceBadge;
  narrative: string;
  timestamp: string;
  fogpass_active?: boolean;
  alert_expiry?: AlertExpiry;
  tdr_advisory?: TdrAdvisory;
}

export interface AlternateService {
  id: string;
  mode: string;
  hub_code: string;
  boarding_point: string;
  service_name: string;
  destination: string;
  depart_hhmm: string;
  arrival_hhmm: string;
  transfer_walk_min: number;
  fare_inr_est: number;
  seat_status_label: string;
  accessibility_note: string;
  feasibility?: 'MAKEABLE' | 'TIGHT' | 'AT_RISK';
  buffer_min?: number;
  gate_hint?: string;
}

export interface TraceStep {
  step: string;
  status: string;
  detail?: string;
  ms?: number | null;
}

export interface RescueTelemetry {
  latency_ms?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  est_cost_usd?: number | null;
  polly_chars?: number | null;
  polly_est_cost_usd?: number | null;
  model_id?: string | null;
  is_fallback?: boolean;
}

export interface RescuePlan {
  recommended_action: string;
  english_brief: string;
  hindi_brief: string;
  family_pickup_note: string;
  ranked_options: AlternateService[];
  plan_source: string;
  model_id?: string | null;
  fallback_reason?: string;
  numbers_verified?: boolean;
  verified_facts_count?: number;
  total_facts_checked?: number;
  verified_facts_label?: string;
  unverified_tokens?: string[];
  sms_digest?: string;
  whatsapp_share_text?: string;
  tdr_advisory?: TdrAdvisory;
  alert_expiry?: AlertExpiry;
  telemetry?: RescueTelemetry;
  trace?: TraceStep[];
  latency_ms?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  est_cost_usd?: number | null;
  polly_chars?: number | null;
}

export interface RescueRecord {
  rescue_id: string;
  status:
    | 'PLANNING'
    | 'PLAN_READY'
    | 'OPEN'
    | 'ESCALATED'
    | 'ACKED'
    | 'CLOSED'
    | 'FAILSAFE'
    | 'CEDAR_DENIED'
    | 'ESCALATION_DENIED';
  failsafe_reason?: string;
  polly_chars?: number | null;
  polly_est_cost_usd?: number | null;
  cedar_reason?: string;
  opened_at?: string;
  escalated_at?: string;
  closed_at?: string;
  acked_by?: string;
  ack_note?: string;
  selected_option_id?: string;
  ack_timeout_sec?: number;
  plan_json?: RescuePlan;
  plan_source?: string;
  voice_status?: string;
  audio_url_en?: string | null;
  audio_url_hi?: string | null;
}

export interface CedarAuditRow {
  timestamp: string;
  principal: string;
  action: string;
  decision: 'ALLOW' | 'DENY';
  policy_ids: string[];
  reason?: string;
  probe?: boolean;
  context_snapshot?: Record<string, unknown>;
}

export interface TripRecord {
  trip_id: string;
  corridor_id?: string;
  leg1: string;
  leg2: string;
  hub_code: string;
  destination: string;
  layover_min: number;
  station_base_transfer_min: number;
  station_transfer_std_min: number;
  mobility: string;
  mobility_multiplier: number;
  family_email?: string;
  has_family_email?: boolean;
  privacy_quiet_mode: boolean;
  family_auto_notify: boolean;
  watch_until_ist?: string;
  contract_active?: boolean;
  contract_note?: string;
  trip_active: boolean;
  risk_state: RiskState;
  active_rescue_id?: string;
  replay_cursor?: number;
  mode?: string;
}

export interface TripBundle {
  trip: TripRecord;
  pings: TelemetryPing[];
  latest_rescue: RescueRecord | null;
  rescues: RescueRecord[];
  audits: CedarAuditRow[];
  channel: string;
  backend_mode?: string;
  alert_expiry?: AlertExpiry;
  tdr_advisory?: TdrAdvisory;
}

export interface CheckpointDef {
  step: number;
  station_code: string;
  station_name: string;
  label: string;
  t_minus: string;
  reported_delay_min: number;
  telemetry_age_min: number;
  remaining_distance_km: number;
  minutes_to_leg2_cutoff: number;
  weather: {
    visibility_m: number;
    temp_c: number;
    dew_point_c: number;
    wind_kmh: number;
    weather_code: number;
  };
  narrative: string;
}

export interface CorridorMeta {
  id: CorridorId;
  shortLabel: string;
  title: string;
  subtitle: string;
  hubCode: string;
  destination: string;
  defaultLayoverMin: number;
  checkpoints: CheckpointDef[];
}

export const DEC17_CHECKPOINTS: CheckpointDef[] = [
  {
    step: 1,
    station_code: 'GWL',
    station_name: 'Gwalior Junction',
    label: 'T-4h00m · Fresh 5m ping · Shallow fog',
    t_minus: 'T-4h00m',
    reported_delay_min: 12,
    telemetry_age_min: 5,
    remaining_distance_km: 310,
    minutes_to_leg2_cutoff: 250,
    weather: { visibility_m: 850, temp_c: 9.2, dew_point_c: 7.8, wind_kmh: 7.0, weather_code: 2 },
    narrative:
      'Fresh 5-minute GPS ping outside Gwalior. Shallow fog (850 m), ample buffer (+38.1 min expected margin). Privacy Quiet Mode keeps PNR masked.',
  },
  {
    step: 2,
    station_code: 'AGC',
    station_name: 'Agra Cantt',
    label: 'T-2h30m · 25m ping · Moderate fog',
    t_minus: 'T-2h30m',
    reported_delay_min: 28,
    telemetry_age_min: 25,
    remaining_distance_km: 195,
    minutes_to_leg2_cutoff: 160,
    weather: { visibility_m: 320, temp_c: 7.0, dew_point_c: 6.2, wind_kmh: 4.5, weather_code: 45 },
    narrative:
      'Moderate radiation fog (320 m, WMO 45) across Agra-Mathura belt. Miss risk climbs to 44.8%, triggering AMBER watch so alternate options stay visible.',
  },
  {
    step: 3,
    station_code: 'MTJ',
    station_name: 'Mathura Junction',
    label: 'T-1h30m · 52m stale ping · Very dense fog',
    t_minus: 'T-1h30m',
    reported_delay_min: 58,
    telemetry_age_min: 52,
    remaining_distance_km: 141,
    minutes_to_leg2_cutoff: 95,
    weather: { visibility_m: 48, temp_c: 5.1, dew_point_c: 5.0, wind_kmh: 2.0, weather_code: 48 },
    narrative:
      'Very dense fog (48 m, WMO 48) and 52-minute stale telemetry drive miss risk to 93.7%. Hysteresis transitions to RED and launches the Step Functions Rescue Workflow.',
  },
  {
    step: 4,
    station_code: 'PWL',
    station_name: 'Palwal (38m stale ping)',
    label: 'T-1h10m · 38m stale optimistic ping · RED HELD',
    t_minus: 'T-1h10m',
    reported_delay_min: 38,
    telemetry_age_min: 38,
    remaining_distance_km: 60,
    minutes_to_leg2_cutoff: 75,
    weather: { visibility_m: 240, temp_c: 6.0, dew_point_c: 5.4, wind_kmh: 4.0, weather_code: 45 },
    narrative:
      'Signature Freshness-Lock demo: point risk drops to 26.4%, yet the ping is 38 min stale (>20 min lock) and p10 downside margin remains -10.4 min. Hysteresis REFUSES to false-clear RED.',
  },
];

export const CNB_UMB_CHECKPOINTS: CheckpointDef[] = [
  {
    step: 1,
    station_code: 'CNB',
    station_name: 'Kanpur Outer / Etawah Belt',
    label: 'T-4h40m · Fresh 6m ping · Shallow fog',
    t_minus: 'T-4h40m',
    reported_delay_min: 10,
    telemetry_age_min: 6,
    remaining_distance_km: 315,
    minutes_to_leg2_cutoff: 280,
    weather: { visibility_m: 900, temp_c: 9.1, dew_point_c: 7.6, wind_kmh: 6.8, weather_code: 2 },
    narrative:
      'Fresh 6-minute ping leaving Kanpur belt. Shallow fog (900 m), comfortable buffer (+33.7 min expected margin, p10 +17.9 min). Privacy Quiet Mode keeps PNR masked.',
  },
  {
    step: 2,
    station_code: 'ALJN',
    station_name: 'Aligarh Junction',
    label: 'T-2h30m · 24m ping · Moderate fog',
    t_minus: 'T-2h30m',
    reported_delay_min: 30,
    telemetry_age_min: 24,
    remaining_distance_km: 126,
    minutes_to_leg2_cutoff: 150,
    weather: { visibility_m: 320, temp_c: 6.7, dew_point_c: 5.9, wind_kmh: 4.0, weather_code: 45 },
    narrative:
      'Moderate Doab radiation fog (320 m, WMO 45) past Aligarh. Miss risk climbs to 43.5% (expected margin +2.7 min, p10 -18.3 min), triggering AMBER watch.',
  },
  {
    step: 3,
    station_code: 'GZB',
    station_name: 'Ghaziabad Junction',
    label: 'T-1h25m · 48m stale ping · Very dense fog',
    t_minus: 'T-1h25m',
    reported_delay_min: 62,
    telemetry_age_min: 48,
    remaining_distance_km: 26,
    minutes_to_leg2_cutoff: 85,
    weather: { visibility_m: 42, temp_c: 4.9, dew_point_c: 4.8, wind_kmh: 1.8, weather_code: 48 },
    narrative:
      'Very dense fog (42 m, WMO 48) and 48-minute stale telemetry push miss risk to 87.2% (margin -18.2 min, p10 -38.7 min). Hysteresis transitions to RED and launches Rescue Workflow.',
  },
  {
    step: 4,
    station_code: 'ANVT',
    station_name: 'Anand Vihar / NDLS Outer (34m stale)',
    label: 'T-1h05m · 34m stale optimistic ping · RED HELD',
    t_minus: 'T-1h05m',
    reported_delay_min: 38,
    telemetry_age_min: 34,
    remaining_distance_km: 12,
    minutes_to_leg2_cutoff: 65,
    weather: { visibility_m: 260, temp_c: 5.8, dew_point_c: 5.2, wind_kmh: 3.5, weather_code: 45 },
    narrative:
      'Freshness-Lock demo on CNB-NDLS-UMB: point miss risk drops to 22.4%, but telemetry is 34 min stale (>20 min lock) and p10 downside margin is -7.4 min. Hysteresis holds RED.',
  },
];

export const CORRIDORS: Record<CorridorId, CorridorMeta> = {
  'BPL-NDLS-DDN': {
    id: 'BPL-NDLS-DDN',
    shortLabel: 'Bhopal → NDLS → Dehradun',
    title: 'Dec 17 Fog Night (Bhopal → NDLS → Dehradun)',
    subtitle: 'Verified 600 m Safdarjung fog replay · 4 checkpoints (GWL → AGC → MTJ → PWL)',
    hubCode: 'NDLS',
    destination: 'DDN',
    defaultLayoverMin: 85,
    checkpoints: DEC17_CHECKPOINTS,
  },
  'CNB-NDLS-UMB': {
    id: 'CNB-NDLS-UMB',
    shortLabel: 'Kanpur → NDLS → Ambala',
    title: 'NCR Trunk Fog Corridor (Kanpur → NDLS → Ambala)',
    subtitle: 'High-traffic winter fog corridor · 4 checkpoints (CNB → ALJN → GZB → ANVT)',
    hubCode: 'NDLS',
    destination: 'UMB',
    defaultLayoverMin: 75,
    checkpoints: CNB_UMB_CHECKPOINTS,
  },
};

export const CEDAR_POLICY_EXPLANATIONS: Record<string, string> = {
  'permit-agent-readonly-tools':
    'Allows the KohraRelay planner agent to look up alternates and generate voice briefs on active trips.',
  'permit-passenger-notify-amber-red':
    'Allows notifying the passenger only when the trip is active and risk is AMBER or RED (quiet during GREEN).',
  'permit-family-relay-red-escalation':
    'Allows alerting waiting family only on an active RED trip after passenger timeout or explicit opt-in consent.',
  'permit-pnr-share-active-trip':
    'Allows only the planner agent (Agent::"kohrarelay-planner") to read PNR details on an active trip when Quiet Mode is off or risk is elevated.',
  'forbid-autonomous-ticket-mutation':
    'Hard-forbids cancelling, rebooking, or mutating any ticket — humans always stay in charge of money & bookings.',
  'forbid-pnr-share-in-green-quiet-mode':
    'Blocks sharing PNR details during GREEN Privacy Quiet Mode so passenger travel data stays private when safe.',
};
