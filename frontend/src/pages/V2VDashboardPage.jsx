import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Car, Radio, ShieldCheck, Navigation, AlertCircle, MapPin } from 'lucide-react';
import { useEmergency } from '../context/EmergencyContext';
import ConnectionFreshnessBadge from '../components/ConnectionFreshnessBadge';
import {
  configureMapLibreWorker,
  getMapLibreStyleUrl,
  getOsmFallbackStyle
} from '../services/geoapifyService';

const API_BASE = import.meta.env.VITE_BACKEND_URL || 'http://127.0.0.1:5000';

const V2VDashboardPage = () => {
  const { authToken, authActor } = useEmergency();
  const deviceId = authActor?.deviceId || 'V2V-DEV-01';

  const [vehicle, setVehicle] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [fetchError, setFetchError] = useState('');
  const [loading, setLoading] = useState(true);

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const fallbackAppliedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      if (!authToken) return;
      setLoading(true);
      setFetchError('');
      try {
        const res = await fetch(`${API_BASE}/api/devices/v2v/${encodeURIComponent(deviceId)}/status`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'Unable to load simulated V2V vehicle status.');
        }
        if (active) {
          setVehicle(data.vehicle);
          setAlerts(data.alerts || []);
        }
      } catch (err) {
        if (active) setFetchError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadStatus();
    return () => {
      active = false;
    };
  }, [authToken, deviceId]);

  useEffect(() => {
    if (!mapContainerRef.current) return;
    const lat = Number(vehicle?.latitude ?? 18.5082);
    const lng = Number(vehicle?.longitude ?? 73.8165);

    configureMapLibreWorker();
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getMapLibreStyleUrl('light'),
      center: [lng, lat],
      zoom: 15,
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
      'w-8 h-8 rounded-full bg-sky-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[10px] font-black';
    el.textContent = 'V2V';

    const marker = new maplibregl.Marker({ element: el })
      .setLngLat([lng, lat])
      .setPopup(
        new maplibregl.Popup({ offset: 20 }).setHTML(
          `<strong>${vehicle?.make_model || 'Maruti Suzuki (Simulated)'}</strong><br/><span style="font-size:11px">Simulated Connected Vehicle (${deviceId})</span>`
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
  }, [vehicle?.latitude, vehicle?.longitude, vehicle?.make_model, deviceId]);

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Software Simulation Banner */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-900 border border-sky-500/30 rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 shrink-0">
              <Car className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
                  {vehicle?.make_model || 'Maruti Suzuki Connected Vehicle'}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-sky-500/20 text-sky-300 border border-sky-400/30">
                  SIMULATED VEHICLE • NO C-V2X HARDWARE
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Device ID: <span className="font-mono text-slate-200">{deviceId}</span> • Label:{' '}
                <span className="text-slate-200">{vehicle?.vehicle_label || 'Maruti Suzuki Brezza (Sim)'}</span> • Radius:{' '}
                <span className="text-sky-300 font-semibold">300m Awareness Perimeter</span>
              </p>
            </div>
          </div>

          <ConnectionFreshnessBadge
            isSimulatedGps={true}
            gpsTimestamp={vehicle?.gps_timestamp ? new Date(vehicle.gps_timestamp).getTime() : Date.now()}
          />
        </div>

        {fetchError && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left Status Panel */}
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Awareness State
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <Radio className="w-3.5 h-3.5" />
                  STANDBY MONITORING
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Configured Alert Radius</span>
                  <span className="font-bold text-white">300 metres</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Vehicle Position</span>
                  <span className="font-mono text-slate-200">
                    {Number(vehicle?.latitude ?? 18.5082).toFixed(4)}, {Number(vehicle?.longitude ?? 73.8165).toFixed(4)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Simulated Heading</span>
                  <span className="font-mono text-slate-200">
                    <Navigation className="w-3 h-3 inline mr-1 text-sky-400" />
                    {vehicle?.heading ?? 245}°
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Simulated Speed</span>
                  <span className="font-mono text-slate-200">{vehicle?.speed_kmh ?? 32} km/h</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-700/60 text-xs text-slate-300 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Privacy enforced: No requester name, contact number, or patient medical notes are exposed to V2V dashboards.
                </span>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
                Recent Proximity Alerts ({alerts.length})
              </h2>
              {loading ? (
                <p className="text-xs text-slate-500">Loading device feed...</p>
              ) : alerts.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                  No emergency ambulance within 300m approach corridor. Automatic V2V alert engine triggers when an approaching unit enters the 300m threshold.
                </div>
              ) : (
                <ul className="space-y-2">
                  {alerts.map((a) => (
                    <li key={a.id} className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                      <div className="font-bold text-amber-300">{a.ambulance_id} Approaching</div>
                      <div className="text-slate-300 mt-0.5">
                        Distance: {a.distance_m}m • Direction: {a.approach_direction || 'Approaching'}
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
                <MapPin className="w-4 h-4 text-sky-400" />
                <span>Pune Corridor — Simulated Vehicle Location Map</span>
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

export default V2VDashboardPage;
