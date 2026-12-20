import React, { useState } from 'react';
import { ArrowRight, CloudFog, ShieldCheck, Radio, Volume2, Plus, TrainFront } from 'lucide-react';
import { CORRIDORS, type CorridorId } from '../lib/types';

interface Props {
  selectedCorridor: CorridorId;
  onSelectCorridor: (id: CorridorId) => void;
  onStartReplay: (corridorId: CorridorId) => void;
  onCreateTrip: (payload: {
    leg1: string;
    leg2: string;
    hub_code: string;
    destination: string;
    layover_min: number;
    mobility: string;
    family_email?: string;
  }) => void;
  busy?: boolean;
  error?: string | null;
}

export const HomeReplay: React.FC<Props> = ({
  selectedCorridor,
  onSelectCorridor,
  onStartReplay,
  onCreateTrip,
  busy,
  error,
}) => {
  const [showCustom, setShowCustom] = useState(false);
  const [leg1, setLeg1] = useState('12001 Bhopal Shatabdi (Sample)');
  const [leg2, setLeg2] = useState('12055 DDN Janshatabdi (Sample)');
  const [hub, setHub] = useState('NDLS');
  const [dest, setDest] = useState('DDN');
  const [layover, setLayover] = useState(85);
  const [mobility, setMobility] = useState('elderly');
  const [email, setEmail] = useState('');

  const activeCorridor = CORRIDORS[selectedCorridor];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLeg1 = leg1.trim();
    const cleanLeg2 = leg2.trim();
    if (!cleanLeg1 || !cleanLeg2) return;
    const clampedLayover = Math.max(15, Math.min(720, Math.round(Number(layover) || 85)));
    onCreateTrip({
      leg1: cleanLeg1,
      leg2: cleanLeg2,
      hub_code: hub,
      destination: dest,
      layover_min: clampedLayover,
      mobility,
      family_email: email.trim() || undefined,
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-5 sm:py-7 space-y-5">
      {/* Compact Hero tuned to fit Headline + Corridor Selector + CTA + 3 Pillars above the fold at 1280x720 */}
      <div className="bg-[#0B1220] text-white rounded-2xl p-5 sm:p-7 shadow-xl border border-slate-800 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono font-semibold uppercase tracking-wider px-3 py-1 rounded-full bg-white/10 text-sky-200 border border-white/15">
              <CloudFog className="w-3.5 h-3.5" /> WeMakeDevs × AWS Winter Hacks 2026 · ap-south-1
            </div>
            <span className="text-[11px] font-mono text-slate-300">
              Zero login · Instant replay
            </span>
          </div>

          <div className="max-w-3xl space-y-2.5">
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] [text-wrap:balance]">
              Don&apos;t get stranded at a foggy junction at 2&nbsp;AM.
            </h1>
            <p className="text-sm text-slate-200 leading-relaxed">
              <strong>KohraRelay</strong> turns stale winter train updates and live Open-Meteo fog
              feeds into one calm decision —{' '}
              <span className="text-emerald-300 font-semibold">GREEN</span>,{' '}
              <span className="text-amber-300 font-semibold">AMBER</span>, or{' '}
              <span className="text-red-300 font-semibold">RED</span> — with freshness-locked
              hysteresis, fail-closed <strong>AWS Cedar</strong>, verified{' '}
              <strong>Bedrock Nova</strong> rescue briefs, bilingual <strong>Polly Kajal</strong>{' '}
              audio, and durable <strong>Step Functions</strong> family relay.
            </p>
          </div>

          {/* 2-Corridor Selector */}
          <div
            role="radiogroup"
            aria-label="Select North India fog corridor replay"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-3xl"
          >
            {(Object.keys(CORRIDORS) as CorridorId[]).map((cid) => {
              const c = CORRIDORS[cid];
              const active = cid === selectedCorridor;
              return (
                <button
                  key={cid}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectCorridor(cid)}
                  className={`text-left rounded-xl border px-3.5 py-2.5 transition ${
                    active
                      ? 'bg-white/15 border-amber-400 ring-1 ring-amber-400'
                      : 'bg-white/5 border-white/15 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                    <TrainFront className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    {c.shortLabel}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">{c.subtitle}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartReplay(selectedCorridor)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-extrabold text-sm shadow-lg transition"
            >
              {busy ? 'Seeding Replay...' : `Replay ${activeCorridor.shortLabel}`}
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-expanded={showCustom}
              onClick={() => setShowCustom((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white font-semibold text-sm transition"
            >
              <Plus className="w-4 h-4" /> Plan My Winter Trip
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs bg-red-900/70 border border-red-400 text-red-50 rounded-lg px-3 py-2"
            >
              {error}
            </div>
          )}
        </div>
      </div>

      {/* Custom Trip Form */}
      {showCustom && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">Plan a Two-Leg Winter Connection</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <label htmlFor="custom-leg1" className="space-y-1">
              <span className="font-semibold text-slate-700">Leg 1 Train</span>
              <input
                id="custom-leg1"
                name="leg1"
                required
                value={leg1}
                onChange={(e) => setLeg1(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              />
            </label>
            <label htmlFor="custom-leg2" className="space-y-1">
              <span className="font-semibold text-slate-700">Leg 2 Connecting Train</span>
              <input
                id="custom-leg2"
                name="leg2"
                required
                value={leg2}
                onChange={(e) => setLeg2(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              />
            </label>
            <label htmlFor="custom-hub" className="space-y-1">
              <span className="font-semibold text-slate-700">Transfer Hub</span>
              <select
                id="custom-hub"
                name="hub_code"
                value={hub}
                onChange={(e) => setHub(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              >
                <option value="NDLS">New Delhi (NDLS · 18m base)</option>
                <option value="NZM">Hazrat Nizamuddin (NZM · 16m base)</option>
                <option value="AGC">Agra Cantt (AGC · 15m base)</option>
                <option value="CNB">Kanpur Central (CNB · 17m base)</option>
              </select>
            </label>
            <label htmlFor="custom-dest" className="space-y-1">
              <span className="font-semibold text-slate-700">Destination</span>
              <select
                id="custom-dest"
                name="destination"
                value={dest}
                onChange={(e) => setDest(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              >
                <option value="DDN">Dehradun (DDN)</option>
                <option value="UMB">Ambala Cantt (UMB)</option>
              </select>
            </label>
            <label htmlFor="custom-layover" className="space-y-1">
              <span className="font-semibold text-slate-700">Scheduled Layover (min)</span>
              <input
                id="custom-layover"
                name="layover_min"
                type="number"
                required
                min={15}
                max={720}
                value={layover}
                onChange={(e) => setLayover(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 font-mono"
              />
            </label>
            <label htmlFor="custom-mobility" className="space-y-1">
              <span className="font-semibold text-slate-700">Mobility Profile</span>
              <select
                id="custom-mobility"
                name="mobility"
                value={mobility}
                onChange={(e) => setMobility(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              >
                <option value="standard">Standard (1.0×)</option>
                <option value="family_luggage">Family / Heavy Luggage (1.35×)</option>
                <option value="elderly">Elderly Parent (1.5×)</option>
                <option value="wheelchair">Wheelchair / Assisted (1.65×)</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <label htmlFor="custom-email" className="flex-1 min-w-[240px] space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Optional Family Relay Email (demo SNS email alerts use the stack-configured{' '}
                <code className="font-mono">-c alertEmail</code> subscription)
              </span>
              <input
                id="custom-email"
                name="family_email"
                type="email"
                placeholder="family@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Launch Monitor
            </button>
          </div>
        </form>
      )}

      {/* 3 Engineering Pillars (compact so everything fits cleanly above fold at 1280x720) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Freshness-Lock Math</h3>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            Pure-Python IMD fog CDF risk. At Palwal (BPL→NDLS→DDN), a 38m stale optimistic ping
            refuses to clear RED while p10 downside stays at −10.4m (CNB→NDLS→UMB: −7.4m).
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-red-100 text-red-800 flex items-center justify-center shrink-0">
              <Volume2 className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Cedar + Fact-Checked AI</h3>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            Compiled Rust Cedar forbids ticket cancellation &amp; prompt overrides. Fact-verification
            guards Bedrock Nova output + Polly Kajal voice briefs.
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Durable Family Relay</h3>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            Step Functions <code className="font-mono">waitForTaskToken</code> catches timeouts and
            pushes bilingual <code className="font-mono">?role=family</code> acks over AppSync WS.
          </p>
        </div>
      </div>
    </div>
  );
};
