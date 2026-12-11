import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { corridorService } from '../services/corridorService';
import socketService from '../services/socketService';
import { getApiBaseUrl } from '../utils/apiBase';

const EmergencyContext = createContext();

export const EmergencyProvider = ({ children }) => {
  const API_BASE = getApiBaseUrl();

  // ------------------------------------------------------------------
  // 1. Auth & Session Identity
  // ------------------------------------------------------------------
  const [authToken, setAuthToken] = useState(() => sessionStorage.getItem('corridorx_token') || null);
  const [authActor, setAuthActor] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('corridorx_actor') || 'null');
    } catch {
      return null;
    }
  });
  const [isAuthenticated, setIsAuthenticated] = useState(() =>
    Boolean(sessionStorage.getItem('corridorx_token') && sessionStorage.getItem('corridorx_auth'))
  );
  const [currentUserRole, setCurrentUserRole] = useState(() => {
    const raw = sessionStorage.getItem('corridorx_role') || 'REQUESTER';
    if (raw === 'CUSTOMER') return 'REQUESTER';
    if (raw === 'AMBULANCE') return 'DRIVER';
    return raw;
  });
  const [userName, setUserName] = useState(() => sessionStorage.getItem('corridorx_user_name') || '');
  const [userPhone, setUserPhone] = useState(() => sessionStorage.getItem('corridorx_user_phone') || '');

  // Driver Duty & Assigned Profile
  const [driverDutyStatus, setDriverDutyStatus] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('corridorx_actor') || 'null');
      const s = saved?.ambulance?.availability_state || saved?.ambulance?.status || 'OFFLINE';
      return s === 'AVAILABLE' || s === 'BUSY' ? 'ONLINE' : 'OFFLINE';
    } catch {
      return 'OFFLINE';
    }
  });

  const [activeDriver, setActiveDriver] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('corridorx_actor') || 'null');
      if (saved && saved.role === 'DRIVER') {
        return {
          id: saved.ambulanceId || 'AMB-102',
          name: saved.name || 'Driver',
          phone: saved.phone || '',
          vehicleNumber: saved.ambulance?.vehicle_number || '',
          category: saved.ambulance?.category || 'ALS',
          agency: saved.ambulance?.operator_agency || 'CorridorX EMS Fleet'
        };
      }
    } catch {}
    return {
      id: '',
      name: '',
      phone: '',
      vehicleNumber: '',
      category: '',
      agency: ''
    };
  });

  // Real Browser GPS Hook (active only for Requester & Driver)
  const shouldWatchGps = isAuthenticated && (currentUserRole === 'REQUESTER' || currentUserRole === 'DRIVER');
  const liveLocation = useLiveLocation({ enabled: shouldWatchGps, highAccuracy: true });

  // ------------------------------------------------------------------
  // 2. Authoritative Shared Backend Trip State (Single Source of Truth)
  // ------------------------------------------------------------------
  const [serverTrip, setServerTrip] = useState(null);
  const [pendingOffer, setPendingOffer] = useState(null);
  const [offerCountdownSec, setOfferCountdownSec] = useState(0);
  const [dispatchNotice, setDispatchNotice] = useState(null);
  const [tripSummary, setTripSummary] = useState(null);

  // Local draft state before dispatch submission (Patient preview & form)
  const [draftPickup, setDraftPickup] = useState({
    name: 'Karvenagar, Near Rajaram Bridge & DP Road, Pune 411052',
    address: 'Karvenagar, Near Rajaram Bridge & DP Road, Pune 411052',
    lat: 18.5074,
    lng: 73.8065,
    shortTitle: 'Karvenagar',
    source: 'DEFAULT_PUNE_CORRIDOR'
  });
  const [draftEmergencyType, setDraftEmergencyType] = useState('Chest Pain / Acute Cardiac Emergency');
  const [draftVictimCount, setDraftVictimCount] = useState(1);
  const [draftNotes, setDraftNotes] = useState('');
  const [availableAmbulances, setAvailableAmbulances] = useState([]);
  const [draftSelectedAmbulance, setDraftSelectedAmbulance] = useState(null);
  const [draftSelectedHospital, setDraftSelectedHospital] = useState(null);
  const [locationError, setLocationError] = useState(null);
  const [searchFeedback, setSearchFeedback] = useState(null);

  // Ranked Hospitals (Fetched via OSRM road-distance API)
  const [nearbyHospitals, setNearbyHospitals] = useState([]);
  const [isSearchingHospitals, setIsSearchingHospitals] = useState(false);
  const [hospitalError, setHospitalError] = useState(null);
  const [routeError, setRouteError] = useState(null);

  // Driver-Only Telemetry Streaming Controls (Live GPS vs Route Drive Assist)
  const [gpsStreamingEnabled, setGpsStreamingEnabled] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationIndex, setSimulationIndex] = useState(0);
  const [simulationSpeedMultiplier, setSimulationSpeedMultiplier] = useState(1);

  const simTimerRef = useRef(null);
  const lastLiveSentAtRef = useRef(0);
  const serverTripRef = useRef(null);

  useEffect(() => {
    serverTripRef.current = serverTrip;
  }, [serverTrip]);

  const hydrateTripState = useCallback((tripObj, extra = {}) => {
    if (!tripObj) {
      setServerTrip(null);
      return;
    }
    setServerTrip((prev) => {
      const sameTrip = prev && prev.id === tripObj.id;
      const merged = {
        ...tripObj,
        ambulance:
          extra.ambulance !== undefined
            ? extra.ambulance
            : (tripObj.ambulance !== undefined ? tripObj.ambulance : (sameTrip ? prev.ambulance : undefined)),
        hospital:
          extra.hospital !== undefined
            ? extra.hospital
            : (tripObj.hospital !== undefined ? tripObj.hospital : (sameTrip ? prev.hospital : undefined)),
        nodes:
          Array.isArray(extra.nodes)
            ? extra.nodes
            : (Array.isArray(tripObj.nodes) && tripObj.nodes.length > 0 ? tripObj.nodes : (sameTrip && Array.isArray(prev.nodes) ? prev.nodes : []))
      };
      if (merged.routeError) {
        setRouteError(merged.routeError);
      } else {
        setRouteError(null);
      }
      return merged;
    });
    if (tripObj.id) {
      socketService.joinTrip(tripObj.id);
    }
  }, []);

  // Reconcile active trip & pending offer from backend (runs on auth & Socket reconnect)
  const syncFromServer = useCallback(async () => {
    if (!authToken || !isAuthenticated || !['REQUESTER', 'DRIVER'].includes(currentUserRole)) {
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/trips/active`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.pendingOffer) {
        setPendingOffer(data.pendingOffer);
      } else {
        setPendingOffer(null);
      }
      if (Array.isArray(data.trips) && data.trips.length > 0) {
        hydrateTripState(data.trips[0]);
      } else {
        // Only clear serverTrip if no active trip (preserve completed summary if visible)
        setServerTrip((prev) => (prev && ['COMPLETED', 'CANCELLED'].includes(prev.status || prev.state) ? prev : null));
      }
    } catch (err) {
      console.warn('[Sync] Failed to reconcile active trips:', err.message);
    }
  }, [API_BASE, authToken, isAuthenticated, currentUserRole, hydrateTripState]);

  // ------------------------------------------------------------------
  // 3. Socket.IO Authenticated Connection & Shared Real-Time Listeners
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!authToken || !isAuthenticated || !authActor) {
      socketService.disconnect();
      return;
    }

    socketService.connect(authToken);
    if (authActor.role === 'DRIVER' && authActor.ambulanceId) {
      socketService.joinAmbulance(authActor.ambulanceId);
    } else if (authActor.role === 'V2I_DEVICE' && authActor.deviceId) {
      socketService.joinV2I(authActor.deviceId);
    } else if (authActor.role === 'V2V_DEVICE' && authActor.deviceId) {
      socketService.joinV2V(authActor.deviceId);
    }

    syncFromServer();

    const unsubConn = socketService.subscribeConnectionState((state) => {
      if (state === 'CONNECTED') {
        syncFromServer();
      }
    });

    const offOffer = socketService.onDispatchOffer((offer) => {
      setPendingOffer(offer);
      setDispatchNotice(null);
    });

    const offOfferExpired = socketService.onDispatchOfferExpired(() => {
      setPendingOffer(null);
    });

    const offSearching = socketService.onDispatchSearching((payload) => {
      setDispatchNotice({ type: 'SEARCHING', message: payload.message });
    });

    const offUnavailable = socketService.onDispatchUnavailable((payload) => {
      setDispatchNotice({ type: 'UNAVAILABLE', message: payload.message });
      setServerTrip((prev) => (prev ? { ...prev, status: 'NO_AMBULANCE_AVAILABLE' } : prev));
    });

    const offAssigned = socketService.onTripAssigned((payload) => {
      setPendingOffer(null);
      setDispatchNotice({ type: 'ASSIGNED', message: `Ambulance ${payload.ambulance?.id || ''} assigned.` });
      setSimulationIndex(0);
      setIsSimulating(false);
      hydrateTripState(payload.trip, {
        ambulance: payload.ambulance,
        hospital: payload.hospital,
        nodes: payload.nodes
      });
    });

    const offSynced = socketService.onTripSynced((payload) => {
      setSimulationIndex(0);
      hydrateTripState(payload.trip, {
        ambulance: payload.ambulance,
        hospital: payload.hospital,
        nodes: payload.nodes
      });
    });

    const offLoc = socketService.onTripLocation((payload) => {
      if (Number.isFinite(payload.waypointIndex)) {
        setSimulationIndex(payload.waypointIndex);
      }
      setServerTrip((prev) => {
        if (!prev || (payload.tripId && prev.id !== payload.tripId)) return prev;
        return {
          ...prev,
          ambulance_lat: payload.latitude,
          ambulance_lng: payload.longitude,
          ambulance_heading: payload.heading,
          ambulance_speed_kmh: payload.speed,
          gps_timestamp: payload.gpsTimestamp || payload.timestamp,
          gps_accuracy: payload.accuracy,
          gps_source: payload.source,
          routeDeviation: payload.routeDeviation,
          isRouteDeviated: payload.isRouteDeviated,
          ambulance: prev.ambulance
            ? {
                ...prev.ambulance,
                latitude: payload.latitude,
                longitude: payload.longitude,
                latest_lat: payload.latitude,
                latest_lng: payload.longitude
              }
            : prev.ambulance
        };
      });
    });

    const offEta = socketService.onTripEta((payload) => {
      setServerTrip((prev) => {
        if (!prev || (payload.tripId && prev.id !== payload.tripId)) return prev;
        return {
          ...prev,
          distanceMeters: payload.distanceMeters,
          etaSeconds: payload.etaSeconds
        };
      });
    });

    const offCorridor = socketService.onCorridorUpdate((payload) => {
      setServerTrip((prev) => {
        if (!prev || (payload.tripId && prev.id !== payload.tripId)) return prev;
        return {
          ...prev,
          nodes: Array.isArray(payload.nodes) ? payload.nodes : prev.nodes
        };
      });
    });

    const offStatus = socketService.onTripStatusChanged((payload) => {
      setServerTrip((prev) => {
        if (!prev || (payload.tripId && prev.id !== payload.tripId)) return prev;
        const nextStatus = payload.status;
        const nextStage = ['PATIENT_ONBOARD', 'PICKUP_CONFIRMED', 'HOSPITAL_SELECTION', 'EN_ROUTE_TO_HOSPITAL', 'EN_ROUTE_HOSPITAL'].includes(nextStatus)
          ? 'HOSPITAL_STAGE'
          : prev.tripStage;
        return {
          ...prev,
          status: nextStatus,
          state: nextStatus,
          tripStage: nextStage,
          ...(payload.trip || {})
        };
      });
    });

    const offCancelled = socketService.onTripCancelled((payload) => {
      setIsSimulating(false);
      setGpsStreamingEnabled(false);
      setPendingOffer(null);
      setDispatchNotice({ type: 'CANCELLED', message: payload.reason || 'Trip cancelled.' });
      setServerTrip((prev) =>
        prev ? { ...prev, status: 'CANCELLED', state: 'CANCELLED', cancellation_reason: payload.reason } : prev
      );
      if (authActor?.role === 'DRIVER') {
        setDriverDutyStatus('ONLINE');
      }
    });

    const offCompleted = socketService.onTripCompleted((payload) => {
      setIsSimulating(false);
      setGpsStreamingEnabled(false);
      if (payload.summary) {
        setTripSummary(payload.summary);
      }
      setServerTrip((prev) =>
        prev ? { ...prev, status: 'COMPLETED', state: 'COMPLETED', summary: payload.summary } : prev
      );
      if (authActor?.role === 'DRIVER') {
        setDriverDutyStatus('ONLINE');
      }
    });

    return () => {
      unsubConn();
      offOffer();
      offOfferExpired();
      offSearching();
      offUnavailable();
      offAssigned();
      offSynced();
      offLoc();
      offEta();
      offCorridor();
      offStatus();
      offCancelled();
      offCompleted();
    };
  }, [authToken, isAuthenticated, authActor, hydrateTripState, syncFromServer]);

  // 20-second dispatch offer live countdown ticker
  useEffect(() => {
    if (!pendingOffer?.expiresAt) {
      setOfferCountdownSec(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((Date.parse(pendingOffer.expiresAt) - Date.now()) / 1000));
      setOfferCountdownSec(left);
      if (left <= 0) {
        setPendingOffer(null);
      }
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [pendingOffer]);

  // ------------------------------------------------------------------
  // 4. Driver Live Smartphone GPS Telemetry Loop (~3s cadence)
  // ------------------------------------------------------------------
  useEffect(() => {
    if (
      currentUserRole !== 'DRIVER' ||
      !gpsStreamingEnabled ||
      !serverTrip?.id ||
      !authActor?.ambulanceId ||
      ['COMPLETED', 'CANCELLED', 'PATIENT_ONBOARD', 'PICKUP_CONFIRMED'].includes(serverTrip.status)
    ) {
      return;
    }

    if (!liveLocation.location || liveLocation.isStale || !liveLocation.isSecureContext) {
      return;
    }

    const now = Date.now();
    if (now - lastLiveSentAtRef.current < 2800) {
      return;
    }

    lastLiveSentAtRef.current = now;
    socketService.sendAmbulanceTelemetry({
      tripId: serverTrip.id,
      ambulanceId: authActor.ambulanceId,
      latitude: liveLocation.latitude,
      longitude: liveLocation.longitude,
      heading: liveLocation.heading ?? 0,
      speed: liveLocation.speed ?? 0,
      accuracy: liveLocation.accuracy ?? 15,
      source: 'DEVICE',
      timestamp: liveLocation.timestamp || now
    });
  }, [
    currentUserRole,
    gpsStreamingEnabled,
    serverTrip?.id,
    serverTrip?.status,
    authActor?.ambulanceId,
    liveLocation.latitude,
    liveLocation.longitude,
    liveLocation.heading,
    liveLocation.speed,
    liveLocation.accuracy,
    liveLocation.timestamp,
    liveLocation.isStale,
    liveLocation.isSecureContext
  ]);

  // ------------------------------------------------------------------
  // 5. Driver-Only Route Drive Simulator (Transmits through Real Socket Engine!)
  // ------------------------------------------------------------------
  const sendRouteWaypointTelemetry = useCallback((idx) => {
    const trip = serverTripRef.current;
    const wps = trip?.activeRouteWaypoints || [];
    if (!trip || !authActor?.ambulanceId || wps.length === 0) return;

    const clampedIdx = Math.min(idx, wps.length - 1);
    const pt = wps[clampedIdx];
    const nextPt = wps[Math.min(clampedIdx + 1, wps.length - 1)];
    const hdg = clampedIdx < wps.length - 1
      ? Math.round(corridorService.calculateBearing(pt.lat, pt.lng, nextPt.lat, nextPt.lng))
      : (trip.ambulance_heading || 0);

    socketService.sendAmbulanceTelemetry({
      tripId: trip.id,
      ambulanceId: authActor.ambulanceId,
      latitude: pt.lat,
      longitude: pt.lng,
      heading: hdg,
      speed: clampedIdx >= wps.length - 1 ? 0 : Math.round(44 * simulationSpeedMultiplier),
      accuracy: 8,
      source: 'SIMULATION',
      timestamp: Date.now()
    });
  }, [authActor?.ambulanceId, simulationSpeedMultiplier]);

  useEffect(() => {
    clearInterval(simTimerRef.current);
    if (currentUserRole !== 'DRIVER' || !isSimulating) return;

    const wps = serverTripRef.current?.activeRouteWaypoints || [];
    if (wps.length < 2) {
      setIsSimulating(false);
      return;
    }

    const tickMs = Math.max(450, Math.round(1200 / simulationSpeedMultiplier));
    simTimerRef.current = setInterval(() => {
      setSimulationIndex((prev) => {
        const currentWps = serverTripRef.current?.activeRouteWaypoints || [];
        const next = prev + 1;
        if (next >= currentWps.length) {
          setIsSimulating(false);
          clearInterval(simTimerRef.current);
          return prev;
        }
        sendRouteWaypointTelemetry(next);
        return next;
      });
    }, tickMs);

    return () => clearInterval(simTimerRef.current);
  }, [currentUserRole, isSimulating, simulationSpeedMultiplier, sendRouteWaypointTelemetry]);

  // ------------------------------------------------------------------
  // 6. Auth Handlers
  // ------------------------------------------------------------------
  const commitAuthSession = (token, actor, displayName = null) => {
    sessionStorage.setItem('corridorx_auth', 'true');
    sessionStorage.setItem('corridorx_token', token);
    sessionStorage.setItem('corridorx_role', actor.role);
    sessionStorage.setItem('corridorx_actor', JSON.stringify(actor));
    if (displayName || actor.name) {
      sessionStorage.setItem('corridorx_user_name', displayName || actor.name);
      setUserName(displayName || actor.name);
    }
    if (actor.contactNumber || actor.phone) {
      sessionStorage.setItem('corridorx_user_phone', actor.contactNumber || actor.phone);
      setUserPhone(actor.contactNumber || actor.phone);
    }
    setAuthToken(token);
    setAuthActor(actor);
    setCurrentUserRole(actor.role);
    setIsAuthenticated(true);
  };

  const loginWithGuestSession = ({ token, actor, name }) => {
    setServerTrip(null);
    setTripSummary(null);
    setDispatchNotice(null);
    commitAuthSession(token, actor, name || '');
  };

  const loginWithDriverCredentials = ({ token, actor }) => {
    setServerTrip(null);
    setPendingOffer(null);
    setTripSummary(null);
    commitAuthSession(token, actor, actor.name);
    setActiveDriver({
      id: actor.ambulanceId || 'AMB-102',
      name: actor.name,
      phone: actor.phone || '',
      vehicleNumber: actor.ambulance?.vehicle_number || '',
      category: actor.ambulance?.category || 'ALS',
      agency: actor.ambulance?.operator_agency || 'CorridorX EMS Fleet'
    });
    const availability = actor.ambulance?.availability_state || actor.ambulance?.status || 'OFFLINE';
    setDriverDutyStatus(availability === 'AVAILABLE' || availability === 'BUSY' ? 'ONLINE' : 'OFFLINE');
  };

  const loginWithDeviceCredentials = ({ token, actor }) => {
    commitAuthSession(token, actor, actor.intersectionName || actor.makeModel || actor.deviceId);
  };

  const logout = () => {
    clearInterval(simTimerRef.current);
    sessionStorage.removeItem('corridorx_auth');
    sessionStorage.removeItem('corridorx_token');
    sessionStorage.removeItem('corridorx_role');
    sessionStorage.removeItem('corridorx_actor');
    sessionStorage.removeItem('corridorx_user_name');
    sessionStorage.removeItem('corridorx_user_phone');
    socketService.disconnect();
    setIsSimulating(false);
    setGpsStreamingEnabled(false);
    setServerTrip(null);
    setPendingOffer(null);
    setTripSummary(null);
    setAuthToken(null);
    setAuthActor(null);
    setIsAuthenticated(false);
  };

  // ------------------------------------------------------------------
  // 7. Backend Operational Actions (Patient & Driver)
  // ------------------------------------------------------------------
  const setCustomLocation = async (locObj) => {
    const lat = Number(locObj.lat ?? locObj.latitude);
    const lng = Number(locObj.lng ?? locObj.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setLocationError('Please provide valid pickup latitude and longitude.');
      return;
    }
    setLocationError(null);
    const shortTitle = locObj.shortTitle || (locObj.name || 'Pickup').split(',')[0];
    setDraftPickup({
      name: locObj.name || locObj.formattedAddress || `Coordinates (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      address: locObj.formattedAddress || locObj.address || locObj.name || `Coordinates (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      lat,
      lng,
      shortTitle,
      source: locObj.source || 'MAP_CONFIRMED'
    });
    setSearchFeedback(`Pickup pinned: ${shortTitle}`);
  };

  const handleUseGps = async () => {
    setLocationError(null);
    const loc = await liveLocation.requestFreshFix().catch(() => null);
    if (loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
      await setCustomLocation({
        lat: loc.latitude,
        lng: loc.longitude,
        name: `Live GPS (${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)})`,
        shortTitle: 'Live GPS',
        source: 'GPS'
      });
      return true;
    }
    setLocationError(liveLocation.error || 'GPS unavailable. Ensure location permission is granted or search an address.');
    return false;
  };

  const toggleDriverDuty = async (forcedState = null) => {
    if (!authToken || !activeDriver?.id) return;
    const nextDuty = forcedState || (driverDutyStatus === 'ONLINE' ? 'OFFLINE' : 'ONLINE');
    const backendState = nextDuty === 'ONLINE' ? 'AVAILABLE' : 'OFFLINE';
    try {
      const payload = {
        status: backendState,
        availability_state: backendState
      };
      if (liveLocation.location && liveLocation.isSecureContext) {
        payload.latitude = liveLocation.latitude;
        payload.longitude = liveLocation.longitude;
      }
      const res = await fetch(`${API_BASE}/api/ambulances/${activeDriver.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setDriverDutyStatus(nextDuty);
        socketService.updateAmbulanceStatus(activeDriver.id, backendState);
      }
    } catch (err) {
      console.warn('[Duty Toggle] Backend sync error:', err.message);
    }
  };

  const createBackendEmergencyRequest = async ({
    patientName = '',
    contactNumber = '',
    emergencyType,
    victimCount = 1,
    pickupLat,
    pickupLng,
    pickupAddress,
    notes = ''
  }) => {
    const res = await fetch(`${API_BASE}/api/trips/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({
        patient_name: patientName,
        contact: contactNumber || userPhone,
        emergency_type: emergencyType,
        victim_count: victimCount,
        pickup_lat: pickupLat,
        pickup_lng: pickupLng,
        pickup_address: pickupAddress,
        notes
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Failed to submit emergency request.');
    }
    setTripSummary(null);
    setDispatchNotice({
      type: data.dispatched ? 'OFFER_SENT' : 'UNAVAILABLE',
      message: data.message
    });
    hydrateTripState(data.trip);
    return data;
  };

  const respondToDispatchOffer = async (targetTripId, decision, reason = '') => {
    const res = await fetch(`${API_BASE}/api/trips/${targetTripId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ decision, reason })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Failed to respond to offer.');
    }
    setPendingOffer(null);
    if (decision === 'ACCEPT') {
      hydrateTripState(data.trip, { ambulance: data.ambulance, nodes: data.nodes });
    }
    return data;
  };

  const cancelActiveTrip = async (reason = 'Cancelled before pickup') => {
    if (!serverTrip?.id) return;
    const res = await fetch(`${API_BASE}/api/trips/${serverTrip.id}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ reason })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Unable to cancel request.');
    }
    setServerTrip(data.trip);
    return data;
  };

  const loadNearbyAmbulances = useCallback(async (lat, lng, emergencyType = '') => {
    if (!authToken || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return [];
    try {
      const url = `${API_BASE}/api/ambulances/nearby?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&emergency_type=${encodeURIComponent(emergencyType || '')}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) return [];
      const data = await res.json();
      const mapped = (data.ambulances || []).map((a) => ({
        ...a,
        name: a.type || a.id,
        vehicleNumber: a.vehicle_number,
        driverName: a.driver_name,
        driverPhone: a.phone,
        lat: Number(a.latest_lat ?? a.latitude),
        lng: Number(a.latest_lng ?? a.longitude),
        status: a.availability_state || a.status || 'AVAILABLE'
      }));
      setAvailableAmbulances(mapped);
      setDraftSelectedAmbulance((prev) => {
        if (prev && mapped.some((m) => m.id === prev.id)) {
          return mapped.find((m) => m.id === prev.id);
        }
        return mapped.find((m) => m.status === 'AVAILABLE' || m.status === 'ONLINE') || mapped[0] || null;
      });
      return mapped;
    } catch (err) {
      console.warn('[Fleet] Unable to load nearby ambulances:', err.message);
      return [];
    }
  }, [API_BASE, authToken]);

  const loadRankedHospitals = useCallback(async (lat, lng) => {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return [];
    setIsSearchingHospitals(true);
    setHospitalError(null);
    try {
      const res = await fetch(`${API_BASE}/api/hospitals/ranked?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
      let hospitals = [];
      if (res.ok) {
        const data = await res.json();
        hospitals = data.hospitals || [];
      } else {
        const fallbackRes = await fetch(`${API_BASE}/api/hospitals?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
        const fallbackData = await fallbackRes.json();
        hospitals = fallbackData.hospitals || [];
      }
      setNearbyHospitals(hospitals);
      setDraftSelectedHospital((prev) => {
        if (prev && hospitals.some((h) => h.id === prev.id)) {
          return hospitals.find((h) => h.id === prev.id);
        }
        return hospitals[0] || null;
      });
      return hospitals;
    } catch (err) {
      setHospitalError(err.message);
      setNearbyHospitals([]);
      return [];
    } finally {
      setIsSearchingHospitals(false);
    }
  }, [API_BASE]);

  // Automatically load verified nearby fleet & hospitals on auth/location update
  useEffect(() => {
    if (!isAuthenticated || !authToken || !['REQUESTER', 'DRIVER'].includes(currentUserRole)) return;
    const refLat = Number(serverTrip?.pickupLatitude ?? serverTrip?.pickup_lat ?? draftPickup.lat);
    const refLng = Number(serverTrip?.pickupLongitude ?? serverTrip?.pickup_lng ?? draftPickup.lng);
    if (!Number.isFinite(refLat) || !Number.isFinite(refLng)) return;
    loadRankedHospitals(refLat, refLng);
    loadNearbyAmbulances(refLat, refLng, draftEmergencyType);
  }, [
    isAuthenticated,
    authToken,
    currentUserRole,
    draftPickup.lat,
    draftPickup.lng,
    draftEmergencyType,
    serverTrip?.pickupLatitude,
    serverTrip?.pickup_lat,
    serverTrip?.pickupLongitude,
    serverTrip?.pickup_lng,
    loadRankedHospitals,
    loadNearbyAmbulances
  ]);

  const confirmDriverPickup = async () => {
    if (!serverTrip?.id) return;
    setIsSimulating(false);
    const res = await fetch(`${API_BASE}/api/trips/${serverTrip.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ status: 'PATIENT_ONBOARD' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to confirm pickup.');
    hydrateTripState(data.trip);
    const pLat = data.trip.pickupLatitude ?? data.trip.pickup_lat ?? draftPickup.lat;
    const pLng = data.trip.pickupLongitude ?? data.trip.pickup_lng ?? draftPickup.lng;
    await loadRankedHospitals(pLat, pLng);
    return data.trip;
  };

  const selectBackendHospital = async (hospitalOrId) => {
    if (!serverTrip?.id) return;
    const body = typeof hospitalOrId === 'string'
      ? { hospital_id: hospitalOrId }
      : (hospitalOrId.id && !String(hospitalOrId.id).startsWith('CUSTOM')
          ? { hospital_id: hospitalOrId.id }
          : { custom_hospital: hospitalOrId });

    const res = await fetch(`${API_BASE}/api/trips/${serverTrip.id}/select-hospital`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to select destination hospital.');
    setSimulationIndex(0);
    hydrateTripState(data.trip, { ambulance: data.ambulance, hospital: data.hospital, nodes: data.nodes });
    return data;
  };

  const completeBackendTrip = async () => {
    if (!serverTrip?.id) return;
    setIsSimulating(false);
    setGpsStreamingEnabled(false);
    const res = await fetch(`${API_BASE}/api/trips/${serverTrip.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ status: 'COMPLETED' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to complete trip.');
    if (data.summary) setTripSummary(data.summary);
    setDriverDutyStatus('OFFLINE');
    hydrateTripState(data.trip);
    return data;
  };

  const markArrivedAtPickup = async () => {
    if (!serverTrip?.id) return;
    setIsSimulating(false);
    const res = await fetch(`${API_BASE}/api/trips/${serverTrip.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`
      },
      body: JSON.stringify({ status: 'ARRIVED_AT_PICKUP' })
    });
    const data = await res.json();
    if (res.ok) hydrateTripState(data.trip);
  };

  const clearTripView = () => {
    setIsSimulating(false);
    setGpsStreamingEnabled(false);
    setServerTrip(null);
    setTripSummary(null);
    setDispatchNotice(null);
  };

  const chooseHospital = (hosp) => {
    setDraftSelectedHospital(hosp);
    if (serverTrip?.id && ['PATIENT_ONBOARD', 'PICKUP_CONFIRMED', 'HOSPITAL_SELECTION'].includes(serverTrip.status || serverTrip.state)) {
      selectBackendHospital(hosp.id || hosp);
    }
  };

  const assignAmbulance = (amb) => {
    setDraftSelectedAmbulance(amb);
  };

  const autoAssignNearestAmbulance = () => {
    const candidate =
      availableAmbulances.find((a) => a.status === 'AVAILABLE' || a.status === 'ONLINE') ||
      availableAmbulances[0] ||
      null;
    if (candidate) setDraftSelectedAmbulance(candidate);
    return candidate;
  };

  const submitEmergencyRequest = (formData = {}) => {
    if (formData.emergencyType) setDraftEmergencyType(formData.emergencyType);
    if (formData.victimCount) setDraftVictimCount(Number(formData.victimCount) || 1);
    if (formData.notes !== undefined) setDraftNotes(formData.notes);
    if (formData.pickupCoords?.lat && formData.pickupCoords?.lng) {
      setCustomLocation({
        lat: formData.pickupCoords.lat,
        lng: formData.pickupCoords.lng,
        name: formData.pickupLocation || draftPickup.address,
        shortTitle: formData.shortTitle || 'Pickup'
      });
    }
    return true;
  };

  const startPickupJourney = async () => {
    return createBackendEmergencyRequest({
      patientName: userName || 'Emergency Patient',
      contactNumber: userPhone,
      emergencyType: draftEmergencyType || 'Chest Pain / Acute Cardiac Emergency',
      victimCount: draftVictimCount || 1,
      pickupLat: draftPickup.lat,
      pickupLng: draftPickup.lng,
      pickupAddress: draftPickup.address || draftPickup.name || 'Pune Pickup Corridor',
      notes: draftNotes || ''
    });
  };

  const startHospitalJourney = async () => {
    if (!serverTrip?.id) return null;
    let hosp = selectedHospital || draftSelectedHospital;
    if (!hosp || hosp.id === 'CUSTOM') {
      const pLat = serverTrip.pickupLatitude ?? serverTrip.pickup_lat ?? draftPickup.lat;
      const pLng = serverTrip.pickupLongitude ?? serverTrip.pickup_lng ?? draftPickup.lng;
      const ranked = nearbyHospitals.length > 0 ? nearbyHospitals : await loadRankedHospitals(pLat, pLng);
      hosp = ranked[0] || null;
    }
    if (!hosp) return null;
    setSimulationIndex(0);
    setIsSimulating(false);
    return selectBackendHospital(hosp.id || hosp);
  };

  const handleArrival = async () => {
    if (!serverTrip?.id) return;
    if ((serverTrip.tripStage || 'PICKUP_STAGE') === 'PICKUP_STAGE') {
      return markArrivedAtPickup();
    }
    return completeBackendTrip();
  };

  const retryHospitalSearch = () => {
    const refLat = Number(serverTrip?.pickupLatitude ?? serverTrip?.pickup_lat ?? draftPickup.lat);
    const refLng = Number(serverTrip?.pickupLongitude ?? serverTrip?.pickup_lng ?? draftPickup.lng);
    return loadRankedHospitals(refLat, refLng);
  };

  const retryRouteCalculation = () => syncFromServer();

  // Driver simulation controls (ONLY emit real telemetry through backend Socket.IO!)
  const startSimulation = () => {
    if (currentUserRole !== 'DRIVER' || !serverTrip?.activeRouteWaypoints?.length) return;
    setIsSimulating(true);
  };

  const pauseSimulation = () => setIsSimulating(false);

  const stepForwardSimulation = () => {
    if (currentUserRole !== 'DRIVER') return;
    const wps = serverTrip?.activeRouteWaypoints || [];
    if (wps.length === 0) return;
    setSimulationIndex((prev) => {
      const next = Math.min(prev + 1, wps.length - 1);
      sendRouteWaypointTelemetry(next);
      return next;
    });
  };

  // ------------------------------------------------------------------
  // 8. Derive Canonical Shared Properties for Maps, Timeline & Drawers
  // ------------------------------------------------------------------
  const pickupLocation = serverTrip
    ? {
        name: serverTrip.pickup_address || 'Confirmed Pickup',
        address: serverTrip.pickup_address || 'Confirmed Pickup',
        lat: Number(serverTrip.pickupLatitude ?? serverTrip.pickup_lat),
        lng: Number(serverTrip.pickupLongitude ?? serverTrip.pickup_lng),
        shortTitle: (serverTrip.pickup_address || 'Pickup').split(',')[0],
        source: 'BACKEND_TRIP'
      }
    : draftPickup;

  const selectedAmbulance = serverTrip?.ambulance
    ? {
        id: serverTrip.ambulance.id,
        name: serverTrip.ambulance.type || serverTrip.ambulance.id,
        type: serverTrip.ambulance.type,
        vehicleNumber: serverTrip.ambulance.vehicle_number,
        vehicle_number: serverTrip.ambulance.vehicle_number,
        driverName: serverTrip.ambulance.driver_name,
        driverPhone: serverTrip.ambulance.phone,
        driverRating: serverTrip.ambulance.rating || 4.9,
        rating: serverTrip.ambulance.rating || 4.9,
        lat: Number(serverTrip.ambulance_lat ?? serverTrip.ambulance.latest_lat ?? serverTrip.ambulance.latitude),
        lng: Number(serverTrip.ambulance_lng ?? serverTrip.ambulance.latest_lng ?? serverTrip.ambulance.longitude),
        status: serverTrip.ambulance.availability_state || serverTrip.ambulance.status
      }
    : (!serverTrip && currentUserRole !== 'DRIVER' ? draftSelectedAmbulance : null);

  const selectedHospital = serverTrip?.hospital
    ? {
        ...serverTrip.hospital,
        lat: Number(serverTrip.hospital.latitude ?? serverTrip.hospital.lat),
        lng: Number(serverTrip.hospital.longitude ?? serverTrip.hospital.lng)
      }
    : draftSelectedHospital;

  const currentCoords = (() => {
    if (serverTrip && Number.isFinite(Number(serverTrip.ambulance_lat)) && Number.isFinite(Number(serverTrip.ambulance_lng))) {
      return {
        lat: Number(serverTrip.ambulance_lat),
        lng: Number(serverTrip.ambulance_lng)
      };
    }
    if (selectedAmbulance && Number.isFinite(selectedAmbulance.lat) && Number.isFinite(selectedAmbulance.lng)) {
      return { lat: selectedAmbulance.lat, lng: selectedAmbulance.lng };
    }
    return { lat: null, lng: null };
  })();

  const tripStage = serverTrip?.tripStage || 'PICKUP_STAGE';
  const tripStatus = serverTrip?.status || serverTrip?.state || 'IDLE';
  const nodes = Array.isArray(serverTrip?.nodes) ? serverTrip.nodes : [];
  const activeWaypoints = Array.isArray(serverTrip?.activeRouteWaypoints) ? serverTrip.activeRouteWaypoints : [];

  const distanceMeters = Number(serverTrip?.distanceMeters ?? 0);
  const distanceKm = +(distanceMeters / 1000).toFixed(1);
  const etaSeconds = Number(serverTrip?.etaSeconds ?? 0);
  const etaMinutes = etaSeconds === 0 ? 0 : Math.max(1, Math.ceil(etaSeconds / 60));

  const isArrivedAtHospital = tripStatus === 'COMPLETED' || tripStatus === 'ARRIVED_HOSPITAL';
  const isPickupStage = tripStage === 'PICKUP_STAGE';
  const currentSpeedKmh = Number(serverTrip?.ambulance_speed_kmh ?? 0);
  const currentHeading = Number(serverTrip?.ambulance_heading ?? 0);

  const emergencyRequest = serverTrip
    ? {
        patientName: serverTrip.patient_name || 'Emergency Patient',
        contactNumber: serverTrip.contact || '',
        emergencyType: serverTrip.emergencyType || serverTrip.emergency_type || '',
        victimCount: serverTrip.victim_count || 1,
        pickupLocation: pickupLocation.address,
        pickupCoords: { lat: pickupLocation.lat, lng: pickupLocation.lng },
        shortTitle: pickupLocation.shortTitle,
        notes: serverTrip.notes || ''
      }
    : {
        patientName: userName,
        contactNumber: userPhone,
        emergencyType: draftEmergencyType,
        victimCount: draftVictimCount,
        pickupLocation: draftPickup.address,
        pickupCoords: { lat: draftPickup.lat, lng: draftPickup.lng },
        shortTitle: draftPickup.shortTitle,
        notes: draftNotes
      };

  const activeTrip = {
    tripId: serverTrip?.id || null,
    pickupLocation,
    hospital: selectedHospital,
    selectedHospital,
    selectedAmbulance,
    ambulanceLocation: {
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      speedKmh: isArrivedAtHospital ? 0 : currentSpeedKmh
    },
    ambulanceStatus: tripStatus,
    route: activeWaypoints,
    activeRoute: activeWaypoints,
    pickupRoute: serverTrip?.pickupRouteWaypoints || [],
    hospitalRoute: serverTrip?.hospitalRouteWaypoints || [],
    ETA: isArrivedAtHospital ? 0 : etaMinutes,
    distance: isArrivedAtHospital ? 0 : distanceKm,
    tripStage,
    tripStatus,
    corridorNodes: nodes,
    junctions: nodes,
    corridorStatus: nodes.some((n) => n.status === 'ACTIVE') ? 'ACTIVE' : 'STANDBY',
    routeDeviation: serverTrip?.routeDeviation || 'ON_ROUTE',
    isRouteDeviated: Boolean(serverTrip?.isRouteDeviated),
    heading: currentHeading,
    isArrivedAtHospital,
    isCompleted: isArrivedAtHospital,
    isSimulating
  };

  return (
    <EmergencyContext.Provider
      value={{
        // Auth
        isAuthenticated,
        authToken,
        authActor,
        currentUserRole,
        loginWithGuestSession,
        loginWithDriverCredentials,
        loginWithDeviceCredentials,
        logout,
        userName,
        userPhone,
        // Driver State
        driverDutyStatus,
        toggleDriverDuty,
        activeDriver,
        pendingOffer,
        offerCountdownSec,
        gpsStreamingEnabled,
        setGpsStreamingEnabled,
        // Canonical Shared Trip State
        serverTrip,
        activeTrip,
        tripId: serverTrip?.id || null,
        tripStage,
        tripStatus,
        corridorStatus: activeTrip.corridorStatus,
        dispatchNotice,
        tripSummary,
        emergencyRequest,
        pickupLocation,
        pickup: pickupLocation,
        setCustomLocation,
        liveLocation,
        currentCoords,
        selectedAmbulance,
        nearbyHospitals,
        selectedHospital,
        activeWaypoints,
        nodes,
        simulationIndex,
        isSimulating,
        simulationSpeedMultiplier,
        setSimulationSpeedMultiplier,
        currentSpeedKmh,
        currentHeading,
        routeDeviation: activeTrip.routeDeviation,
        isRouteDeviated: activeTrip.isRouteDeviated,
        distanceToPickup: isPickupStage ? distanceKm : 0,
        etaToPickup: isPickupStage ? etaMinutes : 0,
        distanceToHospital: !isPickupStage ? distanceKm : 0,
        etaToHospital: !isPickupStage ? etaMinutes : 0,
        distanceRemainingKm: distanceKm,
        etaMinutes,
        etaSeconds,
        isArrivedAtPickup: tripStatus === 'ARRIVED_AT_PICKUP',
        isPatientOnboard: ['PATIENT_ONBOARD', 'PICKUP_CONFIRMED', 'HOSPITAL_SELECTION'].includes(tripStatus),
        isArrivedAtHospital,
        isArrived: isArrivedAtHospital,
        routeError,
        hospitalError,
        isSearchingHospitals,
        // Backend Operational Actions
        syncFromServer,
        createBackendEmergencyRequest,
        respondToDispatchOffer,
        cancelActiveTrip,
        loadRankedHospitals,
        confirmDriverPickup,
        selectBackendHospital,
        completeBackendTrip,
        markArrivedAtPickup,
        clearTripView,
        // Driver-Only Telemetry Stepper
        startSimulation,
        pauseSimulation,
        stepForwardSimulation,
        resetSimulation: () => { setIsSimulating(false); setSimulationIndex(0); },
        // Record-1 Requester & Cockpit Synced Handlers
        availableAmbulances,
        chooseHospital,
        assignAmbulance,
        autoAssignNearestAmbulance,
        submitEmergencyRequest,
        startPickupJourney,
        startHospitalJourney,
        startEmergencyJourney: startHospitalJourney,
        retryHospitalSearch,
        retryRouteCalculation,
        handleUseGps,
        locationError,
        searchFeedback,
        resetDemo: clearTripView,
        handlePatientPickedUp: confirmDriverPickup,
        handleArrival
      }}
    >
      {children}
    </EmergencyContext.Provider>
  );
};

export const useEmergency = () => {
  const context = useContext(EmergencyContext);
  if (!context) {
    throw new Error('useEmergency must be used within an EmergencyProvider');
  }
  return context;
};

export default EmergencyContext;
