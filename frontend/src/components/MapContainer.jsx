import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEmergency } from '../context/EmergencyContext';
import { configureMapLibreWorker, getMapLibreStyleUrl, getOsmFallbackStyle } from '../services/geoapifyService';
import { DEMO_CONFIG } from '../data/demoConfig';

export const MapContainer = ({ height = "100%", interactive = true, showHospitalMarkers = true, theme = "light" }) => {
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
    currentHeading,
    routeDeviation,
    isRouteDeviated,
    simulationIndex,
    tripStage,
    tripStatus,
    corridorStatus,
    activeWaypoints,
    routeError
  } = useEmergency();

  const [mapError, setMapError] = useState(null);
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const fallbackAppliedRef = useRef(false);

  // Marker references for efficient positional updates without re-renders
  const ambulanceMarkerRef = useRef(null);
  const pickupMarkerRef = useRef(null);
  const hospitalMarkerRef = useRef(null);
  const nearbyHospitalMarkersRef = useRef([]);
  const availableMarkersRef = useRef([]);
  const nodeMarkersRef = useRef([]);
  const latestWaypointsRef = useRef(activeWaypoints);
  const latestSimIndexRef = useRef(simulationIndex);
  latestWaypointsRef.current = activeWaypoints;
  latestSimIndexRef.current = simulationIndex;

  // Single Source of Truth (guaranteed finite LngLat coordinates)
  const rawPickup = activeTrip?.pickupLocation;
  const safePickupLat = Number.isFinite(Number(rawPickup?.lat)) ? Number(rawPickup.lat) : 18.5074;
  const safePickupLng = Number.isFinite(Number(rawPickup?.lng)) ? Number(rawPickup.lng) : 73.8065;
  const pickupLocation = {
    lat: safePickupLat,
    lng: safePickupLng,
    address: rawPickup?.address || DEMO_CONFIG.pickup.name,
    name: rawPickup?.name || DEMO_CONFIG.pickup.name
  };

  const rawHospLat = selectedHospital ? Number(selectedHospital.latitude ?? selectedHospital.lat ?? selectedHospital.location?.lat) : NaN;
  const rawHospLng = selectedHospital ? Number(selectedHospital.longitude ?? selectedHospital.lng ?? selectedHospital.location?.lng) : NaN;
  const hospitalPoint = Number.isFinite(rawHospLat) && Number.isFinite(rawHospLng)
    ? { lat: rawHospLat, lng: rawHospLng }
    : { lat: null, lng: null };

  const isPickupStage = tripStage === 'PICKUP_STAGE';

  // Helper to ensure route GeoJSON sources & layers exist (survives style fallbacks)
  const ensureRouteLayers = (map) => {
    if (!map || !map.isStyleLoaded()) return false;
    if (!map.getSource('route-full')) {
      map.addSource('route-full', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
      });
    }
    if (!map.getSource('route-completed')) {
      map.addSource('route-completed', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
      });
    }
    if (!map.getSource('route-remaining')) {
      map.addSource('route-remaining', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
      });
    }
    if (!map.getLayer('route-full-layer')) {
      map.addLayer({
        id: 'route-full-layer',
        type: 'line',
        source: 'route-full',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1e3a8a', 'line-width': 9, 'line-opacity': 0.8 }
      });
    }
    if (!map.getLayer('route-completed-layer')) {
      map.addLayer({
        id: 'route-completed-layer',
        type: 'line',
        source: 'route-completed',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#059669', 'line-width': 6, 'line-opacity': 0.95 }
      });
    }
    if (!map.getLayer('route-remaining-layer')) {
      map.addLayer({
        id: 'route-remaining-layer',
        type: 'line',
        source: 'route-remaining',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#2563eb', 'line-width': 6, 'line-opacity': 0.95 }
      });
    }
    return true;
  };

  const syncRouteGeoJson = (map, waypoints, simIdx) => {
    if (!map || !ensureRouteLayers(map)) return;
    const valid = (waypoints || []).filter(p => Number.isFinite(p?.lng) && Number.isFinite(p?.lat));
    const fullCoords = valid.map(p => [p.lng, p.lat]);
    const completedCoords = fullCoords.length >= 2
      ? fullCoords.slice(0, Math.min((simIdx || 0) + 1, fullCoords.length))
      : [];
    const remainingCoords = fullCoords.length >= 2
      ? fullCoords.slice(simIdx || 0)
      : [];

    map.getSource('route-full')?.setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: fullCoords }
    });
    map.getSource('route-completed')?.setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: completedCoords }
    });
    map.getSource('route-remaining')?.setData({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: remainingCoords }
    });
  };

  // -------------------------------------------------------------
  // 1. INITIALIZE MAPLIBRE GL JS
  // -------------------------------------------------------------
  useEffect(() => {
    if (!mapContainerRef.current) return;
    setMapError(null);
    fallbackAppliedRef.current = false;
    configureMapLibreWorker();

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

    const handleStyleLoad = () => {
      if (!mapRef.current) return;
      setMapError(null);
      syncRouteGeoJson(map, latestWaypointsRef.current, latestSimIndexRef.current);
    };

    map.on('style.load', handleStyleLoad);
    map.on('load', handleStyleLoad);

    map.on('error', (evt) => {
      const msg = evt?.error?.message || '';
      console.warn('[MapContainer] MapLibre error:', msg || evt);
      if (!fallbackAppliedRef.current && (msg.includes('style') || msg.includes('Failed to fetch') || msg.includes('401') || msg.includes('403') || evt?.sourceId === undefined)) {
        fallbackAppliedRef.current = true;
        try {
          map.setStyle(getOsmFallbackStyle());
          return;
        } catch (fallbackErr) {
          console.error('[MapContainer] OSM fallback style failed:', fallbackErr);
        }
      }
      if (msg.includes('Worker') || fallbackAppliedRef.current) {
        setMapError('Map tiles could not be loaded. Check internet connection or map provider key configuration.');
      }
    });

    mapRef.current = map;

    // Ensure canvas resizes cleanly across mobile & laptop layout changes
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current) mapRef.current.resize();
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.remove();
        pickupMarkerRef.current = null;
      }
      if (ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.remove();
        ambulanceMarkerRef.current = null;
      }
      if (hospitalMarkerRef.current) {
        hospitalMarkerRef.current.remove();
        hospitalMarkerRef.current = null;
      }
      nearbyHospitalMarkersRef.current.forEach(m => m.remove());
      nearbyHospitalMarkersRef.current = [];
      availableMarkersRef.current.forEach(m => m.remove());
      availableMarkersRef.current = [];
      nodeMarkersRef.current.forEach(m => m.remove());
      nodeMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // -------------------------------------------------------------
  // 2. CAMERA CENTERING & BOUNDS FITTING
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!Number.isFinite(pickupLocation?.lat) || !Number.isFinite(pickupLocation?.lng)) return;
    map.flyTo({
      center: [pickupLocation.lng, pickupLocation.lat],
      zoom: 14,
      essential: true,
      speed: 1.2
    });
  }, [pickupLocation.lat, pickupLocation.lng]);

  // Dynamic camera framing: fit bounds to encompass entire route, ambulance, and destination
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeWaypoints || activeWaypoints.length < 2) return;

    try {
      const bounds = new maplibregl.LngLatBounds();
      activeWaypoints.forEach(wp => {
        if (Number.isFinite(wp?.lng) && Number.isFinite(wp?.lat)) {
          bounds.extend([wp.lng, wp.lat]);
        }
      });
      if (Number.isFinite(pickupLocation?.lng) && Number.isFinite(pickupLocation?.lat)) {
        bounds.extend([pickupLocation.lng, pickupLocation.lat]);
      }
      if (Number.isFinite(currentCoords?.lng) && Number.isFinite(currentCoords?.lat)) {
        bounds.extend([currentCoords.lng, currentCoords.lat]);
      }

      map.fitBounds(bounds, {
        padding: { top: 60, bottom: 60, left: 60, right: 60 },
        maxZoom: 15.2,
        duration: 900
      });
    } catch (e) {
      console.warn('[MapContainer] fitBounds error:', e);
    }
  }, [tripStage, tripStatus === 'EN_ROUTE_TO_PICKUP', tripStatus === 'EN_ROUTE_TO_HOSPITAL', activeWaypoints]);

  // -------------------------------------------------------------
  // 3. UPDATE ROUTE LINES IN MAPLIBRE
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncRouteGeoJson(map, activeWaypoints, simulationIndex);
  }, [activeWaypoints, simulationIndex]);

  // -------------------------------------------------------------
  // 4. PICKUP MARKER (SINGLE SOURCE OF TRUTH: 📍)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pickupLocation?.lat || !pickupLocation?.lng) return;

    if (pickupMarkerRef.current) {
      pickupMarkerRef.current.remove();
      pickupMarkerRef.current = null;
    }

    const el = document.createElement('div');
    el.className = 'cx-pickup-marker';
    el.style.zIndex = '50';
    el.style.cursor = 'pointer';
    el.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); cursor: pointer; pointer-events: auto;">
        <div style="width: 38px; height: 38px; border-radius: 9999px; background: #2563eb; border: 2.5px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; box-shadow: 0 4px 14px rgba(37, 99, 235, 0.75);">
          <span style="font-size: 20px; line-height: 1;">📍</span>
        </div>
        <div style="margin-top: 3px; background: #1e3a8a; color: #ffffff; border: 1.5px solid #60a5fa; padding: 2px 7px; border-radius: 6px; font-size: 9.5px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,0.35);">
          PATIENT PICKUP
        </div>
      </div>
    `;

    const popup = new maplibregl.Popup({ offset: [0, -38], closeButton: false }).setHTML(`
      <div style="padding: 4px; font-family: sans-serif;">
        <strong style="color: #2563eb; font-size: 11.5px;">📍 PATIENT PICKUP LOCATION</strong>
        <p style="margin: 2px 0 0 0; color: #1e293b; font-size: 11px;">${pickupLocation.address || pickupLocation.name}</p>
        <small style="color: #64748b; font-family: monospace;">${pickupLocation.lat.toFixed(5)}, ${pickupLocation.lng.toFixed(5)}</small>
      </div>
    `);

    pickupMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([pickupLocation.lng, pickupLocation.lat])
      .setPopup(popup)
      .addTo(map);

    return () => {
      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.remove();
        pickupMarkerRef.current = null;
      }
    };
  }, [pickupLocation.lat, pickupLocation.lng, pickupLocation.address]);

  // -------------------------------------------------------------
  // 5. MOVING AMBULANCE MARKER (🚑)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!Number.isFinite(Number(currentCoords?.lat)) || !Number.isFinite(Number(currentCoords?.lng))) {
      if (ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.remove();
        ambulanceMarkerRef.current = null;
      }
      return;
    }

    if (!ambulanceMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'cx-ambulance-marker';
      el.style.zIndex = '60';
      el.style.cursor = 'pointer';
      el.innerHTML = `
        <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer; pointer-events: auto;">
          <div style="position: absolute; width: 48px; height: 48px; border-radius: 9999px; background: rgba(220, 38, 38, 0.4); animation: ping 1.2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <div id="amb-icon-wrapper" style="position: relative; width: 42px; height: 42px; border-radius: 9999px; background: #dc2626; border: 2.5px solid #ffffff; box-shadow: 0 4px 16px rgba(220, 38, 38, 0.9); display: flex; align-items: center; justify-content: center; color: white; transition: transform 0.3s ease;">
            <span style="font-size: 22px; line-height: 1;">🚑</span>
          </div>
          <div id="amb-speed-badge" style="margin-top: 3px; background: #111827; color: #fca5a5; border: 1.5px solid #ef4444; padding: 2px 7px; border-radius: 6px; font-size: 10px; font-weight: 800; white-space: nowrap; font-family: monospace; box-shadow: 0 2px 8px rgba(0,0,0,0.45);">
            ${selectedAmbulance?.id || 'AMB'} • ${currentSpeedKmh} KM/H
          </div>
        </div>
      `;

      ambulanceMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([currentCoords.lng, currentCoords.lat])
        .addTo(map);
    } else {
      ambulanceMarkerRef.current.setLngLat([currentCoords.lng, currentCoords.lat]);
      const markerEl = ambulanceMarkerRef.current.getElement();
      const badge = markerEl?.querySelector('#amb-speed-badge');
      if (badge) {
        badge.innerText = `${selectedAmbulance?.id || 'AMB'} • ${currentSpeedKmh} KM/H`;
      }
      const iconWrap = markerEl?.querySelector('#amb-icon-wrapper');
      if (iconWrap && currentHeading > 0) {
        iconWrap.style.transform = `rotate(${currentHeading}deg)`;
      }
    }
  }, [currentCoords.lat, currentCoords.lng, currentSpeedKmh, currentHeading, selectedAmbulance?.id]);

  // -------------------------------------------------------------
  // 6. HOSPITAL DESTINATION MARKER (🏥)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!hospitalPoint?.lat || !hospitalPoint?.lng) {
      if (hospitalMarkerRef.current) {
        hospitalMarkerRef.current.remove();
        hospitalMarkerRef.current = null;
      }
      return;
    }

    if (hospitalMarkerRef.current) {
      hospitalMarkerRef.current.remove();
      hospitalMarkerRef.current = null;
    }

    const el = document.createElement('div');
    el.className = 'cx-hospital-marker';
    el.style.zIndex = '45';
    el.style.cursor = 'pointer';
    el.innerHTML = `
      <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); cursor: pointer; pointer-events: auto;">
        <div style="width: 38px; height: 38px; border-radius: 12px; background: #059669; border: 2.5px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; box-shadow: 0 4px 14px rgba(5, 150, 105, 0.75);">
          <span style="font-size: 22px; line-height: 1;">🏥</span>
        </div>
        <div style="margin-top: 3px; background: #064e3b; color: #ffffff; border: 1.5px solid #34d399; padding: 2px 7px; border-radius: 6px; font-size: 9.5px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,0.35);">
          TRAUMA BAY
        </div>
      </div>
    `;

    hospitalMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([hospitalPoint.lng, hospitalPoint.lat])
      .addTo(map);

    return () => {
      if (hospitalMarkerRef.current) {
        hospitalMarkerRef.current.remove();
        hospitalMarkerRef.current = null;
      }
    };
  }, [hospitalPoint.lat, hospitalPoint.lng]);

  // -------------------------------------------------------------
  // 6B. NEARBY HOSPITAL MARKERS (ALL VERIFIED HOSPITALS)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    nearbyHospitalMarkersRef.current.forEach(m => m.remove());
    nearbyHospitalMarkersRef.current = [];

    if (showHospitalMarkers && Array.isArray(nearbyHospitals) && nearbyHospitals.length > 0) {
      nearbyHospitals
        .filter(h => h?.id !== selectedHospital?.id)
        .forEach(h => {
          const hLat = h?.latitude ?? h?.lat ?? h?.location?.lat;
          const hLng = h?.longitude ?? h?.lng ?? h?.location?.lng;
          if (!Number.isFinite(hLat) || !Number.isFinite(hLng)) return;

          const el = document.createElement('div');
          el.className = `cx-nearby-hosp-${h.id || 'item'}`;
          el.style.zIndex = '35';
          el.style.cursor = 'pointer';
          el.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer; pointer-events: auto;">
              <div style="width: 26px; height: 26px; border-radius: 8px; background: #0f766e; border: 2px solid #ffffff; display: flex; align-items: center; justify-content: center; color: white; font-size: 13px; box-shadow: 0 2px 8px rgba(15, 118, 110, 0.55);">
                🏥
              </div>
              <div style="margin-top: 2px; background: #0f172a; color: #99f6e4; border: 1px solid #0d9488; padding: 1px 5px; border-radius: 4px; font-size: 8.5px; font-weight: 700; white-space: nowrap; max-width: 120px; overflow: hidden; text-overflow: ellipsis;">
                ${h.shortTitle || h.name || 'Hospital'}
              </div>
            </div>
          `;

          const popup = new maplibregl.Popup({ offset: [0, -16], closeButton: false }).setHTML(`
            <div style="padding: 4px; font-family: sans-serif;">
              <strong style="color: #0f766e; font-size: 11px;">🏥 ${h.name || 'Hospital'}</strong>
              <p style="margin: 2px 0 0 0; color: #334155; font-size: 10px;">${h.address || ''}</p>
            </div>
          `);

          const m = new maplibregl.Marker({ element: el })
            .setLngLat([hLng, hLat])
            .setPopup(popup)
            .addTo(map);
          nearbyHospitalMarkersRef.current.push(m);
        });
    }

    return () => {
      nearbyHospitalMarkersRef.current.forEach(m => m.remove());
      nearbyHospitalMarkersRef.current = [];
    };
  }, [showHospitalMarkers, nearbyHospitals, selectedHospital?.id]);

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
          const aLat = Number(amb.lat ?? amb.latitude);
          const aLng = Number(amb.lng ?? amb.longitude);
          if (!Number.isFinite(aLat) || !Number.isFinite(aLng)) return;
          const el = document.createElement('div');
          el.className = `cx-avail-amb-${amb.id}`;
          el.style.zIndex = '30';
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
            .setLngLat([aLng, aLat])
            .addTo(map);

          availableMarkersRef.current.push(m);
        });
    }

    return () => {
      availableMarkersRef.current.forEach(m => m.remove());
      availableMarkersRef.current = [];
    };
  }, [isPickupStage, availableAmbulances, selectedAmbulance?.id]);

  // -------------------------------------------------------------
  // 8. CORRIDOR JUNCTION NODES (ACTIVE DURING BOTH PHASES 1 & 2)
  // -------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear previous node markers
    nodeMarkersRef.current.forEach(m => m.remove());
    nodeMarkersRef.current = [];

    if (Array.isArray(nodes) && nodes.length > 0) {
      nodes.forEach(node => {
        const nLat = Number(node?.latitude ?? node?.lat ?? node?.location?.lat);
        const nLng = Number(node?.longitude ?? node?.lng ?? node?.location?.lng);
        if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return;
        // Junction Traffic Light marker (🚦)
        const isAct = node.status === 'ACTIVE';
        const isPrep = node.status === 'PREPARING';
        const isNorm = node.status === 'NORMALIZED';
        const isPass = node.status === 'PASSED';

        // ACTIVE = Pulsing Red/Amber, PREPARING = Warning Amber, PASSED/NORMALIZED = Green
        const signalColor = isAct ? '#ef4444' : (isPrep ? '#f59e0b' : (isNorm || isPass ? '#10b981' : '#64748b'));
        const pulse = isAct ? '<div style="position: absolute; inset: -5px; border-radius: 9999px; background: rgba(239,68,68,0.5); animation: ping 1.2s infinite;"></div>' : '';

        const el = document.createElement('div');
        el.className = `cx-node-${node.id}`;
        el.style.zIndex = '40';
        el.style.cursor = 'pointer';
        el.innerHTML = `
          <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%); cursor: pointer; pointer-events: auto;">
            ${pulse}
            <div style="position: relative; width: 30px; height: 30px; border-radius: 9999px; background: #ffffff; border: 2.5px solid ${signalColor}; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.25);">
              <span style="font-size: 15px; line-height: 1;">🚦</span>
            </div>
            <div style="margin-top: 2px; background: #ffffff; color: ${signalColor}; border: 1.5px solid ${signalColor}; padding: 1.5px 5px; border-radius: 5px; font-size: 9px; font-weight: 800; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.15);">
              ${node.id || `J-0${node.sequence}`} • ${node.status}
            </div>
          </div>
        `;

        const m = new maplibregl.Marker({ element: el })
          .setLngLat([nLng, nLat])
          .addTo(map);

        nodeMarkersRef.current.push(m);
      });
    }

    return () => {
      nodeMarkersRef.current.forEach(m => m.remove());
      nodeMarkersRef.current = [];
    };
  }, [nodes]);

  const isArrived = tripStatus === 'ARRIVED_AT_HOSPITAL' || tripStatus === 'COMPLETED';

  return (
    <div
      style={{ height, minHeight: height === '100%' ? '380px' : undefined }}
      className="w-full relative overflow-hidden rounded-3xl border border-slate-200/80 shadow-xl bg-slate-50 flex flex-col"
    >
      
      {/* Clean Consumer Navigation Telemetry Header */}
      <div className="bg-white/95 backdrop-blur-md px-4 py-2.5 border-b border-slate-200 flex items-center justify-between z-10 text-xs shadow-sm">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${!isArrived && corridorStatus === 'ACTIVE' ? 'bg-red-500 animate-ping' : (isArrived ? 'bg-emerald-500' : 'bg-blue-600')}`} />
          <span className="font-sans font-bold text-slate-800 text-[12px]">
            {isArrived 
              ? 'DESTINATION REACHED • CORRIDOR MONITORING RELEASED' 
              : (tripStage === 'PICKUP_STAGE'
                  ? (tripStatus === 'ARRIVED_AT_PICKUP' ? 'PICKUP REACHED • PATIENT BOARDING' : 'CORRIDOR ACTIVE • EN ROUTE TO PICKUP')
                  : 'CORRIDOR ACTIVE • EN ROUTE TO HOSPITAL')}
          </span>
          {/* Smart-EVP Route Deviation Warning */}
          {isRouteDeviated ? (
            <span className="ml-2 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-300 font-mono font-bold text-[10px] flex items-center gap-1">
              ⚠️ ROUTE DEVIATION
            </span>
          ) : (
            <span className="hidden sm:inline-flex ml-2 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-semibold text-[10px]">
              ON ROUTE
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-600">
          {currentHeading > 0 && (
            <span className="hidden md:inline-block text-slate-500">
              HDG: <strong className="text-slate-800">{currentHeading}°</strong>
            </span>
          )}
          <span>
            Speed: <strong className="text-slate-900 font-black">{isArrived ? 0 : currentSpeedKmh} km/h</strong>
          </span>
        </div>
      </div>

      {/* Main MapLibre GL Canvas */}
      <div ref={mapContainerRef} className="flex-1 w-full h-full relative" style={{ minHeight: '340px' }} />

      {/* Explicit Map / Routing Error Banner (never silently fabricate) */}
      {(mapError || routeError) && (
        <div className="absolute bottom-3 left-3 right-3 z-[450] bg-red-950/90 text-red-100 border border-red-500/60 px-3 py-2 rounded-xl text-xs font-medium shadow-lg">
          {mapError || routeError}
        </div>
      )}

      {/* Floating Corridor Status Key: Displayed during both Phase 1 & Phase 2 active ambulance emergency transit */}
      {corridorStatus === 'ACTIVE' && !isArrived && (
        <div className="absolute top-14 right-4 z-[400] bg-white/95 backdrop-blur-md border border-slate-200/90 p-2.5 rounded-2xl shadow-xl text-xs space-y-1.5 pointer-events-auto hidden sm:block">
          <div className="font-bold text-[10px] text-slate-600 tracking-wider uppercase mb-1 flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
            <span>Corridor Status</span>
            <span className="font-mono text-emerald-600 font-bold">V2I SYNC</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse"></span>
            <span className="text-slate-800 font-medium text-[11px]">ACTIVE (Approaching &lt; 200m)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
            <span className="text-slate-800 font-medium text-[11px]">PREPARING (Upcoming)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
            <span className="text-slate-800 font-medium text-[11px]">PASSED / CLEARED</span>
          </div>
        </div>
      )}

    </div>
  );
};

export default MapContainer;
