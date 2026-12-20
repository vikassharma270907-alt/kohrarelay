import type {
  CounterfactualCell,
  CounterfactualMatrix,
  RescuePlan,
  RescueRecord,
  RiskState,
  TdrAdvisory,
  TelemetryPing,
  TripRecord,
} from './types';

const MOBILITY_MULTIPLIERS: Record<string, number> = {
  standard: 1.0,
  family_luggage: 1.35,
  elderly: 1.5,
  wheelchair: 1.65,
};

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function computeRiskLocal(params: {
  layoverMin: number;
  reportedDelayMin: number;
  telemetryAgeMin: number;
  remainingDistanceKm: number;
  fogSeverity: number;
  baseTransferMin: number;
  transferStdMin: number;
  mobilityMultiplier: number;
  fogpassActive: boolean;
  cutoffMin: number;
}) {
  const effDist = Math.max(0, params.remainingDistanceKm);
  const sev = Math.max(0, Math.min(1, params.fogSeverity));
  const age = Math.max(0, params.telemetryAgeMin);
  // Mirror backend risk_engine.py formula exactly
  const extraFogMu = effDist * (sev ** 1.6) * 0.28 * (params.fogpassActive ? 1.0 : 1.25);
  const extraFogSigma = 0.4 * extraFogMu + 4.0 * sev;
  const telemetrySigma = Math.sqrt(36 + 1.8 * age);
  const effTransfer = Math.max(0, params.baseTransferMin) * params.mobilityMultiplier;
  const transferSigma = Math.max(0, params.transferStdMin) * params.mobilityMultiplier;
  const marginMu = params.layoverMin - (params.reportedDelayMin + extraFogMu + effTransfer);
  const leg2Std = 5.0;
  const marginVar =
    telemetrySigma * telemetrySigma +
    extraFogSigma * extraFogSigma +
    transferSigma * transferSigma +
    leg2Std * leg2Std;
  const marginStd = Math.sqrt(Math.max(1e-6, marginVar));
  const pMissRaw = 0.5 * (1 + erf((-marginMu / marginStd) / Math.SQRT2));
  const pMiss = Number(pMissRaw.toFixed(4));
  const state: RiskState =
    pMiss >= 0.7 || (pMiss >= 0.55 && params.cutoffMin <= 90)
      ? 'RED'
      : pMiss >= 0.35
        ? 'AMBER'
        : 'GREEN';
  return { pMiss, marginMu, state };
}

export function computeLocalCounterfactualMatrix(
  trip: TripRecord,
  latestPing: TelemetryPing | null,
  fogpassActive: boolean,
): CounterfactualMatrix {
  const mobilities = ['standard', 'family_luggage', 'elderly', 'wheelchair'];
  const layoverDeltas = [-15, 0, 15, 30];
  const reportedDelay = latestPing?.reported_delay_min ?? 38;
  const age = latestPing?.telemetry_age_min ?? 38;
  const dist = latestPing?.remaining_distance_km ?? 60;
  const sev = latestPing?.fog?.severity ?? 0.52;
  const baseCutoff = latestPing?.minutes_to_leg2_cutoff ?? 75;
  const baseTransfer = trip.station_base_transfer_min ?? 18;
  const transferStd = trip.station_transfer_std_min ?? 6;

  const cells: CounterfactualCell[][] = mobilities.map((mob) => {
    const mult = MOBILITY_MULTIPLIERS[mob] ?? 1.0;
    return layoverDeltas.map((delta) => {
      const layoverMin = Math.max(0, trip.layover_min + delta);
      const res = computeRiskLocal({
        layoverMin,
        reportedDelayMin: reportedDelay,
        telemetryAgeMin: age,
        remainingDistanceKm: dist,
        fogSeverity: sev,
        baseTransferMin: baseTransfer,
        transferStdMin: transferStd,
        mobilityMultiplier: mult,
        fogpassActive,
        cutoffMin: baseCutoff + delta,
      });
      return {
        mobility: mob,
        layover_min: Number(layoverMin.toFixed(1)),
        p_miss: Number(res.pMiss.toFixed(4)),
        expected_margin_min: Number(res.marginMu.toFixed(1)),
        state: res.state,
      };
    });
  });

  const rawMult = trip.mobility_multiplier ?? MOBILITY_MULTIPLIERS[trip.mobility] ?? 1.5;
  const mult = Math.max(0.8, Math.min(2.5, Number.isFinite(rawMult) ? rawMult : 1.5));
  const staleAgeMin = age > 20 ? age : 38;
  const freshAgeMin = 15;
  const stale = computeRiskLocal({
    layoverMin: trip.layover_min,
    reportedDelayMin: reportedDelay,
    telemetryAgeMin: staleAgeMin,
    remainingDistanceKm: dist,
    fogSeverity: sev,
    baseTransferMin: baseTransfer,
    transferStdMin: transferStd,
    mobilityMultiplier: mult,
    fogpassActive,
    cutoffMin: baseCutoff,
  });
  const fresh = computeRiskLocal({
    layoverMin: trip.layover_min,
    reportedDelayMin: reportedDelay,
    telemetryAgeMin: freshAgeMin,
    remainingDistanceKm: dist,
    fogSeverity: sev,
    baseTransferMin: baseTransfer,
    transferStdMin: transferStd,
    mobilityMultiplier: mult,
    fogpassActive,
    cutoffMin: baseCutoff,
  });

  const staleState: RiskState = stale.pMiss < 0.48 && staleAgeMin <= 20 ? 'AMBER' : 'RED';
  const freshState: RiskState = fresh.pMiss < 0.48 && freshAgeMin <= 20 ? 'AMBER' : 'RED';

  return {
    mobilities,
    layover_deltas_min: layoverDeltas,
    cells,
    stale_vs_fresh: {
      stale_age_min: Number(staleAgeMin.toFixed(1)),
      fresh_age_min: Number(freshAgeMin.toFixed(1)),
      stale_p_miss: Number(stale.pMiss.toFixed(4)),
      fresh_p_miss: Number(fresh.pMiss.toFixed(4)),
      stale_state: staleState,
      fresh_state: freshState,
      freshness_lock_active: staleState === 'RED' && freshState !== 'RED',
    },
    fogpass_active: fogpassActive,
  };
}

export function computeLocalTdrAdvisory(
  linkedPnr: boolean,
  leg1DelayMin: number,
  pMiss: number,
  ticketFareInr = 1450,
  leg2DelayMin = 0,
): TdrAdvisory {
  const delay1 = Math.max(0, leg1DelayMin);
  const prob = Math.max(0, Math.min(1, pMiss));
  const fare = Math.max(0, ticketFareInr);
  const delay2 = Math.max(0, leg2DelayMin);

  if (linkedPnr) {
    const eligible = delay1 >= 180 || prob >= 0.55;
    return {
      linked_pnr: true,
      eligible_status: eligible ? 'LIKELY_ELIGIBLE_LINKED_PNR' : 'MONITORING_LINKED_PNR',
      estimated_refund_inr: eligible ? Math.round(fare) : 0,
      clerkage_inr: 0,
      filing_window_label: eligible
        ? 'File TDR within 3 hours of Leg-1 actual arrival at junction'
        : 'Full refund applies only if Leg-1 delay actually causes missed Leg-2 (file within 3h).',
      checklist: eligible
        ? [
            'Verify both legs are booked as linked connecting-journey PNRs.',
            'Record actual Leg-1 arrival time (NTES / station arrival slip).',
            'Do not board original Leg-2 berth before submitting the TDR.',
            "File TDR under 'Connecting Journey Missed' within 3 hours of arrival.",
          ]
        : [
            'Keep linked PNR screenshot ready in case fog worsens.',
            'Track actual Leg-1 arrival timestamp vs Leg-2 departure.',
            'If connection is missed, file TDR within 3 hours (zero clerkage).',
          ],
      disclaimer:
        'Sample guidance modeled on IRCTC Rule 13(3) connecting-journey concepts; verify live eligibility with IRCTC/139. Not official Indian Railways adjudication.',
    };
  }

  const leg2Late = delay2 >= 180;
  return {
    linked_pnr: false,
    eligible_status: leg2Late ? 'LEG2_DELAY_REFUND_ELIGIBLE' : 'UNLINKED_NO_CONNECTION_REFUND',
    estimated_refund_inr: leg2Late ? Math.round(fare) : 0,
    clerkage_inr: leg2Late ? 0 : Math.round(Math.min(fare, 60)),
    filing_window_label: leg2Late
      ? 'File TDR before actual departure of Leg-2 train (Leg-2 delayed >= 3 hours)'
      : 'Rs. 0 missed-connection refund on unlinked PNRs unless Leg-2 itself is >=3h late',
    checklist: leg2Late
      ? [
          'Unlinked PNRs do not qualify for missed-connection refunds.',
          'Because Leg-2 itself is >=180 min late, file TDR before Leg-2 departs.',
          'Do not travel on Leg-2 if claiming the full delay refund.',
        ]
      : [
          'Separate PNRs carry zero missed-connection refund protection.',
          'Check Leg-2 live status: refund applies only if Leg-2 runs >=180 min late.',
          'Manual cancellation before chart prep incurs standard clerkage.',
          'Link winter transfers on a single connecting PNR when booking next time.',
        ],
    disclaimer:
      'Sample guidance modeled on IRCTC Rule 13(3) connecting-journey concepts; verify live eligibility with IRCTC/139. Not official Indian Railways adjudication.',
  };
}

export function computeValidUntilIst(
  observedHourIst?: string | null,
  validMinutes = 20,
): string {
  if (observedHourIst) {
    const match = observedHourIst.match(/(\d{2}):(\d{2})/);
    if (match) {
      const hh = Number(match[1]);
      const mm = Number(match[2]);
      const total = (hh * 60 + mm + validMinutes) % 1440;
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')} IST`;
    }
  }
  const nowIstMs = Date.now() + (5.5 * 60 + validMinutes) * 60 * 1000;
  const d = new Date(nowIstMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

export function buildSmsDigest(
  plan: RescuePlan,
  rescue: RescueRecord,
  hubCode = 'NDLS',
): string {
  if (plan.sms_digest && plan.sms_digest.length <= 160) {
    return plan.sms_digest;
  }
  const top = plan.ranked_options?.[0];
  const raw = top
    ? `KohraRelay ${hubCode} RED: Take ${top.id} (${top.depart_hhmm}, Rs${top.fare_inr_est}). ${plan.recommended_action}`
    : `KohraRelay ${hubCode} ${rescue.rescue_id}: Check alternate plan now.`;
  return raw.length <= 160 ? raw : `${raw.slice(0, 157)}...`;
}

export function buildWhatsAppShareText(
  plan: RescuePlan,
  rescue: RescueRecord,
  hubCode = 'NDLS',
): string {
  if (plan.whatsapp_share_text) {
    return plan.whatsapp_share_text;
  }
  const top = plan.ranked_options?.[0];
  const lines = [
    `🚨 *KohraRelay Rescue Alert (${rescue.rescue_id})*`,
    `Hub: ${hubCode} | Action: ${plan.recommended_action}`,
    '',
    `EN: ${plan.english_brief}`,
    '',
    `HI: ${plan.hindi_brief}`,
  ];
  if (top) {
    lines.push(
      '',
      `Top Backup: ${top.service_name} (${top.depart_hhmm} → ${top.arrival_hhmm}, ₹${top.fare_inr_est})`,
      `Gate: ${top.gate_hint || top.boarding_point}`,
    );
  }
  lines.push('', `Family Pickup: ${plan.family_pickup_note}`);
  return lines.join('\n');
}

const OFFLINE_RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;

export function saveOfflineReceipt(tripId: string, rescue: RescueRecord): boolean {
  try {
    const key = `kohrarelay_offline_rescue_${tripId}`;
    // Persist display fields only — never task tokens, ARNs, or presigned URLs.
    const safeRescue: RescueRecord = {
      rescue_id: rescue.rescue_id,
      status: rescue.status,
      cedar_reason: rescue.cedar_reason,
      failsafe_reason: rescue.failsafe_reason,
      opened_at: rescue.opened_at,
      escalated_at: rescue.escalated_at,
      closed_at: rescue.closed_at,
      acked_by: rescue.acked_by,
      ack_note: rescue.ack_note,
      selected_option_id: rescue.selected_option_id,
      ack_timeout_sec: rescue.ack_timeout_sec,
      plan_json: rescue.plan_json,
      plan_source: rescue.plan_source,
      voice_status: rescue.voice_status,
      polly_chars: rescue.polly_chars,
      polly_est_cost_usd: rescue.polly_est_cost_usd,
      audio_url_en: null,
      audio_url_hi: null,
    };
    const payload = {
      savedAt: new Date().toISOString(),
      rescue: safeRescue,
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadOfflineReceipt(tripId: string): { savedAt: string; rescue: RescueRecord } | null {
  try {
    const key = `kohrarelay_offline_rescue_${tripId}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: string; rescue?: RescueRecord };
    if (!parsed || typeof parsed.savedAt !== 'string' || !parsed.rescue?.rescue_id) {
      return null;
    }
    const ageMs = Date.now() - new Date(parsed.savedAt).getTime();
    if (!Number.isFinite(ageMs) || ageMs > OFFLINE_RECEIPT_TTL_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    return { savedAt: parsed.savedAt, rescue: parsed.rescue };
  } catch {
    return null;
  }
}
