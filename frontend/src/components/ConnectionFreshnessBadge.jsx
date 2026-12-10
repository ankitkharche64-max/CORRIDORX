import React, { useEffect, useState } from 'react';
import { Wifi, WifiOff, RefreshCw, Satellite, AlertTriangle } from 'lucide-react';
import socketService from '../services/socketService';

/**
 * Displays live Socket.IO/API connectivity status and GPS freshness indicator
 * (NET-01, NET-03, NET-05, DRV-07, REQ-02).
 */
const ConnectionFreshnessBadge = ({
  gpsTimestamp = null,
  isGpsStale = false,
  isSimulatedGps = false,
  accuracyMeters = null,
  permissionStatus = null,
  compact = false
}) => {
  const [connState, setConnState] = useState(() => socketService.getConnectionState());
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const unsubscribe = socketService.subscribeConnectionState((nextState) => {
      setConnState(nextState);
    });
    const timer = setInterval(() => setNowMs(Date.now()), 2000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  const ageSeconds = gpsTimestamp ? Math.max(0, Math.floor((nowMs - Number(gpsTimestamp)) / 1000)) : null;
  const computedStale = isGpsStale || (ageSeconds !== null && ageSeconds > 15);

  const connStyles = {
    CONNECTED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    RECONNECTING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    DISCONNECTED: 'bg-red-500/15 text-red-300 border-red-500/30'
  };

  const renderConnIcon = () => {
    if (connState === 'CONNECTED') return <Wifi className="w-3.5 h-3.5" />;
    if (connState === 'RECONNECTING') return <RefreshCw className="w-3.5 h-3.5 animate-spin" />;
    return <WifiOff className="w-3.5 h-3.5" />;
  };

  const renderGpsLabel = () => {
    if (isSimulatedGps) {
      return compact ? 'Sim GPS' : 'GPS: Simulated Feed';
    }
    if (permissionStatus === 'denied') {
      return compact ? 'GPS Denied' : 'GPS: Permission Denied';
    }
    if (!gpsTimestamp) {
      return compact ? 'GPS Wait' : 'GPS: Acquiring...';
    }
    if (computedStale) {
      return compact ? `Stale (${ageSeconds}s)` : `GPS Stale (${ageSeconds}s ago)`;
    }
    const accLabel = accuracyMeters ? ` · ±${Math.round(accuracyMeters)}m` : '';
    return compact ? `GPS ${ageSeconds}s` : `GPS Live (${ageSeconds}s${accLabel})`;
  };

  const gpsStyle = isSimulatedGps
    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
    : permissionStatus === 'denied' || computedStale
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : gpsTimestamp
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : 'bg-slate-800 text-slate-300 border-slate-700';

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="connection-freshness-badge">
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${connStyles[connState] || connStyles.DISCONNECTED}`}
        title={`Backend realtime socket state: ${connState}`}
      >
        {renderConnIcon()}
        <span>{compact ? connState : `Link: ${connState}`}</span>
      </span>

      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${gpsStyle}`}
        title="GPS telemetry freshness status"
      >
        {computedStale || permissionStatus === 'denied' ? (
          <AlertTriangle className="w-3.5 h-3.5" />
        ) : (
          <Satellite className="w-3.5 h-3.5" />
        )}
        <span>{renderGpsLabel()}</span>
      </span>
    </div>
  );
};

export default ConnectionFreshnessBadge;
