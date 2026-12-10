import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { RadioTower, ShieldCheck, Compass, AlertCircle, MapPin, CheckCircle2 } from 'lucide-react';
import { useEmergency } from '../context/EmergencyContext';
import ConnectionFreshnessBadge from '../components/ConnectionFreshnessBadge';
import {
  configureMapLibreWorker,
  getMapLibreStyleUrl,
  getOsmFallbackStyle
} from '../services/geoapifyService';

const API_BASE = import.meta.env.VITE_BACKEND_URL || 'http://127.0.0.1:5000';

const V2IDashboardPage = () => {
  const { deviceId: routeDeviceId } = useParams();
  const { authToken, authActor } = useEmergency();
  const deviceId = routeDeviceId || authActor?.deviceId || 'V2I-DEV-01';

  const [intersection, setIntersection] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [fetchError, setFetchError] = useState('');
  const [loading, setLoading] = useState(true);

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const fallbackAppliedRef = useRef(false);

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

  useEffect(() => {
    if (!mapContainerRef.current) return;
    const lat = Number(intersection?.latitude ?? 18.5074);
    const lng = Number(intersection?.longitude ?? 73.8065);

    configureMapLibreWorker();
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapLibreStyleUrl('light'),
      center: [lng, lat],
      zoom: 16,
      attributionControl: true
    });

    map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
    map.on('error', () => {
      if (!fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(getOsmFallbackStyle());
      }
    });

    const el = document.createElement('div');
    el.className =
      'w-8 h-8 rounded-full bg-amber-500 border-2 border-white shadow-lg flex items-center justify-center text-slate-950 text-[10px] font-black';
    el.textContent = 'V2I';

    const marker = new maplibregl.Marker({ element: el })
      .setLngLat([lng, lat])
      .setPopup(
        new maplibregl.Popup({ offset: 20 }).setHTML(
          `<strong>${intersection?.name || 'Mapped Intersection'}</strong><br/><span style="font-size:11px">Device ${deviceId} • 200m Advisory Perimeter</span>`
        )
      )
      .addTo(map);

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      markerRef.current?.remove();
      mapRef.current?.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
  }, [intersection?.latitude, intersection?.longitude, intersection?.name, deviceId]);

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Advisory V2I Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900 border border-amber-500/30 rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
              <RadioTower className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
                  {intersection?.name || authActor?.intersectionName || `Intersection Terminal ${deviceId}`}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  ADVISORY V2I DISPLAY ONLY • NO SIGNAL CONTROL
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Device ID: <span className="font-mono text-slate-200">{deviceId}</span> • Corridor:{' '}
                <span className="text-amber-300 font-semibold">
                  {intersection?.approach_label || 'Verified Pune Junction'}
                </span>{' '}
                • Threshold: <span className="text-slate-200 font-semibold">200m Route & Direction Validated</span>
              </p>
            </div>
          </div>

          <ConnectionFreshnessBadge isSimulatedGps={true} gpsTimestamp={Date.now()} />
        </div>

        {fetchError && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left Monitoring Column */}
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Junction Status
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  NORMAL MONITORING
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Approach Alert Threshold</span>
                  <span className="font-bold text-white">200 metres</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Junction Coordinates</span>
                  <span className="font-mono text-slate-200">
                    {Number(intersection?.latitude ?? 18.5074).toFixed(4)}, {Number(intersection?.longitude ?? 73.8065).toFixed(4)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Primary Approach Bearing</span>
                  <span className="font-mono text-slate-200">
                    <Compass className="w-3 h-3 inline mr-1 text-amber-400" />
                    {intersection?.approach_bearing ?? 75}°
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Detection Mode</span>
                  <span className="text-emerald-300 font-semibold">Automatic Only</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-700/60 text-xs text-slate-300 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Automatic advisory alerts activate only when a dispatched ambulance approaches this mapped junction within 200m on an aligned route. Zero manual triggers or signal-controller commands exist.
                </span>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
                Intersection Approach Feed ({alerts.length})
              </h2>
              {loading ? (
                <p className="text-xs text-slate-500">Connecting to junction feed...</p>
              ) : alerts.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                  Monitoring clear. No ambulance currently approaching within 200m of {intersection?.name || deviceId}.
                </div>
              ) : (
                <ul className="space-y-2">
                  {alerts.map((a) => (
                    <li key={a.id} className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                      <div className="font-bold text-amber-300">{a.ambulance_id} — {a.state}</div>
                      <div className="text-slate-300 mt-0.5">
                        Distance: {a.distance_m}m • {a.approach_direction || 'Aligned Approach'}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Interactive Map Area */}
          <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col min-h-[420px]">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <MapPin className="w-4 h-4 text-amber-400" />
                <span>Verified Intersection Location Map (Pune)</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">{deviceId}</span>
            </div>
            <div ref={mapContainerRef} className="w-full flex-1 min-h-[380px]" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default V2IDashboardPage;
