import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEmergency } from '../context/EmergencyContext';
import { getMapLibreStyleUrl } from '../services/geoapifyService';
import { DEMO_CONFIG } from '../data/demoConfig';

export const MapContainer = ({ height = "100%", interactive = true, showHospitalMarkers = true }) => {
  const { 
    activeTrip,
    currentCoords, 
    nodes, 
    selectedAmbulance, 
    availableAmbulances = [],
    selectedHospital, 
    nearbyHospitals = [],
    selectHospitalById,
    isSimulating,
    currentSpeedKmh,
    simulationIndex,
    tripStage,
    tripStatus,
    corridorStatus,
    activeWaypoints
  } = useEmergency();

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);

  // Marker references for efficient positional updates without re-renders
  const ambulanceMarkerRef = useRef(null);
  const pickupMarkerRef = useRef(null);
  const hospitalMarkerRef = useRef(null);
  const availableMarkersRef = useRef([]);
  const nodeMarkersRef = useRef([]);

  // Single Source of Truth
  const pickupLocation = activeTrip?.pickupLocation || { 
    lat: DEMO_CONFIG.pickup.lat, 
    lng: DEMO_CONFIG.pickup.lng, 
    address: DEMO_CONFIG.pickup.name 
  };

  const hospitalPoint = {
    lat: selectedHospital?.latitude || selectedHospital?.lat || 18.5020,
    lng: selectedHospital?.longitude || selectedHospital?.lng || 73.8290
  };

  const isPickupStage = tripStage === 'PICKUP_STAGE';

  // -------------------------------------------------------------
  // 1. INITIALIZE MAPLIBRE GL JS
  // -------------------------------------------------------------
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const styleUrl = getMapLibreStyleUrl();

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: styleUrl,
      center: [pickupLocation.lng, pickupLocation.lat],
      zoom: 14,
      interactive: interactive,
      attributionControl: false
    });

    // Add navigation controls (zoom, rotate)
    if (interactive) {
      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-left');
      map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© Geoapify | © OpenStreetMap contributors | MapLibre' }), 'bottom-right');
    }

    map.on('load', () => {
      // Add GeoJSON sources for Route Lines
      map.addSource('route-full', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: []
          }
        }
      });

      map.addSource('route-completed', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: []
          }
        }
      });

      map.addSource('route-remaining', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: []
          }
        }
      });

      // Layer: Background road glow
      map.addLayer({
        id: 'route-full-layer',
        type: 'line',
        source: 'route-full',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#1e293b',
          'line-width': 8,
          'line-opacity': 0.7
        }
      });

      // Layer: Completed Path (Solid Green Wave)
      map.addLayer({
        id: 'route-completed-layer',
        type: 'line',
        source: 'route-completed',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#10b981',
          'line-width': 6,
          'line-opacity': 0.95
        }
      });

      // Layer: Remaining Active Path (Dashed Emergency Red)
      map.addLayer({
        id: 'route-remaining-layer',
        type: 'line',
        source: 'route-remaining',
        layout: {
          'line-join': 'round',
          'line-cap': 'round'
        },
        paint: {
          'line-color': '#ef4444',
          'line-width': 6,
          'line-opacity': 0.95,
          'line-dasharray': [2, 1.5]
        }
      });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // -------------------------------------------------------------
  // 2. CAMERA CENTERING ON PICKUP CHANGE
  // -------------------------------------------------------------
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.flyTo({
      center: [pickupLocation.lng, pickupLocation.lat],
      zoom: 14,
      essential: true,
      speed: 1.2
    });
  }, [pickupLocation.lat, pickupLocation.lng]);

  // -------------------------------------------------------------
  // 3. UPDATE ROUTE LINES IN MAPLIBRE
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const waypoints = activeWaypoints || [];
    const fullCoords = waypoints.map(p => [p.lng, p.lat]);
    const completedCoords = fullCoords.slice(0, Math.min(simulationIndex + 1, fullCoords.length));
    const remainingCoords = fullCoords.slice(simulationIndex);

    if (map.getSource('route-full')) {
      map.getSource('route-full').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: fullCoords }
      });
    }

    if (map.getSource('route-completed')) {
      map.getSource('route-completed').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: completedCoords }
      });
    }

    if (map.getSource('route-remaining')) {
      map.getSource('route-remaining').setData({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: remainingCoords }
      });
    }
  }, [activeWaypoints, simulationIndex]);

  // -------------------------------------------------------------
  // 4. PICKUP MARKER (SINGLE SOURCE OF TRUTH)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!pickupMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'cx-pickup-marker';
      el.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); cursor: pointer;">
          <div style="width: 32px; height: 32px; border-radius: 9999px; background: #2563eb; border: 2.5px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.6);">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
          </div>
          <div style="margin-top: 2px; background: #0f172a; color: #93c5fd; border: 1px solid #3b82f6; padding: 2px 6px; border-radius: 5px; font-size: 9px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.5);">
            PICKUP POINT
          </div>
        </div>
      `;

      const popup = new maplibregl.Popup({ offset: [0, -34], closeButton: false }).setHTML(`
        <div style="padding: 4px; font-family: sans-serif;">
          <strong style="color: #60a5fa; font-size: 11px;">PATIENT PICKUP POINT</strong>
          <p style="margin: 2px 0 0 0; color: #e2e8f0; font-size: 11px;">${pickupLocation.address || pickupLocation.name}</p>
          <small style="color: #94a3b8; font-family: monospace;">${pickupLocation.lat.toFixed(5)}, ${pickupLocation.lng.toFixed(5)}</small>
        </div>
      `);

      pickupMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([pickupLocation.lng, pickupLocation.lat])
        .setPopup(popup)
        .addTo(map);
    } else {
      pickupMarkerRef.current.setLngLat([pickupLocation.lng, pickupLocation.lat]);
    }
  }, [pickupLocation.lat, pickupLocation.lng, pickupLocation.address]);

  // -------------------------------------------------------------
  // 5. MOVING AMBULANCE MARKER
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!ambulanceMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'cx-ambulance-marker';
      el.innerHTML = `
        <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer;">
          <div style="position: absolute; width: 44px; height: 44px; border-radius: 9999px; background: rgba(239, 68, 68, 0.4); animation: ping 1.2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <div style="position: relative; width: 36px; height: 36px; border-radius: 9999px; background: #dc2626; border: 2.5px solid #ffffff; box-shadow: 0 4px 14px rgba(220, 38, 38, 0.8); display: flex; align-items: center; justify-content: center; color: white;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1 .4-1 1v9c0 .6.4 1 1 1h2"/>
              <circle cx="7" cy="17" r="2"/>
              <path d="M9 17h6"/>
              <circle cx="17" cy="17" r="2"/>
            </svg>
          </div>
          <div id="amb-speed-badge" style="margin-top: 3px; background: #0f172a; color: #f87171; border: 1px solid #dc2626; padding: 2px 6px; border-radius: 5px; font-size: 9.5px; font-weight: 800; white-space: nowrap; font-family: monospace; box-shadow: 0 2px 6px rgba(0,0,0,0.7);">
            ${selectedAmbulance?.id || 'AMB-101'} • ${currentSpeedKmh} KM/H
          </div>
        </div>
      `;

      ambulanceMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([currentCoords.lng, currentCoords.lat])
        .addTo(map);
    } else {
      ambulanceMarkerRef.current.setLngLat([currentCoords.lng, currentCoords.lat]);
      const badge = document.getElementById('amb-speed-badge');
      if (badge) {
        badge.innerText = `${selectedAmbulance?.id || 'AMB-101'} • ${currentSpeedKmh} KM/H`;
      }
    }
  }, [currentCoords.lat, currentCoords.lng, currentSpeedKmh, selectedAmbulance?.id]);

  // -------------------------------------------------------------
  // 6. HOSPITAL DESTINATION MARKER
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hospitalMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'cx-hospital-marker';
      el.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); cursor: pointer;">
          <div style="width: 34px; height: 34px; border-radius: 10px; background: #059669; border: 2.5px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; box-shadow: 0 4px 12px rgba(5, 150, 105, 0.7);">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M12 6v12M6 12h12"/>
            </svg>
          </div>
          <div style="margin-top: 2px; background: #064e3b; color: #6ee7b7; border: 1px solid #10b981; padding: 2px 6px; border-radius: 5px; font-size: 9.5px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.5);">
            TRAUMA BAY DESTINATION
          </div>
        </div>
      `;

      hospitalMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([hospitalPoint.lng, hospitalPoint.lat])
        .addTo(map);
    } else {
      hospitalMarkerRef.current.setLngLat([hospitalPoint.lng, hospitalPoint.lat]);
    }
  }, [hospitalPoint.lat, hospitalPoint.lng]);

  // -------------------------------------------------------------
  // 7. AVAILABLE AMBULANCE MARKERS (STAGE 1 ONLY)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous available markers
    availableMarkersRef.current.forEach(m => m.remove());
    availableMarkersRef.current = [];

    if (isPickupStage) {
      availableAmbulances
        .filter(a => a.id !== selectedAmbulance?.id)
        .forEach(amb => {
          const el = document.createElement('div');
          el.className = `cx-avail-amb-${amb.id}`;
          el.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer;">
              <div style="width: 28px; height: 28px; border-radius: 9999px; background: #0284c7; border: 2px solid #ffffff; box-shadow: 0 2px 8px rgba(2, 132, 199, 0.6); display: flex; align-items: center; justify-content: center; color: white;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1 .4-1 1v9c0 .6.4 1 1 1h2"/>
                  <circle cx="7" cy="17" r="2"/>
                  <path d="M9 17h6"/>
                  <circle cx="17" cy="17" r="2"/>
                </svg>
              </div>
              <div style="margin-top: 2px; background: #0f172a; color: #38bdf8; border: 1px solid #0284c7; padding: 1px 5px; border-radius: 4px; font-size: 8.5px; font-weight: 800; white-space: nowrap;">
                ${amb.id} • AVAILABLE (DEMO)
              </div>
            </div>
          `;

          const m = new maplibregl.Marker({ element: el })
            .setLngLat([amb.lng, amb.lat])
            .addTo(map);

          availableMarkersRef.current.push(m);
        });
    }
  }, [isPickupStage, availableAmbulances, selectedAmbulance?.id]);

  // -------------------------------------------------------------
  // 8. CORRIDOR JUNCTION NODES (STAGE 2 ONLY)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous node markers
    nodeMarkersRef.current.forEach(m => m.remove());
    nodeMarkersRef.current = [];

    if (!isPickupStage && Array.isArray(nodes)) {
      nodes.forEach(node => {
        const el = document.createElement('div');
        const isAct = node.status === 'ACTIVE';
        const isPrep = node.status === 'PREPARING';
        const isNorm = node.status === 'NORMALIZED';
        const isPass = node.status === 'PASSED';
        const bgColor = isAct ? '#ef4444' : (isPrep ? '#f59e0b' : (isNorm || isPass ? '#10b981' : '#334155'));
        const pulse = isAct ? '<div style="position: absolute; inset: -6px; border-radius: 9999px; background: rgba(239,68,68,0.5); animation: ping 1s infinite;"></div>' : '';

        el.className = `cx-node-${node.id}`;
        el.innerHTML = `
          <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer;">
            ${pulse}
            <div style="position: relative; width: 26px; height: 26px; border-radius: 9999px; background: ${bgColor}; border: 2px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; font-weight: 900; font-size: 11px; box-shadow: 0 2px 8px rgba(0,0,0,0.6);">
              J${node.sequence}
            </div>
            <div style="margin-top: 3px; background: #0f172a; color: ${isAct ? '#f87171' : (isPrep ? '#fde047' : (isNorm || isPass ? '#34d399' : '#94a3b8'))}; border: 1px solid #334155; padding: 1px 5px; border-radius: 4px; font-size: 8px; font-weight: 800; white-space: nowrap;">
              J0${node.sequence} • ${node.status}
            </div>
          </div>
        `;

        const m = new maplibregl.Marker({ element: el })
          .setLngLat([node.location.lng, node.location.lat])
          .addTo(map);

        nodeMarkersRef.current.push(m);
      });
    }
  }, [isPickupStage, nodes]);

  const isArrived = tripStatus === 'ARRIVED_AT_HOSPITAL' || tripStatus === 'COMPLETED';

  return (
    <div style={{ height }} className="w-full relative overflow-hidden rounded-3xl border border-slate-800 shadow-2xl bg-slate-950 flex flex-col">
      
      {/* Clean Telemetry Header */}
      <div className="bg-slate-900/90 backdrop-blur-md px-4 py-2 border-b border-slate-800 flex items-center justify-between z-10 text-xs">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${!isArrived && tripStage === 'HOSPITAL_STAGE' && corridorStatus === 'ACTIVE' ? 'bg-red-500 animate-ping' : (isArrived ? 'bg-emerald-400' : 'bg-blue-400')}`} />
          <span className="font-mono font-bold text-slate-300">
            {tripStage === 'PICKUP_STAGE'
              ? (tripStatus === 'ARRIVED_AT_PICKUP' ? 'PICKUP REACHED • PATIENT BOARDING' : 'AMBULANCE EN ROUTE TO YOU • CORRIDOR STANDBY')
              : (isArrived ? 'DESTINATION REACHED • CORRIDOR RELEASED • SIGNALS NORMALIZED' : 'EMERGENCY CORRIDOR • GREEN WAVE ACTIVE')}
          </span>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Speed: <strong className="text-white">{isArrived ? 0 : currentSpeedKmh} km/h</strong>
        </div>
      </div>

      {/* Main MapLibre GL Canvas */}
      <div ref={mapContainerRef} className="flex-1 w-full h-full relative" />

      {/* Floating Corridor Status Key: Only displayed during Stage 2 corridor active transit */}
      {tripStage === 'HOSPITAL_STAGE' && !isArrived && (
        <div className="absolute top-12 right-4 z-[400] bg-slate-900/90 backdrop-blur-md border border-slate-700/80 p-2.5 rounded-2xl shadow-xl text-xs space-y-1.5 pointer-events-auto hidden sm:block">
          <div className="font-bold text-[10px] text-slate-400 tracking-wider uppercase mb-1 flex items-center justify-between gap-2">
            <span>Corridor Signals</span>
            <span className="font-mono text-emerald-400">GEOAPIFY V2X</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse"></span>
            <span className="text-slate-200 font-medium text-[11px]">Junction Active (Preempted Green)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
            <span className="text-slate-200 font-medium text-[11px]">Junction Preparing (Warning Lights)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
            <span className="text-slate-200 font-medium text-[11px]">Junction Passed (Normalized Cycle)</span>
          </div>
        </div>
      )}

    </div>
  );
};

export default MapContainer;
