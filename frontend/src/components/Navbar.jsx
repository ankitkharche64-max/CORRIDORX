import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useEmergency } from '../context/EmergencyContext';
import ConnectionFreshnessBadge from './ConnectionFreshnessBadge';
import {
  ShieldAlert,
  Activity,
  Truck,
  User,
  LogOut,
  Car,
  RadioTower
} from 'lucide-react';

export const Navbar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    currentUserRole,
    authActor,
    logout,
    userName,
    activeDriver,
    driverDutyStatus,
    toggleDriverDuty,
    isSimulating,
    etaMinutes,
    liveLocation,
    isAuthenticated
  } = useEmergency();

  if (!isAuthenticated || location.pathname === '/login') {
    return null;
  }

  const isDriver = currentUserRole === 'DRIVER' || currentUserRole === 'AMBULANCE';
  const isV2V = currentUserRole === 'V2V_DEVICE';
  const isV2I = currentUserRole === 'V2I_DEVICE';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const roleHome = isDriver
    ? '/driver'
    : isV2V
      ? '/v2v'
      : isV2I
        ? `/v2i/${authActor?.deviceId || 'V2I-DEV-01'}`
        : '/requester';

  const badgeConfig = isDriver
    ? { label: 'DRIVER COCKPIT', cls: 'bg-blue-500/20 text-blue-400 border-blue-500/30', accent: 'bg-blue-600' }
    : isV2V
      ? { label: 'NAVIGATION', cls: 'bg-sky-500/20 text-sky-400 border-sky-500/30', accent: 'bg-sky-600' }
      : isV2I
        ? { label: 'V2I INTERSECTION', cls: 'bg-amber-500/20 text-amber-400 border-amber-500/30', accent: 'bg-amber-600' }
        : { label: 'REQUESTER APP', cls: 'bg-red-500/20 text-red-400 border-red-500/30', accent: 'bg-red-600' };

  const renderRoleIcon = () => {
    if (isDriver) return <Truck className="w-3.5 h-3.5" />;
    if (isV2V) return <Car className="w-3.5 h-3.5" />;
    if (isV2I) return <RadioTower className="w-3.5 h-3.5" />;
    return <User className="w-3.5 h-3.5" />;
  };

  const displayName = isDriver
    ? activeDriver.name
    : isV2V
      ? 'Connected Navigation'
      : isV2I
        ? (authActor?.intersectionName || authActor?.deviceId || 'V2I Node')
        : userName;

  const displaySub = isDriver
    ? `${activeDriver.id} • Driver`
    : isV2V
      ? 'Pune Route Guidance'
      : isV2I
        ? `${authActor?.deviceId || 'V2I-DEV-01'} • Advisory`
        : 'Verified Guest';

  return (
    <header className="sticky top-0 z-50 border-b backdrop-blur-md bg-slate-950/95 border-slate-800 text-white">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Logo & Role Identity */}
          <Link to={roleHome} className="flex items-center gap-2.5 group shrink-0">
            <div className="w-10 h-10 rounded-xl bg-white p-0.5 flex items-center justify-center shadow-lg transition-transform group-hover:scale-105 overflow-hidden">
              <img
                src="/corridorx-logo.png"
                alt="CorridorX Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm sm:text-base tracking-tight text-white">
                  CORRIDOR<span className="text-red-500">X</span>
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider border ${badgeConfig.cls}`}>
                  {badgeConfig.label}
                </span>
              </div>
              <p className="hidden sm:block text-[10px] text-slate-400 -mt-0.5">
                Pune Emergency Mobility • Prototype 1
              </p>
            </div>
          </Link>

          {/* Role-Specific Navigation */}
          <nav className="hidden md:flex items-center gap-1.5">
            {!isDriver && !isV2V && !isV2I && (
              <>
                <Link
                  to="/requester"
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    location.pathname === '/requester' || location.pathname === '/customer' || location.pathname === '/customer/request'
                      ? 'bg-red-600/20 text-red-400 border border-red-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Emergency Request</span>
                </Link>
                <Link
                  to="/customer/emergency"
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    location.pathname === '/customer/emergency'
                      ? 'bg-slate-800 text-white border border-slate-700'
                      : 'text-slate-400 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5 text-red-400" />
                  <span>Live Track</span>
                </Link>
              </>
            )}

            {isDriver && (
              <>
                <Link
                  to="/driver"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/20 text-blue-400 border border-blue-500/30"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Dispatch Cockpit</span>
                </Link>
                <button
                  onClick={toggleDriverDuty}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold transition-all ${
                    driverDutyStatus === 'ONLINE'
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${driverDutyStatus === 'ONLINE' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
                  <span>DUTY: {driverDutyStatus}</span>
                </button>
              </>
            )}
          </nav>

          {/* Right Side: Freshness Badge, Identity Pill & Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden lg:block">
              <ConnectionFreshnessBadge
                compact={true}
                isSimulatedGps={isV2V || isV2I}
                gpsTimestamp={isV2V || isV2I ? Date.now() : liveLocation?.timestamp}
                isGpsStale={liveLocation?.isStale}
                accuracyMeters={liveLocation?.accuracy}
                permissionStatus={liveLocation?.permissionStatus}
              />
            </div>

            {isSimulating && (
              <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/80 border border-emerald-500/40 text-emerald-400 text-xs font-mono">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                <span>ETA {etaMinutes}m</span>
              </div>
            )}

            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-xl bg-slate-900 border border-slate-800 text-xs">
              <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-white ${badgeConfig.accent}`}>
                {renderRoleIcon()}
              </div>
              <div className="text-left">
                <div className="font-bold text-white leading-tight max-w-[140px] truncate">{displayName}</div>
                <div className="text-[10px] text-slate-400 font-mono">{displaySub}</div>
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-red-950/50 text-slate-300 hover:text-red-400 border border-slate-800 hover:border-red-500/40 text-xs font-bold transition-all"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Connection & GPS Freshness Strip */}
        <div className="lg:hidden pb-2 pt-0.5 flex items-center justify-between gap-2 border-t border-slate-900">
          <ConnectionFreshnessBadge
            compact={true}
            isSimulatedGps={isV2V || isV2I}
            gpsTimestamp={isV2V || isV2I ? Date.now() : liveLocation?.timestamp}
            isGpsStale={liveLocation?.isStale}
            accuracyMeters={liveLocation?.accuracy}
            permissionStatus={liveLocation?.permissionStatus}
          />
          {isDriver && (
            <button
              onClick={toggleDriverDuty}
              className={`md:hidden flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                driverDutyStatus === 'ONLINE'
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              <span>{driverDutyStatus}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
