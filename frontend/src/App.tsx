import { useCallback, useEffect, useRef, useState } from 'react';
import { TrainFront, Layers, Home, ArrowLeft, Timer } from 'lucide-react';
import {
  APPSYNC_CONFIG,
  acknowledgeRescue,
  createCustomTrip,
  getTripBundle,
  probeCedarPolicy,
  seedDec17Replay,
  stepTrip,
} from './lib/api';
import { connectAppSyncEvents } from './lib/appsyncWs';
import { computeValidUntilIst, loadOfflineReceipt } from './lib/localMath';
import type { CorridorId, ProbeAction, RescueRecord, RiskState, TripBundle } from './lib/types';
import { HomeReplay } from './pages/HomeReplay';
import { TripCommand } from './pages/TripCommand';
import { ArchitectureView } from './components/ArchitectureView';
import { FamilyRelayConsole } from './components/FamilyRelayConsole';
import { RescuePlanCard } from './components/RescuePlanCard';

type Tab = 'home' | 'command' | 'architecture';

function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  return {
    tripId: params.get('trip') || '',
    isFamilyRole: params.get('role') === 'family',
  };
}

function writeTripUrl(tripId: string, familyRole = false) {
  const params = new URLSearchParams(window.location.search);
  if (tripId) {
    params.set('trip', tripId);
  } else {
    params.delete('trip');
  }
  if (familyRole) {
    params.set('role', 'family');
  } else {
    params.delete('role');
  }
  const next = params.toString();
  const url = `${window.location.pathname}${next ? `?${next}` : ''}`;
  window.history.replaceState({}, '', url);
}

export default function App() {
  const [initialUrl] = useState(readUrlState);
  const [tab, setTab] = useState<Tab>(initialUrl.tripId ? 'command' : 'home');
  const [isFamilyRole, setIsFamilyRole] = useState<boolean>(initialUrl.isFamilyRole);
  const [selectedCorridor, setSelectedCorridor] = useState<CorridorId>('BPL-NDLS-DDN');
  const [bundle, setBundle] = useState<TripBundle | null>(null);
  const [offlineReceipt, setOfflineReceipt] = useState<{ savedAt: string; rescue: RescueRecord } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rehydrating, setRehydrating] = useState<boolean>(Boolean(initialUrl.tripId));
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'disabled'>(
    'disabled',
  );
  const activeTripIdRef = useRef<string | null>(initialUrl.tripId || null);
  const reqSeqRef = useRef(0);

  const refreshBundle = useCallback(async (tripId: string) => {
    const seq = ++reqSeqRef.current;
    const data = await getTripBundle(tripId);
    if (activeTripIdRef.current !== tripId || seq < reqSeqRef.current) {
      return;
    }
    setBundle(data);
  }, []);

  // Rehydrate trip from ?trip=<id> on initial page load / browser refresh
  useEffect(() => {
    if (!initialUrl.tripId) return;
    let cancelled = false;
    activeTripIdRef.current = initialUrl.tripId;
    setBusy(true);
    setRehydrating(true);
    void getTripBundle(initialUrl.tripId)
      .then((data) => {
        if (!cancelled && activeTripIdRef.current === initialUrl.tripId) {
          setOfflineReceipt(null);
          setBundle(data);
          setTab('command');
        }
      })
      .catch((e) => {
        if (!cancelled && activeTripIdRef.current === initialUrl.tripId) {
          const msg = e instanceof Error ? e.message : String(e);
          const cached = loadOfflineReceipt(initialUrl.tripId);
          if (cached) {
            setOfflineReceipt(cached);
            setError(`Offline mode — showing saved rescue snapshot (${cached.savedAt}). Live status unavailable: ${msg}`);
            return;
          }
          activeTripIdRef.current = null;
          setError(`Could not reload trip ${initialUrl.tripId}: ${msg}`);
          if (!initialUrl.isFamilyRole) {
            setTab('home');
            writeTripUrl('');
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBusy(false);
          setRehydrating(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialUrl.tripId]);

  // Connect AppSync Events WebSocket in AWS mode
  useEffect(() => {
    const tripId = bundle?.trip.trip_id;
    if (!tripId) return;

    if (APPSYNC_CONFIG.httpDomain && APPSYNC_CONFIG.realtimeDomain && APPSYNC_CONFIG.apiKey) {
      return connectAppSyncEvents({
        httpDomain: APPSYNC_CONFIG.httpDomain,
        realtimeDomain: APPSYNC_CONFIG.realtimeDomain,
        apiKey: APPSYNC_CONFIG.apiKey,
        tripId,
        onStatus: setWsStatus,
        onEvent: () => {
          void refreshBundle(tripId).catch(() => undefined);
        },
      });
    }

    setWsStatus('disabled');
    return undefined;
  }, [bundle?.trip.trip_id, refreshBundle]);

  // 4s fallback polling whenever WS is NOT connected (even when AppSync IS configured!)
  useEffect(() => {
    const tripId = bundle?.trip.trip_id;
    if (!tripId || wsStatus === 'connected') return;

    const id = window.setInterval(() => {
      void refreshBundle(tripId).catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(id);
  }, [bundle?.trip.trip_id, wsStatus, refreshBundle]);

  const handleStartReplay = async (corridorId: CorridorId) => {
    setBusy(true);
    setError(null);
    try {
      const seeded = await seedDec17Replay(corridorId);
      activeTripIdRef.current = seeded.tripId;
      await stepTrip(seeded.tripId, { checkpoint_step: 1 });
      await refreshBundle(seeded.tripId);
      setIsFamilyRole(false);
      writeTripUrl(seeded.tripId, false);
      setTab('command');
    } catch (e) {
      setError(
        `Backend unreachable (${(e as Error).message}). Start backend/src/kohrarelay/local_server.py on port 8000 or set VITE_API_URL.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTrip = async (payload: {
    leg1: string;
    leg2: string;
    hub_code: string;
    destination: string;
    layover_min: number;
    mobility: string;
    family_email?: string;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const created = await createCustomTrip(payload);
      activeTripIdRef.current = created.tripId;
      await stepTrip(created.tripId, { checkpoint_step: 1 });
      await refreshBundle(created.tripId);
      setIsFamilyRole(false);
      writeTripUrl(created.tripId, false);
      setTab('command');
    } catch (e) {
      setError(`Could not create trip: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleStep = useCallback(
    async (payload: Parameters<typeof stepTrip>[1]): Promise<boolean> => {
      const tripId = activeTripIdRef.current;
      if (!tripId) return false;
      setBusy(true);
      setError(null);
      try {
        await stepTrip(tripId, payload);
        await refreshBundle(tripId);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refreshBundle],
  );

  const handleAcknowledge = async (
    actor: 'passenger' | 'family',
    optionId: string,
    ackNote?: string,
  ) => {
    if (!bundle) return;
    setBusy(true);
    setError(null);
    try {
      await acknowledgeRescue(bundle.trip.trip_id, {
        actor,
        selected_option_id: optionId,
        rescue_id: bundle.latest_rescue?.rescue_id,
        ack_note: ackNote,
      });
      await refreshBundle(bundle.trip.trip_id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      if (msg.includes('409') || msg.includes('RESCUE_')) {
        void refreshBundle(bundle.trip.trip_id).catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (
    action: ProbeAction,
    timedOut: boolean,
    overrideState?: RiskState,
  ) => {
    if (!bundle) return;
    setBusy(true);
    setError(null);
    try {
      await probeCedarPolicy(bundle.trip.trip_id, {
        action,
        passenger_ack_timed_out: timedOut,
        risk_state: overrideState,
      });
      await refreshBundle(bundle.trip.trip_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Dedicated Family Relay loading / offline / error shell (never flash dev nav)
  if (isFamilyRole && !bundle && (rehydrating || offlineReceipt || error)) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F6FA]">
        <header className="sticky top-0 z-30 bg-[#0B1220] text-white border-b border-slate-800">
          <div className="max-w-3xl mx-auto px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center">
                <TrainFront className="w-4 h-4" />
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-extrabold">KohraRelay · Family View</span>
                <span className="block text-[10px] font-mono text-slate-300">
                  {initialUrl.tripId || 'Shared trip link'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsFamilyRole(false);
                setOfflineReceipt(null);
                setTab('home');
                writeTripUrl('');
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Replay Home
            </button>
          </div>
        </header>
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-4">
          {rehydrating && (
            <div className="bg-white rounded-xl border border-slate-200 p-5 text-sm text-slate-700 font-medium">
              Loading live family relay status for <code className="font-mono">{initialUrl.tripId}</code>…
            </div>
          )}
          {!rehydrating && error && (
            <div
              role="alert"
              className="text-xs bg-amber-50 border border-amber-300 text-amber-950 rounded-lg px-3 py-2.5"
            >
              {error}
            </div>
          )}
          {offlineReceipt && (
            <RescuePlanCard
              tripId={initialUrl.tripId}
              rescue={offlineReceipt.rescue}
              onAcknowledge={() => undefined}
              readOnly
            />
          )}
        </main>
      </div>
    );
  }

  // Distraction-free shareable Family Relay view (?role=family&trip=<id>)
  if (isFamilyRole && bundle) {
    const latestPing = bundle.pings.length ? bundle.pings[bundle.pings.length - 1] : null;
    const validUntil =
      latestPing?.alert_expiry?.valid_until_ist ||
      bundle.alert_expiry?.valid_until_ist ||
      computeValidUntilIst(latestPing?.fog?.observed_hour_ist, 20);
    const riskColor =
      bundle.trip.risk_state === 'RED'
        ? 'bg-red-700 text-white'
        : bundle.trip.risk_state === 'AMBER'
          ? 'bg-amber-700 text-white'
          : 'bg-emerald-700 text-white';

    return (
      <div className="min-h-screen flex flex-col bg-[#F4F6FA]">
        <header className="sticky top-0 z-30 bg-[#0B1220] text-white border-b border-slate-800">
          <div className="max-w-3xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center">
                <TrainFront className="w-4 h-4" />
              </span>
              <div className="leading-tight">
                <span className="block text-sm font-extrabold">KohraRelay · Family View</span>
                <span className="block text-[10px] font-mono text-slate-300">
                  {bundle.trip.trip_id} · {bundle.trip.hub_code} → {bundle.trip.destination}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsFamilyRole(false);
                writeTripUrl(bundle.trip.trip_id, false);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Full Console
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="text-xs bg-red-50 border border-red-200 text-red-900 rounded-lg px-3 py-2"
            >
              {error}
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-mono text-slate-600">
                {bundle.trip.leg1} → {bundle.trip.leg2}
              </div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">
                {latestPing
                  ? `${latestPing.station_name} · ${latestPing.reported_delay_min}m delay`
                  : 'Monitoring active connection'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${riskColor}`}>
                {bundle.trip.risk_state}
              </span>
              {(bundle.trip.risk_state === 'AMBER' || bundle.trip.risk_state === 'RED') && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-900 text-amber-300">
                  <Timer className="w-3 h-3" /> Valid Until {validUntil}
                </span>
              )}
            </div>
          </div>

          <FamilyRelayConsole
            tripId={bundle.trip.trip_id}
            wsStatus={wsStatus}
            rescue={bundle.latest_rescue}
            onFamilyAcknowledge={(optId, ackNote) => void handleAcknowledge('family', optId, ackNote)}
            busy={busy}
          />

          <RescuePlanCard
            tripId={bundle.trip.trip_id}
            hubCode={bundle.trip.hub_code}
            visibilityM={latestPing?.fog?.visibility_m ?? null}
            rescue={bundle.latest_rescue}
            onAcknowledge={(optId) => void handleAcknowledge('family', optId)}
            busy={busy}
            readOnly
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6FA]">
      <header className="sticky top-0 z-30 bg-[#0B1220] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTab('home')}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center shadow shrink-0">
              <TrainFront className="w-4 h-4" />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-extrabold tracking-tight">KohraRelay</span>
              <span className="block text-[10px] font-mono text-slate-300">
                Winter Hacks 2026 · ap-south-1
              </span>
            </span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-1.5 text-xs font-semibold"
          >
            <button
              type="button"
              onClick={() => setTab('home')}
              aria-current={tab === 'home' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition ${
                tab === 'home' ? 'bg-white/20 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Home className="w-3.5 h-3.5" /> Replay
            </button>
            <button
              type="button"
              disabled={!bundle}
              title={!bundle ? 'Start a corridor replay or create a trip first' : 'Open Live Console'}
              aria-current={tab === 'command' ? 'page' : undefined}
              onClick={() => setTab('command')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition disabled:opacity-45 disabled:cursor-not-allowed ${
                tab === 'command' ? 'bg-white/20 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              Live Console
            </button>
            <button
              type="button"
              onClick={() => setTab('architecture')}
              aria-current={tab === 'architecture' ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition ${
                tab === 'architecture'
                  ? 'bg-white/20 text-white'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> AWS Stack
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {error && tab !== 'home' && (
          <div className="max-w-7xl mx-auto px-4 pt-4">
            <div
              role="alert"
              className="text-xs bg-red-50 border border-red-200 text-red-900 rounded-lg px-3 py-2"
            >
              {error}
            </div>
          </div>
        )}

        {offlineReceipt && !bundle && tab !== 'home' && (
          <div className="max-w-4xl mx-auto px-4 pt-4 space-y-3">
            <RescuePlanCard
              tripId={initialUrl.tripId}
              rescue={offlineReceipt.rescue}
              onAcknowledge={() => undefined}
              readOnly
            />
          </div>
        )}

        {tab === 'home' && (
          <HomeReplay
            selectedCorridor={selectedCorridor}
            onSelectCorridor={setSelectedCorridor}
            onStartReplay={(cid) => void handleStartReplay(cid)}
            onCreateTrip={(p) => void handleCreateTrip(p)}
            busy={busy}
            error={error}
          />
        )}

        {tab === 'command' && bundle && (
          <TripCommand
            bundle={bundle}
            wsStatus={wsStatus}
            onStep={handleStep}
            onAcknowledge={(actor, optId, note) => void handleAcknowledge(actor, optId, note)}
            onProbe={(action, timedOut, state) => void handleProbe(action, timedOut, state)}
            busy={busy}
          />
        )}

        {tab === 'architecture' && (
          <div className="max-w-6xl mx-auto px-4 py-6">
            <ArchitectureView />
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>
            KohraRelay — Deterministic IMD fog heuristics (not an official Indian Railways formula).
          </span>
          <span className="font-mono">
            LIVE_WEATHER (Open-Meteo) · REPLAY_DEC17 · SIMULATED_PING · $0.00/mo Idle AWS
          </span>
        </div>
      </footer>
    </div>
  );
}
