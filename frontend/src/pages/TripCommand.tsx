import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Sliders,
  CloudDownload,
  RefreshCw,
  Sparkles,
  Play,
  Square,
  Gauge,
} from 'lucide-react';
import {
  CORRIDORS,
  type CorridorId,
  type ProbeAction,
  type RiskState,
  type TripBundle,
} from '../lib/types';
import { RiskGaugeAndBand } from '../components/RiskGaugeAndBand';
import { RescuePlanCard } from '../components/RescuePlanCard';
import { FamilyRelayConsole } from '../components/FamilyRelayConsole';
import { CedarAuditDrawer } from '../components/CedarAuditDrawer';
import { CounterfactualAndTdrCard } from '../components/CounterfactualAndTdrCard';

interface Props {
  bundle: TripBundle;
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disabled';
  onStep: (payload: {
    checkpoint_step?: number;
    fresh_ping_demo?: boolean;
    reported_delay_min?: number;
    telemetry_age_min?: number;
    mobility?: string;
    visibility_m?: number;
    use_live_weather?: boolean;
    fogpass_active?: boolean;
  }) => Promise<void> | void;
  onAcknowledge: (actor: 'passenger' | 'family', optionId: string, ackNote?: string) => void;
  onProbe: (
    action: ProbeAction,
    timedOut: boolean,
    overrideState?: RiskState,
  ) => void;
  busy?: boolean;
}

export const TripCommand: React.FC<Props> = ({
  bundle,
  wsStatus,
  onStep,
  onAcknowledge,
  onProbe,
  busy,
}) => {
  const { trip, pings, latest_rescue, audits } = bundle;
  const corridorId: CorridorId =
    trip.corridor_id === 'CNB-NDLS-UMB' ? 'CNB-NDLS-UMB' : 'BPL-NDLS-DDN';
  const corridor = CORRIDORS[corridorId];
  const checkpoints = corridor.checkpoints;

  const latestPing = pings.length ? pings[pings.length - 1] : null;
  const activeStep = latestPing?.step ?? 0;
  const stressStep = Math.max(1, activeStep);
  const nextStepIdx = Math.min(checkpoints.length, activeStep + 1);

  const [delaySlider, setDelaySlider] = useState(latestPing?.reported_delay_min ?? 38);
  const [ageSlider, setAgeSlider] = useState(latestPing?.telemetry_age_min ?? 38);
  const [visSlider, setVisSlider] = useState(latestPing?.fog?.visibility_m ?? 240);
  const [mobility, setMobility] = useState((trip.mobility || 'elderly').toLowerCase());
  const [useLiveWeather, setUseLiveWeather] = useState(false);
  const [fogpassActive, setFogpassActive] = useState(latestPing?.fogpass_active ?? true);
  const [autoPlaying, setAutoPlaying] = useState(false);

  // Sync sliders whenever a new ping arrives (keyed by timestamp so background polls don't overwrite drags)
  useEffect(() => {
    if (latestPing) {
      setDelaySlider(latestPing.reported_delay_min);
      setAgeSlider(latestPing.telemetry_age_min);
      setVisSlider(latestPing.fog?.visibility_m ?? 240);
      if (typeof latestPing.fogpass_active === 'boolean') {
        setFogpassActive(latestPing.fogpass_active);
      }
    }
  }, [latestPing?.timestamp, latestPing?.step, latestPing?.station_code]);

  // Reset per-trip controls when switching trips
  useEffect(() => {
    setMobility((trip.mobility || 'elderly').toLowerCase());
    setFogpassActive(latestPing?.fogpass_active ?? true);
    setAutoPlaying(false);
  }, [trip.trip_id]);

  // Auto-Play Story loop across checkpoints 1 -> 4
  useEffect(() => {
    if (!autoPlaying || busy) return;
    if (activeStep >= checkpoints.length && pings.length >= checkpoints.length) {
      setAutoPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const targetStep = Math.min(checkpoints.length, activeStep + 1);
      void onStep({
        checkpoint_step: targetStep,
        use_live_weather: useLiveWeather,
        fogpass_active: fogpassActive,
      });
      if (targetStep >= checkpoints.length) {
        setAutoPlaying(false);
      }
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [autoPlaying, busy, activeStep, pings.length, checkpoints.length, onStep, useLiveWeather, fogpassActive]);

  const handleToggleAutoPlay = async () => {
    if (autoPlaying) {
      setAutoPlaying(false);
      return;
    }
    if (activeStep >= checkpoints.length) {
      // Wait for Step 1 to complete so the effect doesn't immediately cancel on stale activeStep=4
      await onStep({
        checkpoint_step: 1,
        use_live_weather: useLiveWeather,
        fogpass_active: fogpassActive,
      });
    }
    setAutoPlaying(true);
  };

  const showFreshButton =
    trip.risk_state === 'RED' ||
    (latestPing && (latestPing.station_code === 'PWL' || latestPing.station_code === 'ANVT'));

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-5">
      {/* Checkpoint Stepper Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono font-semibold text-slate-600">
              TRIP {trip.trip_id} · {trip.leg1} → {trip.leg2} · LAYOVER {trip.layover_min}m (
              {trip.mobility_multiplier}×)
            </div>
            <h2 className="text-sm font-bold text-slate-900 mt-0.5">{corridor.title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1.5 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={useLiveWeather}
                onChange={(e) => setUseLiveWeather(e.target.checked)}
                className="rounded border-slate-400"
              />
              <CloudDownload className="w-3.5 h-3.5" /> Live Open-Meteo
            </label>

            <button
              type="button"
              onClick={() => setFogpassActive((v) => !v)}
              aria-pressed={!fogpassActive}
              title="Toggle FogPASS locomotive speed guidance (75 kmph equipped vs 60 kmph failed)"
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border transition ${
                fogpassActive
                  ? 'bg-sky-50 border-sky-300 text-sky-900 hover:bg-sky-100'
                  : 'bg-orange-100 border-orange-400 text-orange-950 hover:bg-orange-200'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              {fogpassActive ? 'FogPASS: 75 kmph' : 'FogPASS OFF: 60 kmph'}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleAutoPlay()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                autoPlaying
                  ? 'bg-amber-100 border-amber-400 text-amber-950'
                  : 'bg-indigo-50 border-indigo-300 text-indigo-950 hover:bg-indigo-100'
              }`}
            >
              {autoPlaying ? (
                <>
                  <Square className="w-3 h-3 fill-current" /> Stop Story
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" /> Auto-Play Story
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void onStep({
                  checkpoint_step: nextStepIdx,
                  use_live_weather: useLiveWeather,
                  fogpass_active: fogpassActive,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold transition"
            >
              {busy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              {activeStep < checkpoints.length
                ? `Run Step ${nextStepIdx}: ${checkpoints[nextStepIdx - 1].station_code}`
                : `Re-run Step ${checkpoints.length} (${checkpoints[checkpoints.length - 1].station_code})`}
            </button>
          </div>
        </div>

        {/* Checkpoint Cards: distinctly style ACTIVE vs COMPLETED vs UPCOMING */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {checkpoints.map((cp) => {
            const isActive = latestPing?.step === cp.step;
            const completed =
              !isActive && pings.some((p) => p.step === cp.step && p.station_code === cp.station_code);
            return (
              <button
                key={cp.step}
                type="button"
                disabled={busy}
                aria-current={isActive ? 'step' : undefined}
                onClick={() => {
                  setAutoPlaying(false);
                  void onStep({
                    checkpoint_step: cp.step,
                    use_live_weather: useLiveWeather,
                    fogpass_active: fogpassActive,
                  });
                }}
                className={`text-left rounded-lg border px-3 py-2 transition ${
                  isActive
                    ? 'bg-slate-900 border-slate-900 text-white ring-2 ring-amber-400 shadow-sm'
                    : completed
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950 hover:border-emerald-400'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono font-bold">
                  <span>
                    {isActive ? '● ' : completed ? '✓ ' : ''}STEP {cp.step} · {cp.station_code}
                  </span>
                  <span className={isActive ? 'text-amber-300' : 'text-slate-600'}>
                    {cp.t_minus}
                  </span>
                </div>
                <div className="text-[11px] font-semibold mt-0.5 truncate">{cp.station_name}</div>
              </button>
            );
          })}
        </div>

        {showFreshButton && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
            <span className="text-xs text-slate-700">
              <strong>Demo Signature:</strong> Compare the stale optimistic ping (RED held) against
              a 15m fresh ping releasing the lock <code>RED → AMBER</code>:
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void onStep({
                  fresh_ping_demo: true,
                  use_live_weather: useLiveWeather,
                  fogpass_active: fogpassActive,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
            >
              <Sparkles className="w-3.5 h-3.5" /> Test Fresh Ping (15m)
            </button>
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 space-y-5">
          <RiskGaugeAndBand
            riskState={trip.risk_state}
            latestPing={latestPing}
            pings={pings}
            alertExpiry={bundle.alert_expiry}
            fogpassActive={fogpassActive}
          />
          <RescuePlanCard
            tripId={trip.trip_id}
            hubCode={trip.hub_code}
            rescue={latest_rescue}
            onAcknowledge={(optId) => onAcknowledge('passenger', optId)}
            busy={busy}
          />

          {/* Interactive Stress-Tester (PRESERVES active checkpoint_step!) */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                <Sliders className="w-3.5 h-3.5" /> Fog &amp; Telemetry Stress-Tester (Step{' '}
                {stressStep} · SIMULATED_PING)
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onStep({
                    checkpoint_step: stressStep,
                    reported_delay_min: delaySlider,
                    telemetry_age_min: ageSlider,
                    visibility_m: visSlider,
                    mobility,
                    use_live_weather: useLiveWeather,
                    fogpass_active: fogpassActive,
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold disabled:opacity-50"
              >
                Apply Override (Step {stressStep})
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  Reported Delay: <span className="font-mono">{delaySlider}m</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={120}
                  value={delaySlider}
                  onChange={(e) => setDelaySlider(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  Telemetry Age: <span className="font-mono">{ageSlider}m</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={ageSlider}
                  onChange={(e) => setAgeSlider(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  Visibility: <span className="font-mono">{visSlider}m</span>
                </span>
                <input
                  type="range"
                  min={20}
                  max={2000}
                  step={10}
                  value={visSlider}
                  onChange={(e) => setVisSlider(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Mobility Profile</span>
                <select
                  value={mobility}
                  onChange={(e) => setMobility(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-900"
                >
                  <option value="standard">Standard (1.0×)</option>
                  <option value="family_luggage">Family (1.35×)</option>
                  <option value="elderly">Elderly (1.5×)</option>
                  <option value="wheelchair">Wheelchair (1.65×)</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-5">
          <FamilyRelayConsole
            tripId={trip.trip_id}
            wsStatus={wsStatus}
            rescue={latest_rescue}
            onFamilyAcknowledge={(optId, ackNote) => onAcknowledge('family', optId, ackNote)}
            busy={busy}
          />
          <CedarAuditDrawer
            tripId={trip.trip_id}
            riskState={trip.risk_state}
            audits={audits}
            onProbe={onProbe}
            busy={busy}
          />
        </div>
      </div>

      {/* Counterfactual 4x4 Matrix + IRCTC Rule 13(3) TDR Exposure Card */}
      <CounterfactualAndTdrCard
        trip={trip}
        latestPing={latestPing}
        fogpassActive={fogpassActive}
      />
    </div>
  );
};
