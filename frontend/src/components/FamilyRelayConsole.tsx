import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Users,
  BellRing,
  CheckCircle2,
  Share2,
  Check,
  Loader2,
  Clock,
  AlertTriangle,
  QrCode,
  RotateCcw,
} from 'lucide-react';
import { buildQrSvgPath, encodeQrMatrix } from '../lib/qrSvg';
import type { RescueRecord } from '../lib/types';

interface Props {
  tripId?: string;
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disabled';
  rescue: RescueRecord | null;
  onFamilyAcknowledge: (optionId: string, ackNote: string) => void;
  busy?: boolean;
}

const QUICK_ACKS = [
  'मिल गया · Leaving for NDLS',
  'Meeting at Ajmeri Gate',
  'Booking Backup Cab',
];

const SYNC_BADGE_MAP: Record<
  Props['wsStatus'],
  { label: string; cls: string }
> = {
  connected: {
    label: 'LIVE APPSYNC WS',
    cls: 'bg-emerald-50 border-emerald-300 text-emerald-800',
  },
  connecting: {
    label: 'CONNECTING · POLL FALLBACK',
    cls: 'bg-amber-50 border-amber-300 text-amber-900',
  },
  reconnecting: {
    label: 'RECONNECTING · POLL FALLBACK',
    cls: 'bg-amber-50 border-amber-300 text-amber-900',
  },
  disabled: {
    label: 'LOCAL POLL SYNC',
    cls: 'bg-slate-100 border-slate-300 text-slate-700',
  },
};

export const FamilyRelayConsole: React.FC<Props> = ({
  tripId,
  wsStatus,
  rescue,
  onFamilyAcknowledge,
  busy,
}) => {
  const [remainingSec, setRemainingSec] = useState<number>(90);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [isExpiredDemo, setIsExpiredDemo] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('expired') === '1';
  });
  const copyTimerRef = useRef<number | null>(null);

  const familyShareUrl = useMemo(() => {
    if (!tripId || typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}?role=family&trip=${encodeURIComponent(tripId)}`;
  }, [tripId]);

  const qrSvgData = useMemo(() => {
    if (!familyShareUrl) return null;
    try {
      const matrix = encodeQrMatrix(familyShareUrl);
      return buildQrSvgPath(matrix, 4);
    } catch {
      return null;
    }
  }, [familyShareUrl]);

  const setExpiredMode = (expired: boolean) => {
    setIsExpiredDemo(expired);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (expired) {
        params.set('expired', '1');
      } else {
        params.delete('expired');
      }
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const timeoutSec = rescue?.ack_timeout_sec ?? 90;
    if (!rescue || rescue.status !== 'OPEN' || !rescue.opened_at) {
      setRemainingSec(timeoutSec);
      return;
    }
    const openedMs = new Date(rescue.opened_at).getTime();
    if (Number.isNaN(openedMs)) {
      setRemainingSec(timeoutSec);
      return;
    }

    const tick = () => {
      const elapsed = Math.floor((Date.now() - openedMs) / 1000);
      setRemainingSec(Math.max(0, timeoutSec - elapsed));
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [rescue?.rescue_id, rescue?.status, rescue?.opened_at, rescue?.ack_timeout_sec]);

  // Clock-skew-safe escalation: ONLY red ESCALATED when backend confirms ESCALATED!
  const isBackendEscalated = rescue?.status === 'ESCALATED';
  const isCedarDenied =
    rescue?.status === 'CEDAR_DENIED' || rescue?.status === 'ESCALATION_DENIED';
  const isClientTimeoutPending = rescue?.status === 'OPEN' && remainingSec === 0;
  const closed = rescue?.status === 'CLOSED' || rescue?.status === 'ACKED';
  const isPlanning = rescue?.status === 'PLANNING' || rescue?.status === 'PLAN_READY';
  const syncBadge = SYNC_BADGE_MAP[wsStatus];
  const defaultOptionId = rescue?.plan_json?.ranked_options?.[0]?.id || 'ACK-ONLY';

  const handleCopyFamilyLink = async () => {
    if (!familyShareUrl) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(familyShareUrl);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = familyShareUrl;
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
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedLink(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  return (
    <div
      className={`rounded-xl border p-4 shadow-sm transition-colors space-y-3 ${
        isExpiredDemo
          ? 'bg-amber-50/70 border-amber-500 ring-2 ring-amber-400/50'
          : isBackendEscalated
            ? 'bg-red-50 border-red-400'
            : isClientTimeoutPending
              ? 'bg-amber-50 border-amber-400'
              : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Users className="w-4 h-4 text-indigo-700" />
          Family Relay Console
        </div>
        <span
          className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border ${syncBadge.cls}`}
        >
          <Radio className="w-3 h-3" />
          {syncBadge.label}
        </span>
      </div>

      {/* Prominent Bilingual Expired Link Banner (+45m Demo / ?expired=1) */}
      {isExpiredDemo && (
        <div
          role="alert"
          className="rounded-lg border-2 border-red-600 bg-red-950 text-white p-3 space-y-2 shadow-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <div className="font-extrabold tracking-tight text-amber-200">
                EXPIRED / समाप्त — Do not act on this stale snapshot
              </div>
              <p className="text-[11px] text-red-100 leading-snug">
                Simulated forwarded link opened <strong>+45m</strong> past its alert validity window.
                Never trust an old status screenshot — refresh live state before heading to the
                station.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setExpiredMode(false)}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
          >
            <RotateCcw className="w-3.5 h-3.5" /> View Live State
          </button>
        </div>
      )}

      {tripId && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyFamilyLink}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-semibold transition"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" /> Copied (?role=family)
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" /> Copy Family Link
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setExpiredMode(!isExpiredDemo)}
              aria-pressed={isExpiredDemo}
              className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border text-[11px] font-bold transition ${
                isExpiredDemo
                  ? 'bg-red-700 border-red-800 text-white hover:bg-red-800'
                  : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {isExpiredDemo ? 'Expired (+45m) ON' : 'Simulate Expired (+45m)'}
            </button>
          </div>

          {qrSvgData && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setQrExpanded((v) => !v)}
                aria-label={qrExpanded ? 'Shrink family share QR code' : 'Enlarge family share QR code'}
                className="shrink-0 bg-white rounded-md border border-slate-300 p-1 shadow-sm hover:border-indigo-400 transition"
              >
                <svg
                  viewBox={`0 0 ${qrSvgData.viewBoxSize} ${qrSvgData.viewBoxSize}`}
                  shapeRendering="crispEdges"
                  role="img"
                  aria-label={`QR code for family share link for trip ${tripId}`}
                  className={qrExpanded ? 'w-44 h-44 block' : 'w-20 h-20 block'}
                >
                  <title>Scan to open family relay view for {tripId}</title>
                  <rect width={qrSvgData.viewBoxSize} height={qrSvgData.viewBoxSize} fill="#FFFFFF" />
                  <path d={qrSvgData.d} fill="#0F172A" />
                </svg>
              </button>
              <div className="min-w-0 space-y-1 text-[11px] text-slate-700">
                <div className="inline-flex items-center gap-1 font-bold text-slate-900">
                  <QrCode className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                  Scan on Family Phone
                </div>
                <p className="text-[10px] text-slate-600 leading-snug">
                  Zero-login <code className="font-mono">?role=family</code> QR generated locally
                  (no external QR API). Click QR to {qrExpanded ? 'shrink' : 'enlarge'}.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      <div
        aria-hidden={isExpiredDemo || undefined}
        {...(isExpiredDemo ? ({ inert: '' } as React.HTMLAttributes<HTMLDivElement>) : {})}
        className={isExpiredDemo ? 'opacity-55 pointer-events-none select-none space-y-3' : 'space-y-3'}
      >

      {!rescue && (
        <p className="text-xs text-slate-600">
          Standing by in Privacy Quiet Mode. Family receives pickup details ONLY on a RED rescue
          after passenger acknowledgement timeout (90 s demo / 15 min prod) or explicit opt-in
          consent.
        </p>
      )}

      {isPlanning && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg bg-indigo-50 border border-indigo-200 p-3 flex items-center gap-2 text-xs text-indigo-950"
        >
          <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-indigo-700 shrink-0" />
          <span>
            {rescue?.status === 'PLANNING'
              ? 'Generating Cedar-gated rescue plan & Polly Kajal voice brief…'
              : 'Plan ready — locking Step Functions taskToken before countdown starts…'}
          </span>
        </div>
      )}

      {rescue && rescue.status === 'OPEN' && remainingSec > 0 && (
        <div role="status" aria-live="polite" className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-700 font-medium">
              Step Functions <code className="font-mono">waitForTaskToken</code> countdown
            </span>
            <span className="font-mono font-extrabold text-lg text-amber-800">{remainingSec}s</span>
          </div>
          <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-600 transition-all duration-300"
              style={{
                width: `${Math.min(100, (remainingSec / Math.max(1, rescue.ack_timeout_sec ?? 90)) * 100)}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-slate-600">
            Waiting for passenger signal. If unanswered when timer hits 0s,{' '}
            <code className="font-mono">States.Timeout</code> triggers Cedar-verified escalation.
          </p>
        </div>
      )}

      {rescue && isClientTimeoutPending && !closed && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2.5 rounded-lg bg-amber-100 border border-amber-400 p-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-800" />
            <div>
              <strong>Timeout reached — confirming Cedar escalation with Step Functions…</strong>
              <p className="mt-1 text-amber-900">
                Waiting for authoritative backend <code>ESCALATED</code> event (clock-skew safe).
              </p>
            </div>
          </div>
        </div>
      )}

      {rescue && isBackendEscalated && !closed && (
        <div role="status" aria-live="polite" className="space-y-3">
          <div className="flex items-start gap-2 rounded-lg bg-red-700 text-white p-3">
            <BellRing className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="text-xs">
              <strong>ESCALATED TO FAMILY:</strong> Passenger did not acknowledge in time.
              <div className="mt-1 opacity-95">
                {rescue.plan_json?.family_pickup_note ||
                  'Hold station pickup until alternate arrival is confirmed.'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              One-Tap Bilingual Family Response
            </div>
            {QUICK_ACKS.map((note, idx) => (
              <button
                key={note}
                type="button"
                disabled={busy || isExpiredDemo}
                onClick={() => onFamilyAcknowledge(defaultOptionId, note)}
                className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition disabled:opacity-50 ${
                  idx === 0
                    ? 'bg-red-700 hover:bg-red-800 text-white'
                    : 'bg-white hover:bg-red-50 border border-red-300 text-red-900'
                }`}
              >
                {busy ? 'Sending Ack...' : note}
              </button>
            ))}
          </div>
        </div>
      )}

      {rescue && isCedarDenied && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-red-100 border border-red-400 p-3 text-xs text-red-950"
        >
          <BellRing className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          <div>
            <strong>Cedar Policy Denied ({rescue.status}):</strong> Family relay blocked fail-closed
            {rescue.cedar_reason ? (
              <>
                {' '}
                (<code className="font-mono font-bold">{rescue.cedar_reason}</code>)
              </>
            ) : null}
            .
          </div>
        </div>
      )}

      {rescue && rescue.status === 'FAILSAFE' && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-amber-100 border border-amber-500 p-3 text-xs text-amber-950"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-800" />
          <div>
            <strong>Emergency Failsafe Broadcast:</strong> Automated workflow errored and triggered
            emergency alert
            {rescue.failsafe_reason ? (
              <>
                {' '}
                (<code className="font-mono font-bold">{rescue.failsafe_reason}</code>)
              </>
            ) : null}
            .
          </div>
        </div>
      )}

      {rescue && closed && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            {rescue.acked_by ? (
              <>
                Loop closed via <code className="font-mono">SendTaskSuccess</code> ({rescue.acked_by}).
              </>
            ) : (
              <>Incident closed ({rescue.status}) — verify live train status via NTES / 139.</>
            )}
            {rescue.ack_note && (
              <div className="mt-0.5 text-emerald-800 font-normal">Note: &ldquo;{rescue.ack_note}&rdquo;</div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
