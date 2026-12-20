import React from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  CloudFog,
  Clock,
  Activity,
  Lock,
  Wind,
  Thermometer,
  Info,
  Timer,
} from 'lucide-react';
import type { AlertExpiry, RiskState, TelemetryPing } from '../lib/types';
import { computeValidUntilIst } from '../lib/localMath';

interface Props {
  riskState: RiskState;
  latestPing: TelemetryPing | null;
  pings: TelemetryPing[];
  alertExpiry?: AlertExpiry;
  fogpassActive?: boolean;
}

const STATE_STYLE: Record<
  RiskState,
  { banner: string; badge: string; title: string; subtitle: string; icon: React.ReactNode }
> = {
  GREEN: {
    banner: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    badge: 'bg-emerald-700 text-white',
    title: 'SAFE TO TRANSFER',
    subtitle:
      'Expected connection buffer comfortably clears hub transfer. Privacy Quiet Mode active.',
    icon: <ShieldCheck className="w-6 h-6 text-emerald-700" />,
  },
  AMBER: {
    banner: 'bg-amber-50 border-amber-300 text-amber-950',
    badge: 'bg-amber-700 text-white',
    title: 'WATCH CLOSELY',
    subtitle:
      'Fog severity or stale telemetry is narrowing transfer buffer. Keep backup options visible.',
    icon: <AlertTriangle className="w-6 h-6 text-amber-800" />,
  },
  RED: {
    banner: 'bg-red-50 border-red-300 text-red-950',
    badge: 'bg-red-700 text-white',
    title: 'RESCUE PLAN ACTIVE',
    subtitle:
      'Missed-connection risk breached threshold (or freshness lock held). Execute backup plan.',
    icon: <ShieldAlert className="w-6 h-6 text-red-700" />,
  },
};

export const RiskGaugeAndBand: React.FC<Props> = ({
  riskState,
  latestPing,
  pings,
  alertExpiry,
  fogpassActive = true,
}) => {
  const st = STATE_STYLE[riskState];
  const pMissPct = latestPing ? (latestPing.risk.p_miss * 100).toFixed(1) : '0.0';
  const margin = latestPing ? latestPing.risk.expected_margin_min : 0;
  const p10 = latestPing ? latestPing.risk.p10_margin_min : 0;
  const p90 = latestPing ? latestPing.risk.p90_margin_min : 0;

  // Map [-80, +70] min onto [0, 100]% bar width
  const minVal = -80;
  const maxVal = 70;
  const toPct = (v: number) => Math.max(0, Math.min(100, ((v - minVal) / (maxVal - minVal)) * 100));
  const zeroPct = toPct(0);
  const p10Pct = toPct(p10);
  const p90Pct = toPct(p90);
  const muPct = toPct(margin);
  const leftClamped = p10 < minVal;
  const rightClamped = p90 > maxVal;

  const freshnessHeld =
    !!latestPing &&
    riskState === 'RED' &&
    latestPing.hysteresis?.prev_state === 'RED' &&
    latestPing.hysteresis?.new_state === 'RED' &&
    latestPing.risk.p_miss < 0.48 &&
    latestPing.telemetry_age_min > 20;

  const effectiveFogpass = latestPing?.fogpass_active ?? fogpassActive;

  const isWeatherFallback =
    latestPing?.data_source_badge === 'WEATHER_FALLBACK' ||
    latestPing?.fog?.weather_badge === 'WEATHER_FALLBACK';

  const resolvedExpiry = latestPing?.alert_expiry || alertExpiry;
  const validUntilIst =
    resolvedExpiry?.valid_until_ist ||
    computeValidUntilIst(latestPing?.fog?.observed_hour_ist, resolvedExpiry?.validity_window_min ?? 20);
  const showExpiryClock = riskState === 'AMBER' || riskState === 'RED';

  // Collision-safe SVG sizing for >5 pings
  const manyPings = pings.length > 5;
  const svgWidth = 680;
  const plotLeft = 46;
  const plotRight = 656;
  const plotWidth = plotRight - plotLeft;
  const plotTop = 18;
  const plotHeight = 122;
  const plotBottom = plotTop + plotHeight;

  const xForIdx = (idx: number) => {
    if (pings.length === 1) return plotLeft + plotWidth / 2;
    const pad = 42;
    return plotLeft + pad + (idx / (pings.length - 1)) * (plotWidth - pad * 2);
  };
  const yForPMiss = (p: number) => plotBottom - Math.max(0, Math.min(1, p)) * plotHeight;

  const y70 = yForPMiss(0.7);
  const y48 = yForPMiss(0.48);
  const y35 = yForPMiss(0.35);

  return (
    <div className="space-y-4">
      {/* Status Decision Banner */}
      <div
        role="status"
        aria-live="polite"
        className={`rounded-xl border p-4 sm:p-5 transition-colors ${st.banner}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 shrink-0">{st.icon}</div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-xs font-bold tracking-wider px-2.5 py-0.5 rounded-full ${st.badge}`}
                >
                  {riskState}
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">{st.title}</h2>
                {freshnessHeld && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-red-950 text-white">
                    <Lock className="w-3 h-3" /> Freshness Lock Held (&gt;20m stale)
                  </span>
                )}
                {showExpiryClock && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-900 text-amber-300 border border-amber-400/50">
                    <Timer className="w-3 h-3" /> Valid Until {validUntilIst}
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-800 mt-1">{st.subtitle}</p>
            </div>
          </div>

          {latestPing && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white border border-slate-300 text-slate-800">
                {latestPing.data_source_badge}
              </span>
              {isWeatherFallback && (
                <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-md bg-amber-100 border border-amber-400 text-amber-900">
                  WEATHER_FALLBACK
                </span>
              )}
              <span
                className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                  latestPing.risk.telemetry_confidence === 'HIGH'
                    ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                    : latestPing.risk.telemetry_confidence === 'MEDIUM'
                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                      : 'bg-red-100 border-red-400 text-red-900'
                }`}
              >
                CONF: {latestPing.risk.telemetry_confidence}
              </span>
              <span
                className={`font-mono text-[11px] font-semibold px-2 py-1 rounded-md border ${
                  (latestPing.fogpass_active ?? fogpassActive)
                    ? 'bg-sky-50 border-sky-300 text-sky-900'
                    : 'bg-orange-100 border-orange-400 text-orange-950'
                }`}
              >
                {(latestPing.fogpass_active ?? fogpassActive)
                  ? 'FogPASS 75 kmph'
                  : 'FogPASS OFF 60 kmph'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Signature Naive Tracker vs. KohraRelay Freshness-Lock Side-by-Side Diff */}
      {freshnessHeld && latestPing && (
        <div
          role="region"
          aria-label="Naive tracker versus KohraRelay freshness-lock comparison"
          className="rounded-xl border-2 border-red-300 bg-white shadow-sm overflow-hidden"
        >
          <div className="bg-slate-900 text-white px-4 py-2 flex items-center justify-between gap-2 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              Why KohraRelay Beats Naive ETA Trackers ({latestPing.station_code})
            </span>
            <span className="font-mono text-[11px] text-amber-300">
              Signature Freshness-Lock Diff
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4 bg-slate-50 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Naive Tracker (No Staleness Gate)
              </div>
              <div className="flex items-center gap-2 text-lg font-extrabold font-mono text-emerald-800">
                {pMissPct}% · Safe? ✅
              </div>
              <p className="text-xs text-slate-700">
                Trusts the optimistic raw point estimate alone and prematurely clears the alert —{' '}
                <strong>risks false clear &amp; missed connection</strong> for waiting family.
              </p>
            </div>
            <div className="p-4 bg-red-50/70 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-red-900">
                KohraRelay Freshness Lock
              </div>
              <div className="flex items-center gap-2 text-lg font-extrabold font-mono text-red-800">
                <Lock className="w-4 h-4 shrink-0" />
                RED HELD · {latestPing.telemetry_age_min}m stale
              </div>
              <p className="text-xs text-red-950">
                Ping age ({latestPing.telemetry_age_min}m &gt; 20m lock) and downside margin{' '}
                <strong className="font-mono">p10 = {p10.toFixed(1)}m</strong> keep rescue active
                until a fresh ping confirms recovery.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      {latestPing && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" /> Miss Risk P(miss)
            </div>
            <div className="text-2xl font-extrabold font-mono mt-1 text-slate-900">{pMissPct}%</div>
            <div className="text-xs text-slate-600 mt-0.5">
              {latestPing.station_name}{' '}
              <span className="whitespace-nowrap">({latestPing.t_minus || 'LIVE'})</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Margin <span className="normal-case">(μ ± σ)</span>
            </div>
            <div
              className={`text-2xl font-extrabold font-mono mt-1 ${
                margin < 0 ? 'text-red-700' : p10 < 0 ? 'text-amber-800' : 'text-emerald-800'
              }`}
            >
              {margin >= 0 ? `+${margin.toFixed(1)}` : margin.toFixed(1)}m
            </div>
            <div className="text-xs font-mono text-slate-600 mt-0.5">
              p10 {p10.toFixed(1)}m · p90 {p90 >= 0 ? `+${p90.toFixed(1)}` : p90.toFixed(1)}m
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <CloudFog className="w-3.5 h-3.5" /> IMD Fog Band
            </div>
            <div className="text-sm font-bold mt-1.5 text-slate-900">
              {latestPing.fog.imd_band.replace(/_/g, ' ')}
            </div>
            <div className="text-xs font-mono text-slate-600 mt-1">
              {latestPing.fog.visibility_m}m vis · S={latestPing.fog.severity.toFixed(3)}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Telemetry Staleness
            </div>
            <div
              className={`text-2xl font-extrabold font-mono mt-1 ${
                latestPing.telemetry_age_min > 20 ? 'text-red-700' : 'text-emerald-800'
              }`}
            >
              {latestPing.telemetry_age_min} min
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              +{latestPing.risk.expected_extra_fog_delay_min.toFixed(1)}m fog ·{' '}
              {latestPing.risk.effective_transfer_min.toFixed(0)}m walk
            </div>
          </div>
        </div>
      )}

      {/* Visual p10-p90 Margin Bar + Full Weather Telemetry + In-Card Heuristic Disclaimer */}
      {latestPing && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Projected Transfer Margin — p10 to p90 Uncertainty Band
            </h3>
            <span className="font-mono text-[11px] text-slate-600">
              0m = Missed Connection Cutoff ({latestPing.minutes_to_leg2_cutoff}m to Leg-2 cutoff)
            </span>
          </div>

          <div className="relative h-10 bg-slate-100 rounded-lg overflow-hidden border border-slate-200">
            <div
              className="absolute inset-y-0 left-0 bg-red-100/80"
              style={{ width: `${zeroPct}%` }}
            />
            <div
              className={`absolute top-2.5 h-5 rounded-md border ${
                p10 < 0
                  ? 'bg-red-500/25 border-red-600'
                  : 'bg-emerald-500/25 border-emerald-700'
              }`}
              style={{
                left: `${p10Pct}%`,
                width: `${Math.max(2, p90Pct - p10Pct)}%`,
              }}
            />
            <div
              className="absolute inset-y-0 w-0.5 bg-slate-900 z-10"
              style={{ left: `${zeroPct}%` }}
            />
            <div
              className={`absolute top-1.5 w-3 h-7 -ml-1.5 rounded-sm z-20 border-2 border-white shadow ${
                margin < 0 ? 'bg-red-700' : p10 < 0 ? 'bg-amber-600' : 'bg-emerald-700'
              }`}
              style={{ left: `${muPct}%` }}
              title={`Expected margin: ${margin.toFixed(1)} min`}
            />
          </div>

          <div className="flex justify-between font-mono text-[11px] text-slate-600">
            <span>{leftClamped ? `← ${p10.toFixed(0)}m (clamped)` : '-80m (Missed)'}</span>
            <span className="font-bold text-slate-900">0m Cutoff</span>
            <span>{rightClamped ? `+${p90.toFixed(0)}m (clamped) →` : '+70m (Safe)'}</span>
          </div>

          {/* Full Weather Telemetry Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] font-mono">
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 flex items-center gap-1.5 text-slate-800">
              <Thermometer className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span>
                T {latestPing.fog.temp_c.toFixed(1)}°C / Td {latestPing.fog.dew_point_c.toFixed(1)}°C
              </span>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-slate-800">
              ΔT spread: <strong>{latestPing.fog.dew_point_spread_c.toFixed(1)}°C</strong>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 flex items-center gap-1.5 text-slate-800">
              <Wind className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span>Wind {latestPing.fog.wind_kmh.toFixed(1)} km/h</span>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-slate-800">
              WMO code: <strong>{latestPing.fog.weather_code}</strong> · {latestPing.remaining_distance_km} km left
            </div>
          </div>

          {latestPing.narrative && (
            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              {latestPing.narrative}
            </p>
          )}

          {/* In-Card Calibrated Heuristic Disclaimer */}
          <p className="flex items-start gap-1.5 text-[11px] text-slate-600 border-t border-slate-100 pt-2">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-600" />
            <span>
              <strong>Calibrated Heuristic:</strong> IMD visibility bands drive KohraRelay&apos;s
              deterministic fog-delay &amp; staleness variance model (0.28 min/km baseline;{' '}
              {effectiveFogpass ? 'FogPASS active' : 'FogPASS failed ×1.25 penalty'}). Not an official
              Indian Railways operational formula.
            </span>
          </p>
        </div>
      )}

      {/* Upgraded SVG Hysteresis Trajectory */}
      {pings.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Hysteresis Risk Timeline — P(miss) vs. Asymmetric Thresholds
            </h3>
            <span className="font-mono text-[11px] text-slate-600">
              35% Watch · 48% Stand-down (age ≤20m) · 70% Red · 🔒 Held RED
            </span>
          </div>
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgWidth} 182`}
              className="w-full min-w-[520px] h-44"
              role="img"
              aria-label={`Hysteresis risk timeline across ${pings.length} checkpoint pings. Current state ${riskState} with ${pMissPct} percent miss risk.`}
            >
            <title>KohraRelay Hysteresis Risk Timeline</title>
            {/* Zone fills */}
            <rect
              x={plotLeft}
              y={plotTop}
              width={plotWidth}
              height={y70 - plotTop}
              fill="#FEE2E2"
              opacity="0.65"
            />
            <rect
              x={plotLeft}
              y={y70}
              width={plotWidth}
              height={y35 - y70}
              fill="#FEF3C7"
              opacity="0.65"
            />
            <rect
              x={plotLeft}
              y={y35}
              width={plotWidth}
              height={plotBottom - y35}
              fill="#DCFCE7"
              opacity="0.65"
            />
            <rect
              x={plotLeft}
              y={plotTop}
              width={plotWidth}
              height={plotHeight}
              fill="none"
              stroke="#CBD5E1"
              rx="4"
            />

            {/* Threshold lines */}
            {[
              { y: y70, label: '70% RED', color: '#991B1B', dy: -4 },
              { y: y48, label: '48% LOCK', color: '#7F1D1D', dy: -4 },
              { y: y35, label: '35% WATCH', color: '#92400E', dy: 11 },
            ].map((t) => (
              <g key={t.label}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={t.y}
                  y2={t.y}
                  stroke={t.color}
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                  opacity="0.85"
                />
                <text
                  x={plotLeft + 6}
                  y={t.y + t.dy}
                  fontSize="9.5"
                  textAnchor="start"
                  fill={t.color}
                  fontWeight="700"
                >
                  {t.label}
                </text>
              </g>
            ))}

            {/* Y-axis ticks */}
            {[0, 50, 100].map((v) => {
              const y = yForPMiss(v / 100);
              return (
                <text
                  key={v}
                  x={plotLeft - 7}
                  y={y + 3}
                  fontSize="9.5"
                  textAnchor="end"
                  fill="#475569"
                  fontWeight="600"
                >
                  {v}%
                </text>
              );
            })}

            {/* Line path */}
            {pings.length > 1 && (
              <polyline
                fill="none"
                stroke="#1E3A8A"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={pings.map((p, idx) => `${xForIdx(idx)},${yForPMiss(p.risk.p_miss)}`).join(' ')}
              />
            )}

            {/* Data points with padlock markers & collision-safe labels */}
            {pings.map((p, idx) => {
              const x = xForIdx(idx);
              const y = yForPMiss(p.risk.p_miss);
              const isHeldRed =
                p.hysteresis.new_state === 'RED' &&
                p.hysteresis.prev_state === 'RED' &&
                p.risk.p_miss < 0.48 &&
                p.telemetry_age_min > 20;
              const fill =
                p.hysteresis.new_state === 'RED'
                  ? '#B91C1C'
                  : p.hysteresis.new_state === 'AMBER'
                    ? '#92400E'
                    : '#047857';
              const valueOffset = isHeldRed ? -16 : manyPings && idx % 2 === 1 ? 18 : -11;
              const axisY = manyPings && idx % 2 === 1 ? 171 : 156;
              return (
                <g key={`${p.timestamp}-${idx}`}>
                  <circle cx={x} cy={y} r="6.5" fill={fill} stroke="#FFFFFF" strokeWidth="2" />
                  {isHeldRed && (
                    <g transform={`translate(${x + 10}, ${y - 6})`} aria-label="Freshness lock held">
                      <rect x="0" y="3" width="9" height="7" rx="1.5" fill="#7F1D1D" />
                      <path
                        d="M2,3 V1.8 A2.5,2.5 0 0,1 7,1.8 V3"
                        fill="none"
                        stroke="#7F1D1D"
                        strokeWidth="1.4"
                      />
                    </g>
                  )}
                  <text
                    x={x}
                    y={Math.max(13, Math.min(plotBottom - 3, y + valueOffset))}
                    fontSize="10"
                    fontWeight="700"
                    textAnchor="middle"
                    fill={fill}
                  >
                    {(p.risk.p_miss * 100).toFixed(1)}%
                  </text>
                  <text
                    x={x}
                    y={axisY}
                    fontSize="9.5"
                    fontWeight="600"
                    textAnchor="middle"
                    fill="#1E293B"
                  >
                    {p.station_code} ({p.telemetry_age_min}m)
                  </text>
                </g>
              );
            })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
