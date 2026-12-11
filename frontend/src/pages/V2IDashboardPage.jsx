import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { RadioTower, AlertTriangle, CheckCircle2, AlertCircle, Navigation, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import { useEmergency } from '../context/EmergencyContext';
import socketService from '../services/socketService';
import { getApiBaseUrl } from '../utils/apiBase';

const API_BASE = getApiBaseUrl();

const V2IDashboardPage = () => {
  const { deviceId: routeDeviceId } = useParams();
  const { authToken, authActor } = useEmergency();
  const deviceId = routeDeviceId || authActor?.deviceId || 'V2I-DEV-01';

  const [intersection, setIntersection] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [fetchError, setFetchError] = useState('');
  const [loading, setLoading] = useState(true);
  const [connState, setConnState] = useState(() => socketService.getConnectionState());

  useEffect(() => {
    const unsub = socketService.subscribeConnectionState((next) => setConnState(next));
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    const loadAlerts = async () => {
      if (!authToken) return;
      setLoading(true);
      setFetchError('');
      try {
        const res = await fetch(`${API_BASE}/api/devices/v2i/${encodeURIComponent(deviceId)}/alerts`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || `Access denied or failed to load V2I feed (${res.status}).`);
        }
        if (active) {
          setIntersection(data.intersection);
          setAlerts(data.alerts || []);
        }
      } catch (err) {
        if (active) setFetchError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAlerts();
    return () => {
      active = false;
    };
  }, [authToken, deviceId]);

  const activeAlerts = alerts.filter((a) => a.state === 'ACTIVE');
  const recentAlerts = alerts.filter((a) => a.state !== 'ACTIVE');
  const hasActiveAlert = activeAlerts.length > 0;
  const intersectionName =
    intersection?.name || authActor?.intersectionName || `Intersection ${deviceId}`;

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-950 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-8">
      <div className="w-full max-w-5xl space-y-5">
        {fetchError && (
          <div className="p-4 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-200 text-sm flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 text-red-400" />
            <span>{fetchError}</span>
          </div>
        )}

        {/* Dedicated Roadside Alert Display Screen */}
        <div
          data-testid="v2i-alert-screen"
          className={`rounded-3xl border-2 p-6 sm:p-10 shadow-2xl transition-colors ${
            hasActiveAlert
              ? 'bg-amber-950/40 border-amber-400 shadow-amber-500/20'
              : 'bg-slate-900 border-slate-700 shadow-black/60'
          }`}
        >
          {/* Screen Top Bar: Junction Name + Device ID + Link State */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-6 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div
                className={`p-3 rounded-2xl border ${
                  hasActiveAlert
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-amber-400'
                }`}
              >
                <RadioTower className="w-6 h-6" />
              </div>
              <div>
                <div className="text-[11px] font-mono uppercase tracking-widest text-slate-400">
                  V2I Advisory Alert Display • {deviceId}
                </div>
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  {intersectionName}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  connState === 'CONNECTED'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : connState === 'RECONNECTING'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-red-500/15 text-red-300 border-red-500/30'
                }`}
              >
                {connState === 'CONNECTED' ? (
                  <Wifi className="w-3.5 h-3.5" />
                ) : connState === 'RECONNECTING' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5" />
                )}
                <span>{connState}</span>
              </span>
            </div>
          </div>

          {/* Primary Alert Area */}
          <div className="py-10 sm:py-14 flex flex-col items-center justify-center text-center">
            {loading ? (
              <div className="space-y-3">
                <RefreshCw className="w-10 h-10 text-amber-400 animate-spin mx-auto" />
                <p className="text-lg font-bold text-slate-300">Loading Intersection Alerts...</p>
              </div>
            ) : hasActiveAlert ? (
              <div className="w-full space-y-6">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500 text-slate-950 font-black text-xs sm:text-sm tracking-widest uppercase">
                  <AlertTriangle className="w-4 h-4" />
                  <span>AMBULANCE APPROACHING</span>
                </div>

                <div className="space-y-4">
                  {activeAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="max-w-2xl mx-auto p-6 rounded-2xl bg-slate-950/90 border border-amber-400/50 space-y-3"
                    >
                      <div className="text-2xl sm:text-4xl font-black tracking-tight text-amber-300">
                        AMBULANCE {alert.ambulance_id}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-3 text-sm sm:text-base font-bold text-white">
                        {alert.approach_direction && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200">
                            <Navigation className="w-4 h-4" />
                            <span>{alert.approach_direction}</span>
                          </span>
                        )}
                        {typeof alert.distance_m === 'number' && (
                          <span className="px-3 py-1 rounded-xl bg-slate-800 border border-slate-700 font-mono text-white">
                            {Math.round(alert.distance_m)} m away
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-300">
                        Advisory Alert Only — Emergency vehicle approaching within 200m corridor.
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4 max-w-xl">
                <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                </div>
                <div className="text-2xl sm:text-4xl font-black tracking-tight text-white">
                  NO ACTIVE ALERTS
                </div>
                <p className="text-sm sm:text-base text-slate-300">
                  All clear at <strong className="text-white">{intersectionName}</strong>.
                  Automatic alerts appear here when an ambulance approaches on an aligned route.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                  Advisory Alert Display Only • No Signal Control
                </div>
              </div>
            )}
          </div>

          {/* Recent Cleared / Passed Alert Log (Only when historical alert events exist) */}
          {recentAlerts.length > 0 && (
            <div className="pt-5 border-t border-slate-800">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-3">
                Recent Cleared / Passed Alerts
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recentAlerts.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-200">{a.ambulance_id}</div>
                      <div className="text-slate-400">{a.approach_direction || 'Approach cleared'}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-slate-300 border border-slate-700">
                      {a.state}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default V2IDashboardPage;
