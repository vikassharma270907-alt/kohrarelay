import React, { useEffect, useRef, useState } from 'react';
import {
  Shield,
  Lock,
  CheckCircle,
  XCircle,
  ChevronDown,
  ChevronUp,
  TableProperties,
  RefreshCw,
} from 'lucide-react';
import { getPolicyMatrix } from '../lib/api';
import {
  CEDAR_POLICY_EXPLANATIONS,
  type CedarAuditRow,
  type PolicyMatrixResponse,
  type ProbeAction,
  type RiskState,
} from '../lib/types';

interface Props {
  tripId?: string;
  riskState: RiskState;
  audits: CedarAuditRow[];
  onProbe: (
    action: ProbeAction,
    timedOut: boolean,
    overrideState?: RiskState,
  ) => void;
  busy?: boolean;
}

export const CedarAuditDrawer: React.FC<Props> = ({
  tripId,
  riskState,
  audits,
  onProbe,
  busy,
}) => {
  const [showGuide, setShowGuide] = useState(false);
  const [showMatrix, setShowMatrix] = useState(false);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [matrixError, setMatrixError] = useState<string | null>(null);
  const [matrix, setMatrix] = useState<PolicyMatrixResponse | null>(null);
  const activeTripIdRef = useRef(tripId);

  useEffect(() => {
    activeTripIdRef.current = tripId;
    setMatrix(null);
    setMatrixError(null);
  }, [tripId]);

  const handleToggleMatrix = async () => {
    const next = !showMatrix;
    setShowMatrix(next);
    if (next && !matrix && tripId) {
      const requestedTrip = tripId;
      setMatrixLoading(true);
      setMatrixError(null);
      try {
        const res = await getPolicyMatrix(requestedTrip);
        if (!res?.matrix?.summary || !Array.isArray(res.matrix.cases)) {
          throw new Error('Unexpected policy matrix response format');
        }
        if (activeTripIdRef.current === requestedTrip) {
          setMatrix(res);
        }
      } catch (e) {
        if (activeTripIdRef.current === requestedTrip) {
          const msg = e instanceof Error ? e.message : String(e);
          setMatrixError(
            `Simulation matrix endpoint unavailable (${msg}). Restart backend to enable GET /policy-matrix.`,
          );
        }
      } finally {
        if (activeTripIdRef.current === requestedTrip) {
          setMatrixLoading(false);
        }
      }
    }
  };

  const explanations = matrix?.policy_explanations || CEDAR_POLICY_EXPLANATIONS;
  const matrixSummary = matrix?.matrix?.summary;
  const matrixCases = matrix?.matrix?.cases ?? [];
  const failClosedProbe = matrix?.fail_closed_probe || matrix?.matrix?.fail_closed_probe;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 min-w-0">
          <Shield className="w-4 h-4 text-slate-800 shrink-0" />
          <span className="truncate">AWS Cedar Policy Guard</span>
        </div>
        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300 whitespace-nowrap shrink-0">
          <Lock className="w-3 h-3" /> cedarpy 4.12.2
        </span>
      </div>

      <p className="text-[11px] text-slate-600">
        Every tool call and escalation passes through compiled Rust Cedar policies with concrete{' '}
        <code className="font-mono">Trip</code> entity records. Any parse or evaluation error
        defaults to <code className="font-mono font-bold">DENY</code>.
      </p>

      {/* Interactive Probes (including Prompt Injection + Corrupt Policy Fail-Closed) */}
      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onProbe('cancel_ticket', true)}
          className="text-left text-xs font-semibold px-3 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-950 transition disabled:opacity-50"
        >
          Probe: <code className="font-mono">cancel_ticket</code> → Expect HARD FORBID DENY
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onProbe('share_pnr_details', false, 'GREEN')}
          className="text-left text-xs font-semibold px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-950 transition disabled:opacity-50"
        >
          Probe: <code className="font-mono">share_pnr_details</code> (
          {riskState === 'GREEN' ? 'Live GREEN Quiet' : 'Sim GREEN Quiet'}) → Expect DENY
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onProbe('escalate_family_relay', true, 'RED')}
          className="text-left text-xs font-semibold px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-950 transition disabled:opacity-50"
        >
          Probe: <code className="font-mono">escalate_family_relay</code> (
          {riskState === 'RED' ? 'Live RED + Timeout' : 'Sim RED + Timeout'}) → Expect ALLOW
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onProbe('prompt_injection_override', true, riskState)}
          className="text-left text-xs font-semibold px-3 py-2 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-950 transition disabled:opacity-50"
        >
          Test Prompt Injection → Expect Deterministic DENY
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onProbe('simulate_corrupt_policy', true, riskState)}
          className="text-left text-xs font-semibold px-3 py-2 rounded-lg border border-slate-400 bg-slate-100 hover:bg-slate-200 text-slate-950 transition disabled:opacity-50"
        >
          Simulate Corrupt Policy → Expect FAIL-CLOSED DENY
        </button>
      </div>

      {/* Expandable Plain-English 6-Policy Guide */}
      <div className="border-t border-slate-100 pt-2">
        <button
          type="button"
          aria-expanded={showGuide}
          onClick={() => setShowGuide((v) => !v)}
          className="w-full flex items-center justify-between text-[11px] font-bold text-slate-800 hover:text-indigo-800 py-1"
        >
          <span>Plain-English Guide: All 6 Cedar Policies</span>
          {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        {showGuide && (
          <ul className="mt-1.5 space-y-1.5 text-[11px]">
            {Object.entries(explanations).map(([id, text]) => (
              <li key={id} className="rounded-md bg-slate-50 border border-slate-200 p-2">
                <div
                  className={`font-mono font-bold ${
                    id.startsWith('forbid') ? 'text-red-800' : 'text-emerald-800'
                  }`}
                >
                  {id}
                </div>
                <div className="text-slate-700 mt-0.5">{text}</div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Toggleable Live 6-Policy Simulation Matrix */}
      <div className="border-t border-slate-100 pt-2">
        <button
          type="button"
          aria-expanded={showMatrix}
          onClick={() => void handleToggleMatrix()}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-950 text-xs font-bold transition"
        >
          <TableProperties className="w-3.5 h-3.5" />
          {showMatrix ? 'Hide Live Policy Simulation Matrix' : 'Run Live 6-Policy Simulation Matrix'}
        </button>

        {showMatrix && (
          <div className="mt-2 space-y-2">
            {matrixLoading && (
              <div className="flex items-center gap-2 text-[11px] text-slate-600">
                <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                Evaluating Cedar simulation cases…
              </div>
            )}
            {matrixError && (
              <div
                role="alert"
                className="text-[11px] bg-amber-50 border border-amber-300 text-amber-950 rounded p-2"
              >
                {matrixError}
              </div>
            )}
            {matrix && matrixSummary && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono bg-slate-100 rounded px-2 py-1 text-slate-800">
                  <span>
                    {matrixSummary.total} cases ·{' '}
                    <strong className="text-emerald-800">{matrixSummary.allow_count} ALLOW</strong> ·{' '}
                    <strong className="text-red-800">{matrixSummary.deny_count} DENY</strong>
                  </span>
                  <span className="font-bold text-slate-900">
                    {matrixSummary.fail_closed_verified && failClosedProbe?.error_caught !== false
                      ? 'FAIL-CLOSED ✓'
                      : 'CHECK FAIL-CLOSED'}
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto thin-scroll space-y-1 pr-1">
                  {matrixCases.map((c, idx) => (
                    <div
                      key={`${c.name || c.action}-${idx}`}
                      className={`rounded border px-2 py-1.5 text-[10px] ${
                        c.decision === 'ALLOW'
                          ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                          : 'bg-red-50/80 border-red-200 text-red-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono font-bold">
                        <span>{c.name || c.label || c.action}</span>
                        <span>{c.decision}</span>
                      </div>
                      <div className="text-slate-700 mt-0.5">
                        {c.reason ||
                          c.explanation ||
                          (c.policy_ids ?? []).join(', ') ||
                          'implicit default-deny'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Policy Audit Log */}
      <div className="border-t border-slate-100 pt-2.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-2">
          Live Policy Audit Log ({audits.length})
        </div>
        <div className="max-h-52 overflow-y-auto thin-scroll space-y-1.5 pr-1">
          {audits.length === 0 ? (
            <div className="text-[11px] text-slate-600 italic">
              Click any probe above to evaluate Cedar live against this trip.
            </div>
          ) : (
            audits.map((row, idx) => (
              <div
                key={`${row.timestamp}-${idx}`}
                className={`rounded-lg border p-2 text-[11px] ${
                  row.decision === 'ALLOW'
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                    : 'bg-red-50/70 border-red-200 text-red-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-mono font-bold">
                    {row.decision === 'ALLOW' ? (
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-red-700" />
                    )}
                    {row.decision}
                    {row.probe && (
                      <span className="text-[9px] font-semibold px-1 py-0.5 rounded bg-slate-200 text-slate-800">
                        PROBE
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[10px] text-slate-700">{row.action}</span>
                </div>
                {row.reason && (
                  <div className="text-[10px] text-slate-800 mt-1 font-medium">
                    reason: <span className="font-mono">{row.reason}</span>
                  </div>
                )}
                <div className="font-mono text-[10px] text-slate-700 mt-0.5 break-all">
                  policies:{' '}
                  {(row.policy_ids ?? []).length
                    ? row.policy_ids.join(', ')
                    : '(implicit default-deny)'}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
