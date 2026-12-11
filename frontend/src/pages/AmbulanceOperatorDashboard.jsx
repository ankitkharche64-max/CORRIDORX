import React, { useState } from 'react';
import { useEmergency } from '../context/EmergencyContext';
import { MapContainer } from '../components/MapContainer';
import { CorridorTimeline } from '../components/CorridorTimeline';
import { 
  Truck, 
  MapPin, 
  Hospital, 
  Radio, 
  CheckCircle2, 
  Phone, 
  Play, 
  Pause,
  RefreshCw,
  UserCheck,
  ArrowRight
} from 'lucide-react';

export const AmbulanceOperatorDashboard = () => {
  const {
    activeDriver,
    driverDutyStatus,
    toggleDriverDuty,
    pendingOffer,
    offerCountdownSec,
    respondToDispatchOffer,
    serverTrip,
    selectedAmbulance,
    selectedHospital,
    nearbyHospitals,
    selectBackendHospital,
    emergencyRequest,
    tripStage,
    tripStatus,
    corridorStatus,
    handleArrival,
    handlePatientPickedUp,
    startHospitalJourney,
    startPickupJourney,
    isSimulating,
    startSimulation,
    pauseSimulation,
    stepForwardSimulation,
    gpsStreamingEnabled,
    setGpsStreamingEnabled,
    currentSpeedKmh,
    currentHeading,
    routeDeviation,
    isRouteDeviated,
    nodes = [],
    distanceToPickup,
    etaToPickup,
    distanceToHospital,
    etaToHospital,
    distanceRemainingKm,
    etaMinutes,
    pickupLocation,
    resetDemo
  } = useEmergency();

  const [isRespondingOffer, setIsRespondingOffer] = useState(false);
  const [offerError, setOfferError] = useState(null);
  const isPickupPhase = tripStage === 'PICKUP_STAGE';
  const isArrivedPickup = tripStatus === 'ARRIVED_AT_PICKUP';
  const isPatientOnboard = tripStatus === 'PATIENT_ONBOARD' || tripStatus === 'PICKUP_CONFIRMED' || tripStatus === 'HOSPITAL_SELECTION';
  const isHospitalPhase = tripStage === 'HOSPITAL_STAGE' && !isPatientOnboard;
  const isArrivedHospital = tripStatus === 'ARRIVED_AT_HOSPITAL' || tripStatus === 'COMPLETED';
  const driverUnit = selectedAmbulance || activeDriver;

  const offerTripId = pendingOffer?.tripId || pendingOffer?.trip_id;

  const handleOfferDecision = async (decision) => {
    if (!offerTripId) return;
    setIsRespondingOffer(true);
    setOfferError(null);
    try {
      await respondToDispatchOffer(offerTripId, decision);
    } catch (err) {
      setOfferError(err.message);
    } finally {
      setIsRespondingOffer(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-5">

        {/* Incoming Dispatch Offer Banner (20-second driver response window) */}
        {pendingOffer && (
          <div className="bg-gradient-to-r from-red-950/90 via-slate-900 to-slate-900 border-2 border-red-500 rounded-3xl p-5 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase tracking-wider animate-pulse">
                  INCOMING PICKUP OFFER • {offerCountdownSec}s
                </span>
                <span className="text-xs font-mono text-amber-300">Trip {offerTripId}</span>
              </div>
              <h2 className="text-lg font-black text-white">
                {pendingOffer.emergencyType || pendingOffer.emergency_type || 'Emergency Pickup Request'} ({pendingOffer.victimCount || pendingOffer.victim_count || 1} victim)
              </h2>
              <p className="text-xs text-slate-300">
                Pickup: <strong className="text-white">{pendingOffer.pickupAddress || pendingOffer.pickup_address || 'Karvenagar, Pune'}</strong>
                {pendingOffer.distanceKm ? ` • ~${pendingOffer.distanceKm} km away` : ''}
              </p>
              {offerError && <p className="text-xs text-red-400 font-semibold">{offerError}</p>}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isRespondingOffer}
                onClick={() => handleOfferDecision('ACCEPT')}
                className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs shadow-lg shadow-emerald-600/30 transition-all"
              >
                OK — ACCEPT PICKUP
              </button>
              <button
                type="button"
                disabled={isRespondingOffer}
                onClick={() => handleOfferDecision('REJECT')}
                className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-red-950/80 text-slate-200 hover:text-red-300 font-bold text-xs border border-slate-700 transition-all"
              >
                REJECT
              </button>
            </div>
          </div>
        )}

        {/* Driver Standby Status Banner when idle */}
        {!pendingOffer && !serverTrip && (
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className={`w-2.5 h-2.5 rounded-full ${driverDutyStatus === 'ONLINE' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
              <span className="font-semibold text-slate-200">
                {driverDutyStatus === 'ONLINE'
                  ? 'Unit Ready & Online — Waiting for patient pickup request...'
                  : 'Unit Currently Offline — Go Online to receive emergency offers.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => toggleDriverDuty()}
              className={`px-3.5 py-1.5 rounded-xl font-bold text-xs border transition-all ${
                driverDutyStatus === 'ONLINE'
                  ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-600/30'
                  : 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500'
              }`}
            >
              {driverDutyStatus === 'ONLINE' ? 'ONLINE • CLICK TO PAUSE' : 'GO ONLINE'}
            </button>
          </div>
        )}
        
        {/* Driver Cockpit Header */}
        <div className="bg-slate-900 rounded-3xl p-5 border border-slate-800 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className={`w-13 h-13 rounded-2xl flex items-center justify-center shrink-0 border ${
              isPickupPhase 
                ? 'bg-blue-600/20 text-blue-400 border-blue-500/30' 
                : 'bg-red-600/20 text-red-400 border-red-500/30'
            }`}>
              <Truck className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                  isPickupPhase 
                    ? 'bg-blue-500/20 text-blue-400 border-blue-500/30' 
                    : 'bg-red-500/20 text-red-400 border-red-500/30'
                }`}>
                  {isPickupPhase ? 'STAGE 1: PILOT DISPATCH TO PICKUP' : 'STAGE 2: CORRIDORX EMERGENCY RUN'}
                </span>
                <span className="text-xs text-slate-400">UNIT: <strong className="text-white">{driverUnit?.id}</strong></span>
              </div>
              <h1 className="text-xl font-black text-white mt-0.5">
                {driverUnit?.name || `${driverUnit?.category || 'ALS'} Unit`}
              </h1>
              <p className="text-xs text-slate-400">
                Pilot: <strong className="text-slate-200">{driverUnit?.driverName || driverUnit?.name}</strong> • Vehicle: <strong className="text-slate-200">{driverUnit?.vehicleNumber || 'IND-EMS-102'}</strong>
              </p>
            </div>
          </div>

          {/* Cockpit Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {serverTrip && (
              <button
                type="button"
                onClick={() => setGpsStreamingEnabled((prev) => !prev)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                  gpsStreamingEnabled
                    ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                {gpsStreamingEnabled ? 'GPS Feed: LIVE' : 'Use Real GPS'}
              </button>
            )}
            {!serverTrip ? (
              <span className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-mono border border-slate-700">
                STANDBY • AWAITING PICKUP OFFER
              </span>
            ) : isArrivedHospital ? (
              <>
                <span className="px-4 py-2 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 font-bold text-xs flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>MISSION COMPLETED</span>
                </span>
                <button
                  onClick={resetDemo}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-blue-400" />
                  <span>RESET TRIP</span>
                </button>
              </>
            ) : isArrivedPickup ? (
              <button
                onClick={handlePatientPickedUp}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg transition-all"
              >
                <UserCheck className="w-4 h-4" />
                <span>PATIENT PICKED UP</span>
              </button>
            ) : isPatientOnboard ? (
              <button
                onClick={startHospitalJourney}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg transition-all"
              >
                <span>START HOSPITAL JOURNEY</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                {isSimulating ? (
                  <button
                    onClick={pauseSimulation}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-lg transition-all"
                  >
                    <Pause className="w-4 h-4" />
                    <span>PAUSE JOURNEY</span>
                  </button>
                ) : (
                  <button
                    onClick={startSimulation}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/30 transition-all"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{isPickupPhase ? 'DRIVE TO PICKUP' : 'RESUME CORRIDOR'}</span>
                  </button>
                )}

                <button
                  onClick={stepForwardSimulation}
                  className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700 transition-colors"
                  title="Step Forward Waypoint"
                >
                  <RefreshCw className="w-4 h-4 text-blue-400" />
                </button>

                <button
                  onClick={handleArrival}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs shadow-lg shadow-red-600/30 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isPickupPhase ? 'REACHED PICKUP' : 'ARRIVED AT HOSPITAL'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Dynamic Corridor Sequence Bar */}
        <CorridorTimeline />

        {/* Split Grid: Live Map + Assignment Manifest */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[500px]">
          
          {/* Map Column (8/12) */}
          <div className="lg:col-span-8 flex flex-col gap-3">
            <div className="flex-1 min-h-[460px]">
              <MapContainer height="100%" interactive={true} />
            </div>

            {/* In-cockpit Telemetry Status */}
            <div className="bg-slate-900 p-4 rounded-2xl border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                {isArrivedHospital ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <div>
                      <span className="text-[10px] font-mono text-emerald-400 font-bold uppercase">MISSION COMPLETED • CORRIDOR RELEASED</span>
                      <p className="text-slate-300 font-medium">All traffic signals restored to regular cycle</p>
                    </div>
                  </>
                ) : isHospitalPhase ? (
                  <>
                    <Radio className="w-5 h-5 text-red-500 animate-spin" />
                    <div>
                      <span className="text-[10px] font-mono text-red-400 font-bold uppercase">TRAFFIC LIGHT OVERRIDE ACTIVE</span>
                      <p className="text-slate-200 font-medium">
                        {nodes.find(n => n.status === 'ACTIVE')
                          ? `CURRENT: ${nodes.find(n => n.status === 'ACTIVE')?.id} (ACTIVE GREEN)`
                          : `APPROACHING: ${nodes.find(n => n.status === 'PREPARING')?.id || 'NEXT JUNCTION'} (PREPARING)`}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Radio className="w-5 h-5 text-blue-400 animate-spin" />
                    <div>
                      <span className="text-[10px] font-mono text-blue-400 font-bold uppercase">CORRIDOR ACTIVE • DISPATCH TO PATIENT</span>
                      <p className="text-slate-200 font-medium">
                        {nodes.find(n => n.status === 'ACTIVE')
                          ? `CURRENT: ${nodes.find(n => n.status === 'ACTIVE')?.id} (ACTIVE GREEN WAVE)`
                          : `APPROACHING: ${nodes.find(n => n.status === 'PREPARING')?.id || 'NEXT JUNCTION'} (PREPARING)`}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {/* Smart-EVP Telemetry Metrics */}
              <div className="flex items-center gap-3 font-mono text-xs">
                {/* Route Deviation Indicator */}
                <div className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] flex items-center gap-1.5 ${
                  isRouteDeviated 
                    ? 'bg-amber-950/40 text-amber-300 border-amber-500/50' 
                    : 'bg-slate-950 text-emerald-400 border-slate-800'
                }`}>
                  <span>{isRouteDeviated ? '⚠️ ROUTE DEVIATION' : '✓ ON ROUTE'}</span>
                </div>

                {/* Heading */}
                <div className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                  HDG: <strong className="text-white">{currentHeading}°</strong>
                </div>

                {/* Speed */}
                <div className="px-3 py-1 rounded-lg bg-slate-950 border border-slate-800">
                  <span className="text-sm font-black text-emerald-400">{currentSpeedKmh} KM/H</span>
                </div>
              </div>
            </div>
          </div>

          {/* Assignment Manifest Column (4/12) */}
          <div className="lg:col-span-4 bg-slate-900 rounded-3xl p-5 border border-slate-800 space-y-4">
            
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Emergency Manifest
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/30 font-bold">
                PRIORITY 1
              </span>
            </div>

            {/* Patient Info */}
            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Patient:</span>
                <strong className="text-white">{emergencyRequest.patientName}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Contact:</span>
                <span className="font-mono text-blue-400">{emergencyRequest.contactNumber}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Emergency:</span>
                <span className="text-red-400 font-bold">{emergencyRequest.emergencyType}</span>
              </div>
            </div>

            {/* Pickup & Pre-registered Destination */}
            <div className="space-y-2.5 text-xs">
              <div className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                isPickupPhase ? 'bg-slate-950 border-blue-500/50' : 'bg-slate-950/60 border-slate-800'
              }`}>
                <MapPin className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-[10px] font-mono text-slate-500 uppercase">
                    Pickup Location {isPickupPhase && '• CURRENT TARGET'}
                  </span>
                  <p className="text-slate-200 font-medium">{emergencyRequest.pickupLocation}</p>
                </div>
              </div>

              <div className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                isHospitalPhase ? 'bg-slate-950 border-emerald-500/50' : 'bg-slate-950/60 border-slate-800'
              }`}>
                <Hospital className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-[10px] font-mono text-slate-500 uppercase">
                    Receiving Hospital {isHospitalPhase && '• ACTIVE CORRIDOR DESTINATION'}
                  </span>
                  <p className="text-white font-bold">{selectedHospital?.name}</p>
                  <p className="text-[11px] text-emerald-400 mt-0.5">
                    Helpline: {selectedHospital?.emergencyHelpline || '+91 112'}
                  </p>
                </div>
              </div>
              {/* Ranked Hospital Picker when Patient is Onboard */}
              {isPatientOnboard && nearbyHospitals.length > 0 && (
                <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/20 space-y-1.5">
                  <span className="text-[10px] font-mono text-emerald-400 uppercase font-bold block">
                    Select Destination Hospital (OSRM Road Ranked)
                  </span>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {nearbyHospitals.slice(0, 5).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => selectBackendHospital(h.id)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between transition-colors ${
                          selectedHospital?.id === h.id
                            ? 'bg-emerald-600/30 border-emerald-500 text-white font-bold'
                            : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-emerald-500/40'
                        }`}
                      >
                        <span className="truncate pr-2">{h.name}</span>
                        <span className="font-mono text-emerald-400 shrink-0">{h.distanceKm ?? ''} km</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ETA Countdown Tile (Section 19: Clearly reflects pickup vs hospital) */}
            <div className={`rounded-2xl p-4 text-center border ${
              isArrivedHospital
                ? 'bg-emerald-950/40 border-emerald-500/50'
                : (isPickupPhase ? 'bg-blue-950/40 border-blue-500/50' : 'bg-red-950/40 border-red-500/50')
            }`}>
              <span className={`text-[10px] font-mono font-black uppercase tracking-widest block ${
                isArrivedHospital 
                  ? 'text-emerald-400' 
                  : (isPickupPhase ? 'text-blue-400' : 'text-red-400')
              }`}>
                {isArrivedHospital && 'MISSION COMPLETED'}
                {!isArrivedHospital && isPickupPhase && 'ETA TO PATIENT PICKUP'}
                {!isArrivedHospital && !isPickupPhase && 'CORRIDOR ETA TO HOSPITAL'}
              </span>
              <div className="text-3xl font-mono font-black text-white mt-1">
                {isArrivedHospital && '0 min (0 km)'}
                {!isArrivedHospital && isPickupPhase && `~${etaToPickup} min (${distanceToPickup} km)`}
                {!isArrivedHospital && !isPickupPhase && `~${etaToHospital} min (${distanceToHospital} km)`}
              </div>
              <p className="text-[11px] text-slate-300 mt-1">
                {isPickupPhase 
                  ? 'Ambulance driving to patient location. Corridor activates upon patient boarding.' 
                  : 'Priority green wave traffic pre-emption engaged on road network.'}
              </p>
            </div>

            {/* Pilot Cockpit Terminal Info */}
            <div className="pt-2 text-center text-xs text-slate-500 font-mono">
              CAD Tactical Terminal • Unit {driverUnit?.id || 'AMB-102'}
            </div>

          </div>

        </div>

      </div>
    </div>
  );
};

export default AmbulanceOperatorDashboard;
