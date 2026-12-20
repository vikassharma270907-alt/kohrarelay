import type {
  CedarAuditRow,
  CorridorId,
  PolicyMatrixResponse,
  ProbeAction,
  RiskState,
  SweepResponse,
  TelemetryPing,
  TripBundle,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || '/api';

export const APPSYNC_CONFIG = {
  httpDomain: (import.meta.env.VITE_APPSYNC_HTTP_DOMAIN as string | undefined) || '',
  realtimeDomain: (import.meta.env.VITE_APPSYNC_REALTIME_DOMAIN as string | undefined) || '',
  apiKey: (import.meta.env.VITE_APPSYNC_API_KEY as string | undefined) || '',
};

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export async function seedDec17Replay(corridorId: CorridorId = 'BPL-NDLS-DDN'): Promise<{
  tripId: string;
  channel: string;
  corridor_id?: string;
  backend_mode?: string;
}> {
  return requestJson('/demo/replay-dec17', {
    method: 'POST',
    body: JSON.stringify({ corridor_id: corridorId }),
  });
}

export async function createCustomTrip(payload: {
  leg1: string;
  leg2: string;
  hub_code: string;
  destination: string;
  layover_min: number;
  mobility: string;
  family_email?: string;
}): Promise<{ tripId: string; channel: string }> {
  return requestJson('/trips', { method: 'POST', body: JSON.stringify(payload) });
}

export async function getTripBundle(tripId: string): Promise<TripBundle> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}`, { method: 'GET' });
}

export async function stepTrip(
  tripId: string,
  payload: {
    checkpoint_step?: number;
    fresh_ping_demo?: boolean;
    reported_delay_min?: number;
    telemetry_age_min?: number;
    mobility?: string;
    visibility_m?: number;
    use_live_weather?: boolean;
    fogpass_active?: boolean;
    ack_timeout_sec?: number;
  },
): Promise<{
  tripId: string;
  ping: TelemetryPing;
  risk_state: RiskState;
  rescue_launched: boolean;
  rescue_id: string | null;
}> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/step`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function acknowledgeRescue(
  tripId: string,
  payload: {
    actor: 'passenger' | 'family';
    selected_option_id: string;
    rescue_id?: string;
    ack_note?: string;
  },
): Promise<{ ok: boolean; rescueId: string; actor: string; ack_note?: string }> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/acknowledge`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function probeCedarPolicy(
  tripId: string,
  payload: {
    action: ProbeAction;
    passenger_ack_timed_out: boolean;
    risk_state?: RiskState;
  },
): Promise<{
  decision: {
    allowed: boolean;
    decision: 'ALLOW' | 'DENY';
    policy_ids: string[];
    reason: string;
    error_caught?: boolean;
    explanation?: string;
  };
  audit: CedarAuditRow;
}> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/policy-probe`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function sweepCounterfactual(
  tripId: string,
  payload: {
    fogpass_active?: boolean;
    linked_pnr?: boolean;
    ticket_fare_inr?: number;
    leg2_delay_min?: number;
    reported_delay_min?: number;
    telemetry_age_min?: number;
    visibility_m?: number;
    corridor_fog_severity?: number;
  } = {},
): Promise<SweepResponse> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/sweep`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getPolicyMatrix(tripId: string): Promise<PolicyMatrixResponse> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/policy-matrix`, {
    method: 'GET',
  });
}

export async function updateTripContract(
  tripId: string,
  payload: {
    privacy_quiet_mode: boolean;
    family_auto_notify: boolean;
    watch_until_ist?: string;
    contract_note?: string;
  },
): Promise<{
  tripId?: string;
  privacy_quiet_mode: boolean;
  family_auto_notify: boolean;
  watch_until_ist?: string;
  contract_active?: boolean;
}> {
  return requestJson(`/trips/${encodeURIComponent(tripId)}/contract`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
