import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Navigation,
  LocateFixed,
  Plus,
  Minus,
  AlertTriangle,
  Wifi,
  WifiOff,
  CheckCircle2
} from 'lucide-react';
import { useEmergency } from '../context/EmergencyContext';
import socketService from '../services/socketService';
import { getApiBaseUrl } from '../utils/apiBase';
import {
  configureMapLibreWorker,
  getMapLibreStyleUrl,
  getOsmFallbackStyle
} from '../services/geoapifyService';
import {
  classifyAmbulanceApproach,
  isValidCoord,
  isFreshTimestamp
} from '../utils/v2vGeometry';

const API_BASE = getApiBaseUrl();

const V2VDashboardPage = () => {
  const { authToken, authActor } = useEmergency();
  const deviceId = authActor?.deviceId || 'V2V-DEV-01';

  const [vehicle, setVehicle] = useState(null);
  const [liveAlert, setLiveAlert] = useState(null);
  const [passedNotice, setPassedNotice] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [connState, setConnState] = useState(() => socketService.getConnectionState());

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const vehicleMarkerRef = useRef(null);
  const ambulanceMarkerRef = useRef(null);
  const fallbackAppliedRef = useRef(false);

  // Track realtime socket connectivity
  useEffect(() => {
    const unsub = socketService.subscribeConnectionState((next) => setConnState(next));
    return unsub;
  }, []);

  // Load authenticated vehicle position & current V2V status from backend
  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      if (!authToken) return;
      setFetchError('');
      try {
        const res = await fetch(`${API_BASE}/api/devices/v2v/${encodeURIComponent(deviceId)}/status`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'Unable to load connected vehicle status.');
        }
        if (!active) return;
        setVehicle(data.vehicle || null);
        const firstActive = (data.alerts || []).find((a) => a.state === 'ACTIVE') || null;
        setLiveAlert(firstActive);
      } catch (err) {
        if (active) setFetchError(err.message);
      }
    };
    loadStatus();
    return () => {
      active = false;
    };
  }, [authToken, deviceId]);

  // Subscribe to backend V2V socket events when available
  useEffect(() => {
    if (!authToken) return;
    socketService.joinV2V(deviceId);

    const offAlert = socketService.onV2VAlert((payload) => {
      if (payload?.deviceId && payload.deviceId !== deviceId) return;
      setPassedNotice(false);
      setLiveAlert(payload);
    });

    const offCleared = socketService.onV2VCleared((payload) => {
      if (payload?.deviceId && payload.deviceId !== deviceId) return;
      setLiveAlert(null);
      setPassedNotice(true);
    });

    const offVeh = socketService.onV2VVehicleUpdated((payload) => {
      if (payload?.deviceId && payload.deviceId !== deviceId) return;
      setVehicle((prev) => ({ ...(prev || {}), ...payload }));
    });

    return () => {
      offAlert();
      offCleared();
      offVeh();
    };
  }, [authToken, deviceId]);

  // Auto-dismiss transient "Ambulance has passed." notice after 5s
  useEffect(() => {
    if (!passedNotice) return;
    const t = setTimeout(() => setPassedNotice(false), 5000);
    return () => clearTimeout(t);
  }, [passedNotice]);

  // Compute real contextual V2V evaluation only when backend provides valid ambulance GPS
  const approachEval = (() => {
    if (!liveAlert || !vehicle) return null;
    const ambLat = liveAlert.ambulanceLat ?? liveAlert.ambulance_lat;
    const ambLng = liveAlert.ambulanceLng ?? liveAlert.ambulance_lng;
    if (!isValidCoord(Number(ambLat), Number(ambLng))) {
      // If alert came from backend without live coordinates yet, trust backend distance/direction cleanly
      if (liveAlert.state === 'ACTIVE' && liveAlert.ambulance_id) {
        return {
          relevant: true,
          distanceMeters: liveAlert.distance_m,
          headline: `Ambulance ${liveAlert.ambulance_id} ${liveAlert.approach_direction || 'approaching'}${typeof liveAlert.distance_m === 'number' ? ` — ${Math.round(liveAlert.distance_m)} m away` : ''}.`,
          advisory: 'Prepare to give way when safe. Direction is approximate from GPS & heading.',
          hasCoords: false
        };
      }
      return null;
    }

    const res = classifyAmbulanceApproach({
      vehicle,
      ambulance: {
        latitude: Number(ambLat),
        longitude: Number(ambLng),
        heading: liveAlert.ambulanceHeading ?? liveAlert.ambulance_heading,
        gpsTimestamp: liveAlert.gpsTimestamp || liveAlert.triggered_at
      },
      maxRadiusMeters: 300
    });
    return res.relevant ? { ...res, hasCoords: true, ambLat: Number(ambLat), ambLng: Number(ambLng), ambHeading: Number(liveAlert.ambulanceHeading ?? 0) } : null;
  })();

  // Initialize MapLibre in clean Google Maps-style light mode
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initLat = isValidCoord(Number(vehicle?.latitude), Number(vehicle?.longitude))
      ? Number(vehicle.latitude)
      : 18.5072;
    const initLng = isValidCoord(Number(vehicle?.latitude), Number(vehicle?.longitude))
      ? Number(vehicle.longitude)
      : 73.8152;

    configureMapLibreWorker();
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapLibreStyleUrl('light'),
      center: [initLng, initLat],
      zoom: 16,
      pitch: 35,
      attributionControl: true
    });

    map.on('error', () => {
      if (!fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(getOsmFallbackStyle());
      }
    });

    mapRef.current = map;

    return () => {
      ambulanceMarkerRef.current?.remove();
      vehicleMarkerRef.current?.remove();
      mapRef.current?.remove();
      ambulanceMarkerRef.current = null;
      vehicleMarkerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  // Update connected vehicle navigation arrow marker (Google Maps blue chevron style)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const lat = Number(vehicle?.latitude ?? 18.5072);
    const lng = Number(vehicle?.longitude ?? 73.8152);
    const heading = Number.isFinite(Number(vehicle?.heading)) ? Number(vehicle.heading) : 75;
    if (!isValidCoord(lat, lng)) return;

    if (!vehicleMarkerRef.current) {
      const wrap = document.createElement('div');
      wrap.className = 'relative flex items-center justify-center w-11 h-11';
      wrap.innerHTML = `
        <div class="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
          <div class="w-7 h-7 rounded-full bg-white shadow-lg border border-slate-200 flex items-center justify-center">
            <svg viewBox="0 0 24 24" class="w-4 h-4 text-blue-600 transition-transform duration-300" style="transform: rotate(${heading}deg);" fill="currentColor">
              <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
            </svg>
          </div>
        </div>
      `;
      vehicleMarkerRef.current = new maplibregl.Marker({ element: wrap })
        .setLngLat([lng, lat])
        .addTo(map);
    } else {
      vehicleMarkerRef.current.setLngLat([lng, lat]);
      const svg = vehicleMarkerRef.current.getElement().querySelector('svg');
      if (svg) svg.style.transform = `rotate(${heading}deg)`;
    }

    map.easeTo({ center: [lng, lat], duration: 500 });
  }, [vehicle?.latitude, vehicle?.longitude, vehicle?.heading]);

  // Render or clear ambulance marker & projected approach path strictly from real backend coordinates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!approachEval?.hasCoords) {
      if (ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.remove();
        ambulanceMarkerRef.current = null;
      }
      if (map.getSource('v2v-amb-route')) {
        if (map.getLayer('v2v-amb-route-line')) map.removeLayer('v2v-amb-route-line');
        map.removeSource('v2v-amb-route');
      }
      return;
    }

    if (!ambulanceMarkerRef.current) {
      const ambEl = document.createElement('div');
      ambEl.className = 'flex items-center justify-center';
      ambEl.innerHTML = `
        <div class="relative flex items-center justify-center">
          <span class="absolute w-10 h-10 rounded-full bg-red-500/30 animate-ping"></span>
          <div class="relative w-8 h-8 rounded-full bg-red-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[10px] font-black">
            AMB
          </div>
        </div>
      `;
      ambulanceMarkerRef.current = new maplibregl.Marker({ element: ambEl })
        .setLngLat([approachEval.ambLng, approachEval.ambLat])
        .addTo(map);
    } else {
      ambulanceMarkerRef.current.setLngLat([approachEval.ambLng, approachEval.ambLat]);
    }

    // Draw ambulance route ONLY if backend supplied real route geometry coordinates
    const routeCoords = liveAlert?.routeCoords;
    if (Array.isArray(routeCoords) && routeCoords.length >= 2 && map.isStyleLoaded()) {
      const geojson = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: routeCoords.map((p) => [p.lng ?? p[0], p.lat ?? p[1]])
        }
      };
      if (map.getSource('v2v-amb-route')) {
        map.getSource('v2v-amb-route').setData(geojson);
      } else {
        map.addSource('v2v-amb-route', { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'v2v-amb-route-line',
          type: 'line',
          source: 'v2v-amb-route',
          paint: { 'line-color': '#dc2626', 'line-width': 5, 'line-opacity': 0.85 }
        });
      }
    }
  }, [approachEval?.hasCoords, approachEval?.ambLat, approachEval?.ambLng, liveAlert?.routeCoords]);

  const vehicleGpsFresh = vehicle?.gps_timestamp ? isFreshTimestamp(vehicle.gps_timestamp, 60000) : Boolean(vehicle);

  const handleRecenter = () => {
    const lat = Number(vehicle?.latitude ?? 18.5072);
    const lng = Number(vehicle?.longitude ?? 73.8152);
    if (mapRef.current && isValidCoord(lat, lng)) {
      mapRef.current.flyTo({ center: [lng, lat], zoom: 16, pitch: 35 });
    }
  };

  return (
    <div className="relative w-full h-[calc(100vh-4rem)] min-h-[520px] bg-slate-100 overflow-hidden">
      {/* Full-Bleed Google Maps-Style MapLibre Canvas */}
      <div ref={mapContainerRef} className="w-full h-full" data-testid="v2v-nav-map" />

      {/* Top Floating Google Maps-Style Navigation Pill */}
      <div className="absolute top-4 left-4 right-4 z-10 flex flex-col items-center gap-2.5 pointer-events-none">
        <div className="w-full max-w-md pointer-events-auto bg-white/95 backdrop-blur-md text-slate-800 rounded-full shadow-lg border border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Navigation className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">Karve Road Route • Pune</div>
              <div className="text-[11px] text-slate-500 truncate">
                {vehicleGpsFresh ? 'Live navigation active' : 'Waiting for fresh GPS update'}
              </div>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
              connState === 'CONNECTED'
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
          >
            {connState === 'CONNECTED' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span>{connState === 'CONNECTED' ? 'Live' : connState}</span>
          </span>
        </div>

        {/* GPS / Backend Unavailability Warning (only when disconnected/error) */}
        {(fetchError || connState === 'DISCONNECTED') && (
          <div className="w-full max-w-md pointer-events-auto bg-white/95 text-amber-900 rounded-2xl shadow-md border border-amber-300 px-4 py-2.5 text-xs font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{fetchError || 'Backend connection unavailable. Reconnecting for V2V awareness...'}</span>
          </div>
        )}

        {/* Contextual Navigation Traffic Alert Overlay (ONLY when relevant ambulance <= 300m) */}
        {approachEval && (
          <div
            data-testid="v2v-traffic-alert"
            className="w-full max-w-md pointer-events-auto bg-white text-slate-900 rounded-2xl shadow-xl border-l-4 border-red-600 border border-slate-200 p-4 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-sm font-extrabold text-slate-900">{approachEval.headline}</div>
              <p className="text-xs text-slate-600 mt-0.5">{approachEval.advisory}</p>
            </div>
          </div>
        )}

        {/* Transient Cleared Banner ("Ambulance has passed.") */}
        {!approachEval && passedNotice && (
          <div className="w-full max-w-md pointer-events-auto bg-white/95 text-emerald-900 rounded-2xl shadow-lg border border-emerald-300 px-4 py-2.5 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Ambulance has passed. Returning to normal navigation.</span>
          </div>
        )}
      </div>

      {/* Bottom-Right Google Maps-Style Controls */}
      <div className="absolute bottom-6 right-4 z-10 flex flex-col gap-2">
        <button
          type="button"
          onClick={handleRecenter}
          title="Recenter on current position"
          className="w-10 h-10 rounded-full bg-white text-slate-700 hover:bg-slate-50 shadow-lg border border-slate-200 flex items-center justify-center"
        >
          <LocateFixed className="w-4 h-4 text-blue-600" />
        </button>
        <div className="flex flex-col rounded-2xl bg-white shadow-lg border border-slate-200 overflow-hidden">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            title="Zoom in"
            className="w-10 h-9 text-slate-700 hover:bg-slate-50 flex items-center justify-center border-b border-slate-200"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            title="Zoom out"
            className="w-10 h-9 text-slate-700 hover:bg-slate-50 flex items-center justify-center"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Bottom Navigation Pill */}
      <div className="absolute bottom-6 left-4 z-10 pointer-events-none">
        <div className="pointer-events-auto bg-white/95 backdrop-blur-md text-slate-800 rounded-2xl shadow-lg border border-slate-200 px-4 py-2.5 flex items-center gap-3 text-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          <span className="font-bold text-slate-900">
            {approachEval ? 'Emergency vehicle advisory active' : 'Clear route'}
          </span>
          {Number.isFinite(Number(vehicle?.speed_kmh)) && (
            <span className="text-slate-500 font-semibold border-l border-slate-200 pl-3">
              {Math.round(Number(vehicle.speed_kmh))} km/h
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default V2VDashboardPage;
