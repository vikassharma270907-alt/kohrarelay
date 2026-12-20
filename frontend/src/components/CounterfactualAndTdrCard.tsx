import React, { useEffect, useRef, useState } from 'react';
import { Grid3x3, ReceiptIndianRupee, Info, RefreshCw, Copy, Check } from 'lucide-react';
import { sweepCounterfactual } from '../lib/api';
import { computeLocalCounterfactualMatrix, computeLocalTdrAdvisory } from '../lib/localMath';
import type { CounterfactualMatrix, RiskState, TdrAdvisory, TelemetryPing, TripRecord } from '../lib/types';

interface Props {
  trip: TripRecord;
  latestPing: TelemetryPing | null;
  fogpassActive: boolean;
}

const MOB_LABELS: Record<string, string> = {
  standard: 'Standard (1.0×)',
  family_luggage: 'Family (1.35×)',
  elderly: 'Elderly (1.5×)',
  wheelchair: 'Wheelchair (1.65×)',
};

const CELL_STYLE: Record<RiskState, string> = {
  GREEN: 'bg-emerald-100 border-emerald-300 text-emerald-950',
  AMBER: 'bg-amber-100 border-amber-300 text-amber-950',
  RED: 'bg-red-100 border-red-300 text-red-950',
};

export const CounterfactualAndTdrCard: React.FC<Props> = ({
  trip,
  latestPing,
  fogpassActive,
}) => {
  const [linkedPnr, setLinkedPnr] = useState(true);
  const [ticketFare, setTicketFare] = useState(1450);
  const [fareInput, setFareInput] = useState('1450');
  const [leg2Delay, setLeg2Delay] = useState(0);
  const [loading, setLoading] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [matrixSource, setMatrixSource] = useState<'backend' | 'local'>('local');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);
  const [matrix, setMatrix] = useState<CounterfactualMatrix>(() =>
    computeLocalCounterfactualMatrix(trip, latestPing, fogpassActive),
  );
  const [tdr, setTdr] = useState<TdrAdvisory>(() =>
    computeLocalTdrAdvisory(
      true,
      latestPing?.reported_delay_min ?? 38,
      latestPing?.risk.p_miss ?? 0.5,
      1450,
      0,
    ),
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await sweepCounterfactual(trip.trip_id, {
          fogpass_active: fogpassActive,
          linked_pnr: linkedPnr,
          ticket_fare_inr: ticketFare,
          leg2_delay_min: leg2Delay,
          reported_delay_min: latestPing?.reported_delay_min,
          telemetry_age_min: latestPing?.telemetry_age_min,
          corridor_fog_severity: latestPing?.fog?.severity,
        });
        if (!cancelled && res.matrix && res.tdr_advisory) {
          setMatrix(res.matrix);
          setTdr(res.tdr_advisory);
          setMatrixSource('backend');
          setLoading(false);
          return;
        }
      } catch {
        // graceful fallback to local pure math mirror
      }
      if (!cancelled) {
        setMatrix(computeLocalCounterfactualMatrix(trip, latestPing, fogpassActive));
        setTdr(
          computeLocalTdrAdvisory(
            linkedPnr,
            latestPing?.reported_delay_min ?? 38,
            latestPing?.risk.p_miss ?? 0.5,
            ticketFare,
            leg2Delay,
          ),
        );
        setMatrixSource('local');
        setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    trip.trip_id,
    trip.layover_min,
    trip.mobility,
    trip.mobility_multiplier,
    trip.station_base_transfer_min,
    trip.station_transfer_std_min,
    trip.risk_state,
    latestPing?.step,
    latestPing?.reported_delay_min,
    latestPing?.telemetry_age_min,
    latestPing?.remaining_distance_km,
    latestPing?.minutes_to_leg2_cutoff,
    latestPing?.fog?.visibility_m,
    latestPing?.fog?.severity,
    latestPing?.risk?.p_miss,
    fogpassActive,
    linkedPnr,
    ticketFare,
    leg2Delay,
  ]);

  const svf = matrix.stale_vs_fresh;

  const handleCopyTdrMemo = async () => {
    const lines = [
      '=== IRCTC Rule 13(3) TDR Filing Memo (KohraRelay) ===',
      `Trip / Corridor: ${trip.trip_id} (${trip.corridor_id || 'BPL-NDLS-DDN'}) · Hub: ${trip.hub_code} → ${trip.destination}`,
      `Trains: ${trip.leg1} → ${trip.leg2}`,
      `PNR Mode: ${linkedPnr ? 'Linked Connecting-Journey PNR' : 'Unlinked Separate PNRs'}`,
      `Leg-1 Delay: ${latestPing?.reported_delay_min ?? 0}m | Leg-2 Standalone Delay: ${leg2Delay}m`,
      `IMD Fog Band: ${latestPing?.fog?.imd_band ?? 'UNKNOWN'} (Visibility: ${latestPing?.fog?.visibility_m ?? 'N/A'}m)`,
      `Minutes to Leg-2 Cutoff: ${latestPing?.minutes_to_leg2_cutoff ?? 'N/A'}m | Miss Prob: ${latestPing ? `${(latestPing.risk.p_miss * 100).toFixed(1)}%` : 'N/A'}`,
      `Status: ${tdr.eligible_status} | Est. Refund: ₹${tdr.estimated_refund_inr} | Clerkage: ₹${tdr.clerkage_inr}`,
      `Filing Window: ${tdr.filing_window_label}`,
      'RailMadad / Helpline: 139 (ask station master for late arrival slip if needed)',
      '',
      'Checklist:',
      ...tdr.checklist.map((item, i) => `  ${i + 1}. ${item}`),
      '',
      'Disclaimer: Advisory only — verify eligibility against live IRCTC portal / Rule 13(3).',
    ];
    const memo = lines.join('\n');
    let copied = false;
    try {
      await navigator.clipboard.writeText(memo);
      copied = true;
    } catch {
      // Safe textarea fallback for non-HTTPS / restricted browsers
      try {
        const ta = document.createElement('textarea');
        ta.value = memo;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedMemo(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMemo(false);
        copyTimerRef.current = null;
      }, 2200);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* 4x4 Counterfactual "What If?" Matrix */}
      <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
            <Grid3x3 className="w-4 h-4 text-indigo-700" />
            Counterfactual 4×4 &ldquo;What If?&rdquo; Matrix (Mobility × Layover)
          </div>
          <div className="flex items-center gap-1.5">
            {loading && (
              <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none text-slate-600" />
            )}
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">
              {matrixSource === 'backend' ? 'API /sweep' : 'Local Pure Math'} ·{' '}
              {fogpassActive ? 'FogPASS 75' : 'FogPASS OFF 60'}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-[11px] border-separate border-spacing-1">
            <thead>
              <tr>
                <th className="text-left font-bold text-slate-700 px-1.5 py-1">Profile</th>
                {matrix.layover_deltas_min.map((delta) => (
                  <th
                    key={delta}
                    className="text-center font-mono font-bold text-slate-700 px-1.5 py-1"
                  >
                    {delta === 0 ? `${trip.layover_min}m (Base)` : `${delta > 0 ? '+' : ''}${delta}m`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.mobilities.map((mob, rIdx) => (
                <tr key={mob}>
                  <td className="font-semibold text-slate-800 px-1.5 py-1 whitespace-nowrap">
                    {MOB_LABELS[mob] || mob}
                  </td>
                  {(matrix.cells[rIdx] || []).map((cell) => {
                    const isCurrent = mob === trip.mobility && cell.layover_min === trip.layover_min;
                    return (
                      <td
                        key={`${mob}-${cell.layover_min}`}
                        className={`rounded-md border px-2 py-1.5 text-center font-mono ${
                          CELL_STYLE[cell.state]
                        } ${isCurrent ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                      >
                        <div className="font-extrabold">
                          {(cell.p_miss * 100).toFixed(0)}% {cell.state}
                        </div>
                        <div className="text-[10px] opacity-85">
                          {Math.round(cell.expected_margin_min) === 0
                            ? '0m'
                            : cell.expected_margin_min > 0
                              ? `+${cell.expected_margin_min.toFixed(0)}m`
                              : `${cell.expected_margin_min.toFixed(0)}m`}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] font-mono text-slate-800">
          <span>
            Stale ({svf.stale_age_min}m): <strong>{(svf.stale_p_miss * 100).toFixed(1)}%</strong> ({svf.stale_state})
          </span>
          <span className="text-slate-600">vs.</span>
          <span>
            Fresh ({svf.fresh_age_min}m): <strong>{(svf.fresh_p_miss * 100).toFixed(1)}%</strong> ({svf.fresh_state})
          </span>
          {svf.freshness_lock_active && (
            <span className="font-bold text-red-800">🔒 Freshness Lock Active</span>
          )}
        </div>
      </div>

      {/* IRCTC Rule 13(3) TDR & ₹ Refund Exposure Card */}
      <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
          <ReceiptIndianRupee className="w-4 h-4 text-emerald-700" />
          IRCTC Rule 13(3) TDR &amp; ₹ Refund Exposure
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="PNR linking status"
            className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-[11px] font-bold"
          >
            <button
              type="button"
              role="radio"
              aria-checked={linkedPnr}
              onClick={() => setLinkedPnr(true)}
              className={`px-3 py-1.5 transition ${
                linkedPnr ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Linked PNR
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!linkedPnr}
              onClick={() => setLinkedPnr(false)}
              className={`px-3 py-1.5 transition ${
                !linkedPnr ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Unlinked PNRs
            </button>
          </div>

          <label htmlFor="tdr-fare-inr" className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
            Fare ₹
            <input
              id="tdr-fare-inr"
              name="ticket_fare_inr"
              type="number"
              min={100}
              max={50000}
              step={50}
              value={fareInput}
              onChange={(e) => {
                setFareInput(e.target.value);
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed) && parsed >= 100 && parsed <= 50000) {
                  setTicketFare(parsed);
                }
              }}
              onBlur={() => {
                const parsed = Number(fareInput);
                const clamped = Math.max(100, Math.min(50000, Number.isFinite(parsed) && parsed > 0 ? parsed : 1450));
                setTicketFare(clamped);
                setFareInput(String(clamped));
              }}
              className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-slate-900"
            />
          </label>
        </div>

        {!linkedPnr && (
          <label htmlFor="tdr-leg2-delay" className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
            <span>Leg-2 standalone delay: {leg2Delay}m</span>
            <input
              id="tdr-leg2-delay"
              name="leg2_delay_min"
              type="range"
              min={0}
              max={240}
              step={15}
              value={leg2Delay}
              onChange={(e) => setLeg2Delay(Number(e.target.value))}
              className="w-28"
            />
          </label>
        )}

        <div
          className={`rounded-lg border p-3 ${
            tdr.estimated_refund_inr > 0
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">
              {tdr.eligible_status.replace(/_/g, ' ')}
            </span>
            <span className="font-mono text-xl font-extrabold">
              ₹{tdr.estimated_refund_inr.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="text-[11px] mt-1">
            Clerkage: <strong className="font-mono">₹{tdr.clerkage_inr}</strong> ·{' '}
            {tdr.filing_window_label}
          </div>
        </div>

        <ul className="space-y-1 text-[11px] text-slate-700 list-disc pl-4">
          {tdr.checklist.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => void handleCopyTdrMemo()}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
        >
          {copiedMemo ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-300" /> Copied! TDR Filing Memo Ready
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" /> Copy TDR Filing Memo
            </>
          )}
        </button>

        <p className="flex items-start gap-1.5 text-[10px] text-slate-600 border-t border-slate-100 pt-2">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-600" />
          <span>{tdr.disclaimer}</span>
        </p>
      </div>
    </div>
  );
};
