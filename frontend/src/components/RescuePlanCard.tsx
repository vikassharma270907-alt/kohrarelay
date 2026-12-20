import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  CheckCircle2,
  Train,
  Bus,
  Sparkles,
  AlertCircle,
  MessageCircle,
  Copy,
  Check,
  ShieldCheck,
  WifiOff,
  Loader2,
  MapPin,
  Cpu,
  TrainFront,
  Car,
} from 'lucide-react';
import type { RescueRecord, TraceStep } from '../lib/types';
import { buildSmsDigest, buildWhatsAppShareText, saveOfflineReceipt } from '../lib/localMath';

interface Props {
  tripId?: string;
  hubCode?: string;
  visibilityM?: number | null;
  rescue: RescueRecord | null;
  onAcknowledge: (optionId: string) => void;
  busy?: boolean;
  readOnly?: boolean;
}

function getFogRoadFactor(visibilityM: number): number {
  if (visibilityM <= 50) return 2.1;
  if (visibilityM <= 200) return 1.7;
  if (visibilityM <= 500) return 1.35;
  if (visibilityM <= 1000) return 1.15;
  return 1.0;
}

function computeNcrMetroVsCab(visibilityM: number) {
  const vis = Math.max(0, Math.round(visibilityM));
  const factor = getFogRoadFactor(vis);
  const routes = [
    { hub: 'DLI', label: 'Old Delhi (DLI)', line: 'Yellow Line Metro', metroMin: 14, baseCabMin: 18 },
    { hub: 'ISBT', label: 'Kashmere Gate ISBT', line: 'Yellow Line Metro', metroMin: 16, baseCabMin: 21 },
    { hub: 'NZM', label: 'Nizamuddin (NZM)', line: 'Violet/Pink Metro', metroMin: 26, baseCabMin: 30 },
  ].map((r) => {
    const cabMin = Math.round(r.baseCabMin * factor);
    return { ...r, cabMin, savedMin: cabMin - r.metroMin };
  });
  return { vis, factor, routes };
}

const TRACE_STATUS_CLS: Record<string, string> = {
  OK: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  ALLOW: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  PASS: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  FALLBACK: 'bg-amber-50 border-amber-300 text-amber-950',
  WARN: 'bg-amber-50 border-amber-300 text-amber-950',
  SKIPPED: 'bg-slate-100 border-slate-300 text-slate-700',
  REJECTED: 'bg-red-50 border-red-300 text-red-900',
  DENY: 'bg-red-50 border-red-300 text-red-900',
  ERROR: 'bg-red-50 border-red-300 text-red-900',
};

const FEASIBILITY_STYLE: Record<string, string> = {
  MAKEABLE: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  TIGHT: 'bg-amber-100 text-amber-900 border-amber-300',
  AT_RISK: 'bg-red-100 text-red-900 border-red-300',
};

function isSafeHttpsUrl(url?: string | null): url is string {
  return typeof url === 'string' && url.startsWith('https://');
}

export const RescuePlanCard: React.FC<Props> = ({
  tripId,
  hubCode = 'NDLS',
  visibilityM = null,
  rescue,
  onAcknowledge,
  busy,
  readOnly = false,
}) => {
  const [selectedOpt, setSelectedOpt] = useState<string>('');
  const [speaking, setSpeaking] = useState<'en' | 'hi' | null>(null);
  const [copiedSms, setCopiedSms] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [audioErr, setAudioErr] = useState<{ en?: boolean; hi?: boolean }>({});
  const copyTimerRef = useRef<number | null>(null);
  const audioEnRef = useRef<HTMLAudioElement | null>(null);
  const audioHiRef = useRef<HTMLAudioElement | null>(null);

  // Reset selected option & cancel Web Speech when switching trips/rescues or unmounting
  useEffect(() => {
    setSelectedOpt('');
    setSpeaking(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [tripId, rescue?.rescue_id]);

  // Automatically persist Rescue Receipt in localStorage for zero-signal viewing
  useEffect(() => {
    if (tripId && rescue?.plan_json) {
      const ok = saveOfflineReceipt(tripId, rescue);
      setOfflineSaved(ok);
    }
  }, [tripId, rescue?.rescue_id, rescue?.status, rescue?.acked_by, rescue?.plan_source]);

  if (!rescue) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2 text-slate-800 font-bold text-sm">
          <Sparkles className="w-4 h-4 text-slate-600" />
          Bilingual Rescue Card &amp; Polly Voice Brief
        </div>
        <p className="text-xs text-slate-600 mt-2">
          Idle while connection state is GREEN or AMBER. Step to <strong>Step 3 (MTJ / GZB)</strong>{' '}
          or simulate high delay to trigger the Cedar-gated Strands Agent + Polly Kajal rescue
          workflow.
        </p>
      </div>
    );
  }

  // Explicit Cedar-denied and FAILSAFE terminal states checked BEFORE PLANNING spinner
  if (rescue.status === 'CEDAR_DENIED' || rescue.status === 'ESCALATION_DENIED') {
    return (
      <div
        role="alert"
        className="bg-red-50 rounded-xl border-2 border-red-400 p-4 shadow-sm space-y-2"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-red-950">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
          Cedar Policy Blocked Rescue Action · {rescue.rescue_id} ({rescue.status})
        </div>
        <p className="text-xs text-red-900">
          AWS Cedar denied this action fail-closed
          {rescue.cedar_reason ? (
            <>
              {' '}
              (<code className="font-mono font-bold">{rescue.cedar_reason}</code>)
            </>
          ) : null}
          . Inspect the Cedar Audit Drawer for the exact policy decision.
        </p>
      </div>
    );
  }

  if (rescue.status === 'FAILSAFE') {
    return (
      <div
        role="alert"
        className="bg-amber-50 rounded-xl border-2 border-amber-500 p-4 shadow-sm space-y-2"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
          <AlertCircle className="w-4 h-4 text-amber-800 shrink-0" />
          Emergency Failsafe Broadcast Active · {rescue.rescue_id} (FAILSAFE)
        </div>
        <p className="text-xs text-amber-950">
          Automated workflow hit an error and triggered SNS/AppSync emergency broadcast
          {rescue.failsafe_reason ? (
            <>
              {' '}
              (<code className="font-mono font-bold">{rescue.failsafe_reason}</code>)
            </>
          ) : null}
          . Verify onward trains directly via NTES or Rail Madad <strong>139</strong>.
        </p>
      </div>
    );
  }

  // Explicit AWS Step Functions PLANNING state
  if (rescue.status === 'PLANNING' || (!rescue.plan_json && rescue.status !== 'CLOSED' && rescue.status !== 'ACKED')) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="bg-white rounded-xl border-2 border-indigo-200 shadow-sm overflow-hidden"
      >
        <div className="bg-indigo-950 text-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-amber-300" />
            Rescue Plan Generating · {rescue.rescue_id} (PLANNING)
          </div>
          <span className="font-mono text-[11px] text-indigo-200">Step Functions Active</span>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-sm font-semibold text-slate-900">
            Running deterministic safety gate and bilingual brief synthesis…
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold">
              1. Cedar Gate ✓
            </span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-300 font-bold animate-pulse motion-reduce:animate-none">
              2. Bedrock Nova →
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-300">
              3. Polly Kajal (en-IN/hi-IN)
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Acknowledgement stays disabled until <code className="font-mono">waitForTaskToken</code>{' '}
            stores the durable Step Functions token (prevents orphaned executions).
          </p>
        </div>
      </div>
    );
  }

  const plan = rescue.plan_json;
  if (!plan) return null;

  const rankedOptions = plan.ranked_options ?? [];
  const validSelected = rankedOptions.some((o) => o.id === selectedOpt) ? selectedOpt : '';
  const activeOptId = validSelected || rankedOptions[0]?.id || 'ACK-ONLY';
  const isFallback = Boolean(plan.plan_source?.startsWith('deterministic_fallback'));
  const isPlanReady = rescue.status === 'PLAN_READY';
  const isClosed = rescue.status === 'CLOSED' || rescue.status === 'ACKED';
  const canAcknowledge = rescue.status === 'OPEN' || rescue.status === 'ESCALATED';

  const smsDigest = buildSmsDigest(plan, rescue, hubCode);
  const waText = buildWhatsAppShareText(plan, rescue, hubCode);
  const waUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;

  const verifiedLabel =
    plan.verified_facts_label ||
    (plan.numbers_verified === false
      ? 'Verification flagged — fallback used'
      : '✓ Grounded against verified tool fixtures');

  const tel = plan.telemetry;
  const telLatencyMs = tel?.latency_ms ?? plan.latency_ms ?? null;
  const telInputTokens = tel?.input_tokens ?? plan.input_tokens ?? null;
  const telOutputTokens = tel?.output_tokens ?? plan.output_tokens ?? null;
  const telEstCostUsd = tel?.est_cost_usd ?? plan.est_cost_usd ?? null;
  const telPollyChars = tel?.polly_chars ?? plan.polly_chars ?? rescue.polly_chars ?? null;
  const telModelRaw = tel?.model_id ?? plan.model_id ?? null;
  const telIsFallback = tel?.is_fallback ?? isFallback;
  const hasTelemetry =
    Boolean(tel) ||
    telLatencyMs != null ||
    telInputTokens != null ||
    telOutputTokens != null ||
    telEstCostUsd != null ||
    telPollyChars != null;
  const telModelLabel = telIsFallback
    ? 'deterministic-fallback'
    : telModelRaw
      ? telModelRaw.replace(/^global\./, '').replace(/^apac\./, '').replace(/^amazon\./, '')
      : plan.plan_source;
  const formattedCost =
    telIsFallback || telEstCostUsd === 0
      ? '$0.00'
      : typeof telEstCostUsd === 'number'
        ? telEstCostUsd < 0.01
          ? `$${telEstCostUsd.toFixed(4)}`
          : `$${telEstCostUsd.toFixed(2)}`
        : null;

  const traceSteps: TraceStep[] =
    plan.trace && plan.trace.length > 0
      ? plan.trace
      : [
          { step: 'Risk Engine', status: 'OK' },
          { step: 'Cedar Guard', status: 'ALLOW' },
          { step: `Tool: alternates (${rankedOptions.length})`, status: 'OK' },
          {
            step: plan.numbers_verified === false ? 'Verifier FLAG' : 'Verifier OK',
            status: plan.numbers_verified === false ? 'FALLBACK' : 'PASS',
            detail: plan.verified_facts_label,
          },
          {
            step: isFallback ? 'Fallback Plan' : `Model (${telModelLabel})`,
            status: isFallback ? 'FALLBACK' : 'OK',
          },
          {
            step:
              rescue.audio_url_en || rescue.audio_url_hi ? 'Polly Kajal MP3' : 'Polly Preview',
            status: rescue.audio_url_en || rescue.audio_url_hi ? 'OK' : 'FALLBACK',
          },
        ];

  const safeAudioEn = isSafeHttpsUrl(rescue.audio_url_en) ? rescue.audio_url_en : null;
  const safeAudioHi = isSafeHttpsUrl(rescue.audio_url_hi) ? rescue.audio_url_hi : null;
  const effectiveVis = typeof visibilityM === 'number' ? visibilityM : 240;
  const ncrTransfer = computeNcrMetroVsCab(effectiveVis);
  const showNcrCalc = hubCode === 'NDLS';

  const speakBrowserFallback = (text: string, lang: 'en' | 'hi') => {
    if (!('speechSynthesis' in window)) return;
    if (speaking === lang) {
      window.speechSynthesis.cancel();
      setSpeaking(null);
      return;
    }
    audioEnRef.current?.pause();
    audioHiRef.current?.pause();
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    utter.rate = 0.96;
    utter.onend = () => setSpeaking(null);
    utter.onerror = () => setSpeaking(null);
    setSpeaking(lang);
    window.speechSynthesis.speak(utter);
  };

  const handleCopySms = async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(smsDigest);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = smsDigest;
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
      setCopiedSms(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedSms(false);
        copyTimerRef.current = null;
      }, 2000);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-red-200 shadow-sm overflow-hidden">
      <div className="bg-slate-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse motion-reduce:animate-none" />
          <span className="text-xs font-bold tracking-wider uppercase">
            Rescue Plan · {rescue.rescue_id} ({rescue.status})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {offlineSaved && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/60 text-sky-100">
              <WifiOff className="w-3 h-3" /> Saved for zero-signal viewing
            </span>
          )}
          <span
            className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${
              isFallback
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
            }`}
          >
            {plan.plan_source}
          </span>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* PLAN_READY durable token lock notice */}
        {isPlanReady && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-lg bg-indigo-50 border border-indigo-200 p-2.5 text-xs text-indigo-950 font-semibold"
          >
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none text-indigo-700 shrink-0" />
            Locking Step Functions <code className="font-mono">taskToken</code>… Acknowledge button
            unlocks as soon as status transitions to <code>OPEN</code>.
          </div>
        )}

        {/* Prominent Recommended Action + Grounding Verification Badge */}
        <div className="rounded-xl bg-slate-50 border border-slate-300 p-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Recommended Action
            </div>
            <div className="text-sm font-extrabold text-slate-900 mt-0.5">
              {plan.recommended_action}
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-bold px-2.5 py-1 rounded-full border ${
              plan.numbers_verified === false
                ? 'bg-amber-100 border-amber-400 text-amber-900'
                : 'bg-emerald-100 border-emerald-400 text-emerald-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {verifiedLabel}
          </span>
        </div>

        {/* FinOps Telemetry / Cost Receipt Pill */}
        {hasTelemetry && (
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-900 text-slate-100 px-3 py-1.5 font-mono text-[11px] border border-slate-700"
            aria-label="Rescue plan telemetry and estimated cost receipt"
          >
            <span className="inline-flex items-center gap-1.5 font-bold text-sky-300">
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              {telModelLabel}
            </span>
            {typeof telLatencyMs === 'number' && (
              <span className="text-slate-200">
                <span className="text-slate-400">latency</span> {Math.round(telLatencyMs)}ms
              </span>
            )}
            {(typeof telInputTokens === 'number' || typeof telOutputTokens === 'number') && (
              <span className="text-slate-200">
                <span className="text-slate-400">tokens</span>{' '}
                {telInputTokens ?? '—'} in / {telOutputTokens ?? '—'} out
              </span>
            )}
            {typeof telPollyChars === 'number' && (
              <span className="text-slate-200">
                <span className="text-slate-400">polly</span> {telPollyChars} chars
              </span>
            )}
            {formattedCost && (
              <span
                className={`ml-auto font-bold px-2 py-0.5 rounded ${
                  telIsFallback || telEstCostUsd === 0
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                    : 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                }`}
              >
                est. {formattedCost}
              </span>
            )}
          </div>
        )}

        {/* Wrapped Strands Step-by-Step Trace Pill Strip (never clipped on desktop/mobile) */}
        <div
          aria-label="Strands rescue workflow execution trace"
          className="flex flex-wrap items-center gap-1.5"
        >
          {traceSteps.map((st, idx) => {
            const cls =
              TRACE_STATUS_CLS[(st.status || 'OK').toUpperCase()] ||
              'bg-slate-100 border-slate-300 text-slate-800';
            return (
              <React.Fragment key={`${st.step}-${idx}`}>
                <span
                  title={st.detail || st.step}
                  className={`shrink-0 inline-flex items-center gap-1 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border ${cls}`}
                >
                  <span>{st.step}</span>
                  <span className="opacity-75">[{st.status}]</span>
                  {typeof st.ms === 'number' && <span className="opacity-70">{Math.round(st.ms)}ms</span>}
                </span>
                {idx < traceSteps.length - 1 && (
                  <span aria-hidden="true" className="text-slate-400 text-xs shrink-0">
                    →
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {isFallback && (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-300 p-2.5 text-xs text-amber-950">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-800" />
            <div className="space-y-1 min-w-0">
              <div>
                <strong>Honest Fallback Active:</strong> Verified deterministic rescue template
                shown (Bedrock unavailable in this AWS account). Never disguised as LLM output.
              </div>
              {plan.fallback_reason &&
                (readOnly ? (
                  <details className="text-[11px] text-amber-900">
                    <summary className="cursor-pointer font-semibold">Technical detail</summary>
                    <p className="font-mono mt-1 break-words">{plan.fallback_reason}</p>
                  </details>
                ) : (
                  <p className="font-mono text-[11px] text-amber-900 break-words">
                    {plan.fallback_reason}
                  </p>
                ))}
            </div>
          </div>
        )}

        {/* Bilingual Briefs + Polly Kajal Audio Players */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                English Brief (en-IN · Kajal)
              </span>
              {!safeAudioEn && (
                <button
                  type="button"
                  onClick={() => speakBrowserFallback(plan.english_brief, 'en')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline"
                >
                  <Volume2 className="w-3.5 h-3.5" /> {speaking === 'en' ? 'Stop EN' : 'Play EN'}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-900 leading-relaxed">{plan.english_brief}</p>
            {safeAudioEn && !audioErr.en ? (
              <audio
                ref={audioEnRef}
                key={safeAudioEn}
                controls
                aria-label="English voice rescue brief by Amazon Polly Kajal"
                className="w-full h-8"
                src={safeAudioEn}
                onPlay={() => audioHiRef.current?.pause()}
                onError={() => setAudioErr((prev) => ({ ...prev, en: true }))}
              />
            ) : (
              <p className="text-[11px] font-mono text-slate-600">
                {audioErr.en
                  ? 'Presigned S3 audio expired — refresh page or use Play EN fallback.'
                  : 'Local preview: Web Speech fallback (AWS deploys Polly Kajal MP3 → private S3 URL).'}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                Hindi Brief (hi-IN · Kajal)
              </span>
              {!safeAudioHi && (
                <button
                  type="button"
                  onClick={() => speakBrowserFallback(plan.hindi_brief, 'hi')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-800 hover:underline"
                >
                  <Volume2 className="w-3.5 h-3.5" /> {speaking === 'hi' ? 'Stop HI' : 'Play HI'}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-900 leading-relaxed">{plan.hindi_brief}</p>
            {safeAudioHi && !audioErr.hi ? (
              <audio
                ref={audioHiRef}
                key={safeAudioHi}
                controls
                aria-label="Hindi voice rescue brief by Amazon Polly Kajal"
                className="w-full h-8"
                src={safeAudioHi}
                onPlay={() => audioEnRef.current?.pause()}
                onError={() => setAudioErr((prev) => ({ ...prev, hi: true }))}
              />
            ) : (
              <p className="text-[11px] font-mono text-slate-600">
                {audioErr.hi
                  ? 'Presigned S3 audio expired — refresh page or use Play HI fallback.'
                  : 'Local preview: Web Speech fallback (AWS deploys Polly Kajal MP3 → private S3 URL).'}
              </p>
            )}
          </div>
        </div>

        {/* Share Power-Ups: WhatsApp Bilingual + <160-Char SMS Digest */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              Low-Signal Share Pack (WhatsApp + SMS Digest)
            </span>
            <span
              className={`font-mono text-[11px] font-semibold ${
                smsDigest.length <= 160 ? 'text-emerald-800' : 'text-red-700'
              }`}
            >
              {smsDigest.length}/160 chars
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-800 bg-white border border-slate-200 rounded px-2.5 py-1.5 break-words">
            {smsDigest}
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Share Bilingual on WhatsApp
            </a>
            <button
              type="button"
              onClick={handleCopySms}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-900 text-xs font-bold transition"
            >
              {copiedSms ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" /> Copied SMS Digest
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy &lt;160-Char SMS
                </>
              )}
            </button>
          </div>
        </div>

        {/* Ranked Onward Alternates (Accessible radiogroup) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              {rankedOptions.length > 0
                ? `Top ${rankedOptions.length} Verified Onward Alternates`
                : 'Onward Alternates'}
            </div>
            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">
              Sample Alternate-Service Fixture Data
            </span>
          </div>

          {rankedOptions.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              No sample alternate-service fixtures exist for this hub/destination pair yet. Check
              NTES / Rail Madad 139 for live onward options, or acknowledge below to close the loop.
            </div>
          ) : (
          <div role="radiogroup" aria-label="Alternate onward services" className="space-y-2">
            {rankedOptions.map((opt, idx) => {
              const active = activeOptId === opt.id;
              const feasClass =
                FEASIBILITY_STYLE[opt.feasibility || ''] ||
                'bg-slate-100 text-slate-800 border-slate-300';
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedOpt(opt.id)}
                  className={`w-full text-left rounded-lg border p-3 transition ${
                    active
                      ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                        #{idx + 1}
                      </span>
                      {opt.mode === 'TRAIN' ? (
                        <Train className="w-4 h-4 text-slate-700" />
                      ) : (
                        <Bus className="w-4 h-4 text-indigo-700" />
                      )}
                      <span className="text-xs font-bold text-slate-900">{opt.service_name}</span>
                      {opt.feasibility && (
                        <span
                          className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border ${feasClass}`}
                        >
                          {opt.feasibility.replace('_', ' ')}
                          {typeof opt.buffer_min === 'number'
                            ? ` (${opt.buffer_min >= 0 ? `+${Math.round(opt.buffer_min)}` : Math.round(opt.buffer_min)}m)`
                            : ''}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs font-semibold text-slate-800">
                      {opt.depart_hhmm} → {opt.arrival_hhmm} · ₹{opt.fare_inr_est}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-700 mt-1">
                    {opt.boarding_point} · ~{opt.transfer_walk_min}m transfer ·{' '}
                    {opt.accessibility_note}
                  </div>
                  {opt.gate_hint && (
                    <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-900 bg-indigo-50 border border-indigo-200 rounded px-2 py-0.5">
                      <MapPin className="w-3 h-3 shrink-0" /> {opt.gate_hint}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          )}
        </div>

        {/* Delhi-NCR Metro (Fog-Immune) vs Cab (Fog-Penalized) Transfer Calculator */}
        {showNcrCalc && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-950">
                <TrainFront className="w-3.5 h-3.5 text-sky-700" />
                NCR Cross-Station: Metro (Fog-Immune) vs Cab
              </div>
              <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-sky-300 text-sky-900">
                vis {ncrTransfer.vis}m · cab ×{ncrTransfer.factor.toFixed(2)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ncrTransfer.routes.map((r) => (
                <div
                  key={r.hub}
                  className="rounded-md bg-white border border-sky-200 p-2 text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-slate-900">{r.label}</span>
                    {r.savedMin > 0 && (
                      <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0">
                        +{r.savedMin}m saved
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-600">{r.line}</div>
                  <div className="flex items-center justify-between font-mono text-[10px] pt-0.5">
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                      <TrainFront className="w-3 h-3" /> {r.metroMin}m
                    </span>
                    <span className="inline-flex items-center gap-1 text-red-800">
                      <Car className="w-3 h-3" /> {r.cabMin}m
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-sky-900/80">
              Illustrative Delhi-NCR travel heuristic from NDLS comparing fog-immune Metro vs
              surface road cab/auto inflated by IMD visibility penalty. Check live DMRC status.
            </p>
          </div>
        )}

        {/* Passenger Acknowledge Button */}
        {!readOnly &&
          (isClosed ? (
            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Rescue closed by <span className="font-mono">{rescue.acked_by}</span> — Option{' '}
                <span className="font-mono">{rescue.selected_option_id}</span>
                {rescue.ack_note ? ` · "${rescue.ack_note}"` : ''}.
              </span>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy || !canAcknowledge}
              onClick={() => onAcknowledge(activeOptId)}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold transition"
            >
              {busy
                ? 'Sending SendTaskSuccess...'
                : !canAcknowledge
                  ? `Waiting for OPEN state (currently ${rescue.status})...`
                  : `I Acknowledge — Take ${activeOptId}`}
            </button>
          ))}
      </div>
    </div>
  );
};
