import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { geoapifyService, hasGeoapifyKey } from '../services/geoapifyService';
import { hospitalService } from '../services/hospitalService';
import { corridorService } from '../services/corridorService';
import socketService from '../services/socketService';
import { getApiBaseUrl } from '../utils/apiBase';
import { DEMO_CONFIG } from '../data/demoConfig';
import { mockHospitals } from '../data/mockHospitals';
import { mockRouteNodes, mockEmergencyPathWaypoints } from '../data/mockRouteNodes';
import { mockDigitalBoards } from '../data/mockDigitalBoards';
import { mockTrips } from '../data/mockTrips';

const EmergencyContext = createContext();

/**
 * Generate 3 deterministic demo ambulances relative to the pickup location anywhere in India
 * AMB-101: ~1.2 km away, ~4 min
 * AMB-102: ~1.8 km away, ~6 min
 * AMB-103: ~2.4 km away, ~8 min
 */
export const generateDemoAmbulances = (pickupLat, pickupLng) => {
  const baseLat = pickupLat || DEMO_CONFIG.pickup.lat;
  const baseLng = pickupLng || DEMO_CONFIG.pickup.lng;

  return [
    {
      id: 'AMB-101',
      name: 'ALS Mobile ICU 101',
      type: 'ALS Mobile ICU',
      vehicleNumber: 'MH 12 AB 1011',
      driverName: 'Vikram Jadhav',
      driverPhone: '+91 98220 11011',
      driverRating: 4.9,
      distanceKm: 1.2,
      etaMinutes: 4,
      lat: +(baseLat + 0.0078).toFixed(6),
      lng: +(baseLng + 0.0068).toFixed(6),
      status: 'AVAILABLE',
      isDemoFleet: true,
      equipment: ['Cardiac Monitor', 'Transport Ventilator', 'Biphasic Defibrillator', 'Medical Oxygen']
    },
    {
      id: 'AMB-102',
      name: 'ALS Ambulance 102',
      type: 'ALS Ambulance',
      vehicleNumber: 'MH 12 QX 4521',
      driverName: 'Rajesh Shinde',
      driverPhone: '+91 98220 14892',
      driverRating: 4.8,
      distanceKm: 1.8,
      etaMinutes: 6,
      lat: +(baseLat - 0.0112).toFixed(6),
      lng: +(baseLng + 0.0098).toFixed(6),
      status: 'AVAILABLE',
      isDemoFleet: true,
      equipment: ['Emergency Ventilator', 'Automated External Defibrillator', 'Oxygen Cylinder']
    },
    {
      id: 'AMB-103',
      name: 'BLS Basic Life Support 103',
      type: 'Basic Life Support',
      vehicleNumber: 'MH 12 TR 8832',
      driverName: 'Amit Deshmukh',
      driverPhone: '+91 98220 33103',
      driverRating: 4.7,
      distanceKm: 2.4,
      etaMinutes: 8,
      lat: +(baseLat + 0.0152).toFixed(6),
      lng: +(baseLng - 0.0128).toFixed(6),
      status: 'AVAILABLE',
      isDemoFleet: true,
      equipment: ['Continuous Oxygen Support', 'Trauma First Aid Kit', 'Spine Board Stretcher']
    }
  ];
};

/**
 * Generate regionally anchored nearby hospitals relative to any location across India
 * Supports real city hospitals for Pune, Mumbai, Delhi, Bengaluru, Chennai, Hyderabad, and generic Indian metros.
 */
export const generateCityHospitals = (lat, lng, address = '') => {
  const addrLower = (address || '').toLowerCase();
  
  let cityHospNames = [
    { name: 'Apex Trauma & Emergency Care Center', type: 'Level 1 Trauma' },
    { name: 'Super Speciality Medical Institute', type: 'Cardiac & Neuro Emergency' },
    { name: 'City Civil Hospital Emergency Wing', type: 'General Emergency' },
    { name: 'Metro Critical Care Trauma Bay', type: 'Multi-Speciality Emergency' }
  ];

  if (addrLower.includes('delhi') || (lat > 28 && lat < 29 && lng > 76.8 && lng < 77.5)) {
    cityHospNames = [
      { name: 'AIIMS Apex Trauma Center', type: 'Level 1 Trauma Center' },
      { name: 'Safdarjung Hospital Emergency Bay', type: 'Emergency Resuscitation' },
      { name: 'Max Super Speciality Emergency', type: 'Cardiac & Neuro Trauma' },
      { name: 'Sir Ganga Ram Hospital Trauma Wing', type: 'Multi-Speciality Emergency' }
    ];
  } else if (addrLower.includes('mumbai') || addrLower.includes('bandra') || (lat > 18.8 && lat < 19.3 && lng > 72.7 && lng < 73.1)) {
    cityHospNames = [
      { name: 'Lilavati Hospital & Research Centre', type: 'Cardiac & Polytrauma Emergency' },
      { name: 'Hinduja Healthcare Emergency Bay', type: 'Multi-Speciality Trauma' },
      { name: 'Kokilaben Dhirubhai Ambani Hospital', type: 'Level 1 Trauma & ICU' },
      { name: 'Nanavati Super Speciality Emergency', type: 'Critical Care Resuscitation' }
    ];
  } else if (addrLower.includes('bengaluru') || addrLower.includes('bangalore') || addrLower.includes('indiranagar') || (lat > 12.8 && lat < 13.2 && lng > 77.4 && lng < 77.8)) {
    cityHospNames = [
      { name: 'Manipal Hospital Emergency Department', type: 'Comprehensive Trauma Bay' },
      { name: 'Apollo Hospitals Emergency Care', type: 'Cardiac Resuscitation Center' },
      { name: 'Fortis Hospital Critical Care Wing', type: 'Level 1 Emergency Center' },
      { name: 'St. John’s Medical College Hospital', type: 'Trauma & Emergency Services' }
    ];
  } else if (addrLower.includes('chennai') || addrLower.includes('t nagar') || (lat > 12.9 && lat < 13.3 && lng > 80.1 && lng < 80.4)) {
    cityHospNames = [
      { name: 'Apollo Hospitals Greams Road Emergency', type: 'State Trauma Center' },
      { name: 'Kauvery Hospital Emergency Bay', type: 'Cardio-Pulmonary Trauma' },
      { name: 'Fortis Malar Emergency Department', type: 'Advanced Critical Care' },
      { name: 'MIOT International Trauma Center', type: 'Polytrauma & Emergency Wing' }
    ];
  } else if (addrLower.includes('hyderabad') || addrLower.includes('hitec') || (lat > 17.2 && lat < 17.6 && lng > 78.2 && lng < 78.6)) {
    cityHospNames = [
      { name: 'Apollo Health City Jubilee Hills', type: 'Level 1 Trauma Center' },
      { name: 'Yashoda Hospitals Emergency Wing', type: 'Critical Care & Resuscitation' },
      { name: 'Care Hospitals Hi-tech City Emergency', type: 'Cardiac & Neuro Trauma' },
      { name: 'KIMS Hospitals Emergency Bay', type: 'Polytrauma Center' }
    ];
  } else if (addrLower.includes('pune') || addrLower.includes('karvenagar') || addrLower.includes('kothrud') || (lat > 18.4 && lat < 18.7 && lng > 73.7 && lng < 74.0)) {
    cityHospNames = [
      { name: 'Deenanath Mangeshkar Hospital & Research Center', type: 'Advanced Trauma Bay' },
      { name: 'Sahyadri Super Speciality Hospital', type: 'Cardiac & Neuro Trauma' },
      { name: 'Ruby Hall Clinic Emergency Care', type: 'Multi-Speciality Critical Care' },
      { name: 'Poona Hospital & Research Centre', type: 'General Emergency Wing' }
    ];
  }

  const offsets = [
    { dLat: 0.0142, dLng: 0.0124, dist: 2.1, eta: 5 },
    { dLat: -0.0175, dLng: 0.0162, dist: 2.8, eta: 6 },
    { dLat: 0.0221, dLng: -0.0185, dist: 3.5, eta: 8 },
    { dLat: -0.0212, dLng: -0.0224, dist: 4.2, eta: 9 }
  ];

  return cityHospNames.map((item, idx) => {
    const off = offsets[idx % offsets.length];
    const hLat = +(lat + off.dLat).toFixed(6);
    const hLng = +(lng + off.dLng).toFixed(6);
    return {
      id: `HOSP-REG-${idx + 1}-${hLat}-${hLng}`,
      name: item.name,
      address: `${item.name}, ${address.split(',')[0] || 'District'}, India`,
      shortTitle: item.name.split(' ')[0] + ' ' + (item.name.split(' ')[1] || 'Hospital'),
      latitude: hLat,
      longitude: hLng,
      lat: hLat,
      lng: hLng,
      distanceKm: off.dist,
      etaMinutes: off.eta,
      specialty: item.type,
      emergencyContact: '+91 112',
      source: 'REGIONAL_TRAUMA_NETWORK'
    };
  });
};

/**
 * Generate smooth path coordinates between two locations with realistic curvature
 */
const generateInterpolatedWaypoints = (start, end, count = 22) => {
  if (!start || !end) return [];
  const sLat = start.lat ?? start.latitude;
  const sLng = start.lng ?? start.longitude;
  const eLat = end.lat ?? end.latitude;
  const eLng = end.lng ?? end.longitude;

  const points = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    // Slight sinusoidal lateral curve for road network feel
    const bend = Math.sin(t * Math.PI) * 0.0016;
    points.push({
      lat: +(sLat + (eLat - sLat) * t + bend).toFixed(6),
      lng: +(sLng + (eLng - sLng) * t + bend * 0.7).toFixed(6)
    });
  }
  return points;
};

// Haversine distance calculator
const calculateDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export const EmergencyProvider = ({ children }) => {
  const API_BASE = getApiBaseUrl();

  // Authentication State: Session-persisted JWT + Actor
  const [authToken, setAuthToken] = useState(() => sessionStorage.getItem('corridorx_token') || null);
  const [authActor, setAuthActor] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('corridorx_actor') || 'null');
    } catch {
      return null;
    }
  });

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return Boolean(sessionStorage.getItem('corridorx_token') && sessionStorage.getItem('corridorx_auth'));
  });

  // Prototype 1 Roles: 'REQUESTER' | 'DRIVER' | 'V2V_DEVICE' | 'V2I_DEVICE'
  const [currentUserRole, setCurrentUserRole] = useState(() => {
    const raw = sessionStorage.getItem('corridorx_role') || 'REQUESTER';
    if (raw === 'CUSTOMER') return 'REQUESTER';
    if (raw === 'AMBULANCE') return 'DRIVER';
    return raw;
  });

  // User Profile
  const [userName, setUserName] = useState(() => sessionStorage.getItem('corridorx_user_name') || DEMO_CONFIG.patient.name);
  const [userPhone, setUserPhone] = useState(() => sessionStorage.getItem('corridorx_user_phone') || DEMO_CONFIG.patient.phone);

  // Driver state
  const [driverDutyStatus, setDriverDutyStatus] = useState('ONLINE');
  const [activeDriver, setActiveDriver] = useState(() => {
    const savedActor = (() => {
      try {
        return JSON.parse(sessionStorage.getItem('corridorx_actor') || 'null');
      } catch {
        return null;
      }
    })();
    if (savedActor && savedActor.role === 'DRIVER') {
      return {
        id: savedActor.ambulanceId || 'AMB-101',
        name: savedActor.name || 'Vikram Jadhav',
        phone: savedActor.phone || '+91 98220 11011',
        vehicleNumber: savedActor.ambulance?.vehicle_number || 'MH 12 AB 1011',
        rating: 4.9,
        agency: 'CorridorX Emergency Medical Fleet'
      };
    }
    return {
      id: 'AMB-101',
      name: 'Vikram Jadhav',
      phone: '+91 98220 11011',
      vehicleNumber: 'MH 12 AB 1011',
      rating: 4.9,
      agency: 'CorridorX Emergency Medical Fleet'
    };
  });

  // Real Device GPS (optional browser capability)
  const liveLocation = useLiveLocation({ enabled: true, highAccuracy: true });

  // -------------------------------------------------------------
  // TWO-STAGE TRIP STATE & LIFECYCLE
  // -------------------------------------------------------------
  // tripStage: 'PICKUP_STAGE' (Ambulance -> Pickup) | 'HOSPITAL_STAGE' (Pickup -> Hospital)
  const [tripStage, setTripStage] = useState('PICKUP_STAGE');

  // Explicit lifecycle states:
  // 'AVAILABLE' -> 'ASSIGNED' -> 'EN_ROUTE_TO_PICKUP' -> 'ARRIVED_AT_PICKUP' -> 'PATIENT_ONBOARD' -> 'EN_ROUTE_TO_HOSPITAL' -> 'ARRIVED_AT_HOSPITAL' (COMPLETED)
  const [tripStatus, setTripStatus] = useState('AVAILABLE');
  const [tripId, setTripId] = useState('TRIP-CX-8841');

  // Corridor Status: 'STANDBY' | 'AWAITING_PICKUP' | 'PREPARING' | 'ACTIVE' | 'RELEASED'
  const [corridorStatus, setCorridorStatus] = useState('STANDBY');

  // 1. Pickup Location
  const [pickup, setPickup] = useState({
    name: DEMO_CONFIG.pickup.name,
    address: DEMO_CONFIG.pickup.address,
    lat: DEMO_CONFIG.pickup.lat,
    lng: DEMO_CONFIG.pickup.lng,
    shortTitle: DEMO_CONFIG.pickup.shortTitle,
    source: 'DEFAULT_DEMO'
  });

  // 2. Hospital & Error States (Geoapify Integration - Section 6, 7 & 22)
  const [selectedHospital, setSelectedHospital] = useState(mockHospitals[0]);
  const [nearbyHospitals, setNearbyHospitals] = useState(mockHospitals);
  const [hospitalSelectionDeferred, setHospitalSelectionDeferred] = useState(false);
  const [isSearchingHospitals, setIsSearchingHospitals] = useState(false);
  const [locationError, setLocationError] = useState(null);
  const [hospitalError, setHospitalError] = useState(null);
  const [routeError, setRouteError] = useState(null);

  // 3. Demo Ambulances (3 relative units)
  const initialAmbulances = generateDemoAmbulances(DEMO_CONFIG.pickup.lat, DEMO_CONFIG.pickup.lng);
  const [availableAmbulances, setAvailableAmbulances] = useState(initialAmbulances);
  const [selectedAmbulance, setSelectedAmbulance] = useState(initialAmbulances[0]);

  // 4. Routes and Waypoints (populated from Geoapify / OSRM real road geometry)
  // Stage 1 Route: Ambulance -> Pickup
  const [pickupWaypoints, setPickupWaypoints] = useState([]);
  const [distanceToPickupTotal, setDistanceToPickupTotal] = useState(null);
  const [etaToPickupTotal, setEtaToPickupTotal] = useState(null);

  // Stage 2 Route: Pickup -> Hospital
  const [hospitalWaypoints, setHospitalWaypoints] = useState([]);
  const [distanceToHospitalTotal, setDistanceToHospitalTotal] = useState(null);
  const [etaToHospitalTotal, setEtaToHospitalTotal] = useState(null);

  // Active Waypoints currently driving (switches between pickupWaypoints and hospitalWaypoints)
  const [activeWaypoints, setActiveWaypoints] = useState([]);
  const [nodes, setNodes] = useState([]);
  const [boards, setBoards] = useState(mockDigitalBoards);

  // 5. Simulation & Telemetry State
  const [simulationIndex, setSimulationIndex] = useState(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationSpeedMultiplier, setSimulationSpeedMultiplier] = useState(1);
  const [currentSpeedKmh, setCurrentSpeedKmh] = useState(0);

  const simulationTimerRef = useRef(null);
  const nodesRef = useRef(nodes);
  const activeWaypointsRef = useRef(activeWaypoints);
  const tripStageRef = useRef(tripStage);
  const currentSpeedKmhRef = useRef(currentSpeedKmh);
  nodesRef.current = nodes;
  activeWaypointsRef.current = activeWaypoints;
  tripStageRef.current = tripStage;
  currentSpeedKmhRef.current = currentSpeedKmh;

  // -------------------------------------------------------------
  // SEPARATE & STRICT ETA / DISTANCE METRICS (Section 14)
  // -------------------------------------------------------------
  const isEnRouteToPickup = tripStatus === 'EN_ROUTE_TO_PICKUP';
  const isArrivedAtPickup = tripStatus === 'ARRIVED_AT_PICKUP' || tripStatus === 'PATIENT_ONBOARD';
  const isEnRouteToHospital = tripStatus === 'EN_ROUTE_TO_HOSPITAL';
  const isArrivedAtHospital = tripStatus === 'ARRIVED_AT_HOSPITAL' || tripStatus === 'COMPLETED' || tripStatus === 'ARRIVED';

  // Distance & ETA to Pickup
  const pickupTotalWps = pickupWaypoints.length;
  const pickupProgress = (tripStage === 'PICKUP_STAGE' && pickupTotalWps > 1) 
    ? Math.min(1, simulationIndex / (pickupTotalWps - 1)) 
    : (isArrivedAtPickup || tripStage === 'HOSPITAL_STAGE' ? 1 : 0);

  const distanceToPickup = (isArrivedAtPickup || tripStage === 'HOSPITAL_STAGE')
    ? 0
    : (distanceToPickupTotal === null
        ? '--'
        : Math.max(0.1, +((distanceToPickupTotal * (1 - pickupProgress)).toFixed(1))));

  const etaToPickup = (isArrivedAtPickup || tripStage === 'HOSPITAL_STAGE')
    ? 0
    : (etaToPickupTotal === null
        ? '--'
        : Math.max(1, Math.round(etaToPickupTotal * (1 - pickupProgress))));

  // Distance & ETA to Hospital
  const hospitalTotalWps = hospitalWaypoints.length;
  const hospitalProgress = (tripStage === 'HOSPITAL_STAGE' && hospitalTotalWps > 1)
    ? Math.min(1, simulationIndex / (hospitalTotalWps - 1))
    : (isArrivedAtHospital ? 1 : 0);

  const distanceToHospital = isArrivedAtHospital
    ? 0
    : (distanceToHospitalTotal === null
        ? '--'
        : (tripStage === 'HOSPITAL_STAGE'
            ? Math.max(0.1, +((distanceToHospitalTotal * (1 - hospitalProgress)).toFixed(1)))
            : distanceToHospitalTotal));

  const etaToHospital = isArrivedAtHospital
    ? 0
    : (etaToHospitalTotal === null
        ? '--'
        : (tripStage === 'HOSPITAL_STAGE'
            ? Math.max(1, Math.round(etaToHospitalTotal * (1 - hospitalProgress)))
            : etaToHospitalTotal));

  // Backward-compatible unified values that contextually point to current stage (Zeroed on arrival)
  const distanceRemainingKm = isArrivedAtHospital ? 0 : (tripStage === 'PICKUP_STAGE' ? distanceToPickup : distanceToHospital);
  const etaMinutes = isArrivedAtHospital ? 0 : (tripStage === 'PICKUP_STAGE' ? etaToPickup : etaToHospital);
  const etaSeconds = isArrivedAtHospital || typeof etaMinutes !== 'number' ? 0 : etaMinutes * 60;

  // Single Source of Truth Pickup Location representation
  const pickupLocation = {
    lat: pickup.lat,
    lng: pickup.lng,
    address: pickup.address || pickup.name,
    name: pickup.name || pickup.address,
    shortTitle: pickup.shortTitle || (pickup.address || pickup.name).split(',')[0],
    source: pickup.source
  };

  // Current moving ambulance position
  const currentCoords = (() => {
    if (tripStage === 'PICKUP_STAGE') {
      if (isArrivedAtPickup || simulationIndex >= pickupWaypoints.length - 1) {
        return { lat: pickupLocation.lat, lng: pickupLocation.lng };
      }
      return pickupWaypoints[simulationIndex] || { lat: selectedAmbulance.lat, lng: selectedAmbulance.lng };
    } else {
      const hospLat = selectedHospital.latitude || selectedHospital.lat || 18.5020;
      const hospLng = selectedHospital.longitude || selectedHospital.lng || 73.8290;
      if (isArrivedAtHospital || simulationIndex >= hospitalWaypoints.length - 1) {
        return { lat: hospLat, lng: hospLng };
      }
      return hospitalWaypoints[simulationIndex] || { lat: pickupLocation.lat, lng: pickupLocation.lng };
    }
  })();

  // Active Map Center: Centered directly on single source of truth pickup
  const activeCenter = { lat: pickupLocation.lat, lng: pickupLocation.lng };

  // -------------------------------------------------------------
  // ROUTE CALCULATIONS FOR BOTH STAGES (STRICT ZERO-DRIFT ENDPOINTS)
  // -------------------------------------------------------------
  
  // Calculate Route 1: Ambulance -> Pickup (real road geometry via Geoapify / OSRM)
  const calculateRouteToPickup = async (amb, pickupLoc) => {
    if (!amb || !pickupLoc) return null;
    setRouteError(null);
    const origin = { lat: amb.lat, lng: amb.lng };
    const destination = { lat: pickupLoc.lat, lng: pickupLoc.lng };

    try {
      const routeData = await geoapifyService.computeRoadRoute(origin, destination);
      if (routeData && routeData.pathPoints && routeData.pathPoints.length >= 2) {
        setDistanceToPickupTotal(routeData.distanceKm);
        setEtaToPickupTotal(routeData.etaMinutes);
        setPickupWaypoints(routeData.pathPoints);
        const dynPickupNodes = corridorService.generateCorridorNodesFromRoute(
          routeData.pathPoints,
          pickupLoc.shortTitle || pickupLoc.name || 'Patient Pickup',
          1
        );
        if (tripStageRef.current === 'PICKUP_STAGE') {
          activeWaypointsRef.current = routeData.pathPoints;
          nodesRef.current = dynPickupNodes;
          setActiveWaypoints(routeData.pathPoints);
          setNodes(dynPickupNodes);
        }
        return routeData.pathPoints;
      }
    } catch (err) {
      console.warn('[EmergencyContext] Pickup road route error:', err);
      setRouteError(`Route/ETA unavailable for pickup leg: ${err.message || 'Routing provider unreachable'}`);
    }

    // Do not invent straight/curved line if real road routing fails
    setPickupWaypoints([]);
    setDistanceToPickupTotal(null);
    setEtaToPickupTotal(null);
    if (tripStageRef.current === 'PICKUP_STAGE') {
      activeWaypointsRef.current = [];
      nodesRef.current = [];
      setActiveWaypoints([]);
      setNodes([]);
    }
    return null;
  };

  // Calculate Route 2: Pickup -> Hospital (real road geometry via Geoapify / OSRM)
  const calculateRouteToHospital = async (pickupLoc, hosp) => {
    if (!pickupLoc?.lat || !pickupLoc?.lng || !hosp) return null;
    const hospLat = hosp.latitude ?? hosp.lat ?? hosp.location?.lat ?? 18.5020;
    const hospLng = hosp.longitude ?? hosp.lng ?? hosp.location?.lng ?? 73.8290;
    setRouteError(null);

    try {
      const routeData = await geoapifyService.computeRoadRoute(
        { lat: pickupLoc.lat, lng: pickupLoc.lng },
        { lat: hospLat, lng: hospLng }
      );

      if (routeData && routeData.pathPoints && routeData.pathPoints.length >= 2) {
        setDistanceToHospitalTotal(routeData.distanceKm);
        setEtaToHospitalTotal(routeData.etaMinutes);
        setHospitalWaypoints(routeData.pathPoints);
        const dynHospitalNodes = corridorService.generateCorridorNodesFromRoute(
          routeData.pathPoints,
          hosp.name || 'Hospital Trauma Bay',
          2
        );
        if (tripStageRef.current === 'HOSPITAL_STAGE') {
          nodesRef.current = dynHospitalNodes;
          activeWaypointsRef.current = routeData.pathPoints;
          setNodes(dynHospitalNodes);
          setActiveWaypoints(routeData.pathPoints);
        }
        return routeData.pathPoints;
      }
    } catch (err) {
      console.warn('[EmergencyContext] Hospital road route error:', err);
      setRouteError(`Route/ETA unavailable for hospital leg: ${err.message || 'Routing provider unreachable'}`);
    }

    // Do not invent straight/curved line if real road routing fails
    setHospitalWaypoints([]);
    setDistanceToHospitalTotal(null);
    setEtaToHospitalTotal(null);
    if (tripStageRef.current === 'HOSPITAL_STAGE') {
      nodesRef.current = [];
      activeWaypointsRef.current = [];
      setNodes([]);
      setActiveWaypoints([]);
    }
    return null;
  };

  // Hospital search helper (clearing stale hospitals immediately)
  const fetchNearbyHospitals = async (lat, lng, address = '') => {
    setIsSearchingHospitals(true);
    setHospitalError(null);
    // SECTION 7: Clear previous hospitals immediately! Never retain hospitals from previous location
    setNearbyHospitals([]);
    setSelectedHospital(null);

    try {
      if (hasGeoapifyKey()) {
        const hospitals = await geoapifyService.searchNearbyHospitals(lat, lng, 12000);
        if (hospitals && hospitals.length > 0) {
          setNearbyHospitals(hospitals);
          setSelectedHospital(hospitals[0]);
          setIsSearchingHospitals(false);
          return hospitals[0];
        }
      }
    } catch (err) {
      console.warn('[EmergencyContext] Geoapify hospital search failed:', err);
      setHospitalError(`HOSPITAL SEARCH FAILED: ${err.message || 'Could not find hospitals'}`);
    }

    // Dynamic city-anchored regional trauma centers around the exact pickup location
    const localHospitals = generateCityHospitals(lat, lng, address);
    setNearbyHospitals(localHospitals);
    setSelectedHospital(localHospitals[0]);
    setIsSearchingHospitals(false);
    return localHospitals[0];
  };

  // -------------------------------------------------------------
  // SET LOCATION HANDLER (Search or GPS) - SINGLE SOURCE OF TRUTH
  // -------------------------------------------------------------
  const setCustomLocation = async (loc) => {
    if (!loc) return;
    const lat = +(loc.lat ?? loc.latitude ?? DEMO_CONFIG.pickup.lat);
    const lng = +(loc.lng ?? loc.longitude ?? DEMO_CONFIG.pickup.lng);
    const address = loc.formattedAddress || loc.address || loc.name || DEMO_CONFIG.pickup.name;
    const shortTitle = loc.shortTitle || loc.name || address.split(',')[0];

    const newPickup = {
      name: address,
      address,
      lat,
      lng,
      shortTitle,
      source: loc.source || 'USER_SEARCH'
    };
    setPickup(newPickup);
    setLocationError(null);

    // Stop existing simulation and reset state to Stage 1 Standby
    setIsSimulating(false);
    clearInterval(simulationTimerRef.current);
    setSimulationIndex(0);
    setCurrentSpeedKmh(0);
    setTripStage('PICKUP_STAGE');
    setTripStatus('AVAILABLE');
    setCorridorStatus('STANDBY');

    // 1. Generate 3 relative demo ambulances around this exact new pickup location
    const newAmbulances = generateDemoAmbulances(lat, lng);
    setAvailableAmbulances(newAmbulances);
    setSelectedAmbulance(newAmbulances[0]);

    // 2. Fetch or recalculate nearby hospitals for this location (immediate cache clear)
    const targetHosp = await fetchNearbyHospitals(lat, lng, address);

    // 3. Compute both routes for the new pickup location (exact zero drift)
    await calculateRouteToPickup(newAmbulances[0], newPickup);
    if (targetHosp) {
      await calculateRouteToHospital(newPickup, targetHosp);
    }
  };

  const retryHospitalSearch = () => {
    fetchNearbyHospitals(pickup.lat, pickup.lng, pickup.address || pickup.name);
  };

  const retryRouteCalculation = () => {
    setRouteError(null);
    calculateRouteToPickup(selectedAmbulance, pickup);
    if (selectedHospital) {
      calculateRouteToHospital(pickup, selectedHospital);
    }
  };

  // -------------------------------------------------------------
  // CORRIDOR STATE MACHINE FOR STAGE 2 (SMART-EVP ADAPTED)
  // States: UPCOMING -> PREPARING -> ACTIVE -> PASSED -> NORMALIZED
  // -------------------------------------------------------------
  // CORRIDOR STATE MACHINE (SMART-EVP ADAPTIVE JUNCTION ALGORITHM)
  // Evaluates Approach Bearing, Distance, Heading & ETA
  // -------------------------------------------------------------
  // -------------------------------------------------------------
  // CORRIDOR STATE MACHINE (SMART-EVP ADAPTIVE JUNCTION ALGORITHM)
  // Operates during BOTH Phase 1 (Ambulance -> Pickup) & Phase 2 (Pickup -> Hospital)
  // -------------------------------------------------------------
  const updateCorridorStateForPosition = (
    currIndex,
    arrivedFlag = false,
    targetNodes = null,
    targetWaypoints = null,
    targetStage = null
  ) => {
    const effectiveWaypoints = targetWaypoints || activeWaypointsRef.current;
    const currentNodes = targetNodes || nodesRef.current;
    const effectiveStage = targetStage || tripStageRef.current;
    if (!effectiveWaypoints || effectiveWaypoints.length === 0 || !currentNodes || currentNodes.length === 0) return;

    if (arrivedFlag && effectiveStage === 'HOSPITAL_STAGE') {
      // Reached final hospital trauma bay!
      setCorridorStatus('RELEASED');
      setCurrentSpeedKmh(0);
      const allNormalized = currentNodes.map(node => ({
        ...node,
        status: 'NORMALIZED',
        distanceFromAmbulance: 0,
        etaSeconds: 0
      }));
      nodesRef.current = allNormalized;
      setNodes(allNormalized);
      setBoards(prev => prev.map(b => ({ ...b, status: 'NORMALIZED' })));
      return;
    }

    if (arrivedFlag && effectiveStage === 'PICKUP_STAGE') {
      // Reached pickup location: do NOT release corridor, junctions normalize as passed
      setCorridorStatus('ACTIVE');
      setCurrentSpeedKmh(0);
      const ambPos = effectiveWaypoints[currIndex] || pickupLocation;
      const prevWp = effectiveWaypoints[Math.max(0, currIndex - 1)] || ambPos;
      const arrivalHeading = corridorService.calculateBearing(prevWp.lat, prevWp.lng, ambPos.lat, ambPos.lng);
      const ambulanceTelemetry = {
        lat: ambPos.lat,
        lng: ambPos.lng,
        speedKmh: 0,
        heading: arrivalHeading,
        currentIndex: currIndex,
        isArrivedAtHospital: false
      };
      const updatedNodes = corridorService.evaluateJunctionStates(currentNodes, ambulanceTelemetry, effectiveWaypoints);
      nodesRef.current = updatedNodes;
      setNodes(updatedNodes);
      return;
    }

    // Active moving emergency corridor
    setCorridorStatus('ACTIVE');
    const ambPos = effectiveWaypoints[currIndex];
    if (!ambPos) return;

    // Calculate heading from current to next waypoint
    const nextWp = effectiveWaypoints[Math.min(currIndex + 1, effectiveWaypoints.length - 1)];
    const currentHeading = corridorService.calculateBearing(ambPos.lat, ambPos.lng, nextWp.lat, nextWp.lng);

    const ambulanceTelemetry = {
      lat: ambPos.lat,
      lng: ambPos.lng,
      speedKmh: currentSpeedKmhRef.current || (effectiveStage === 'PICKUP_STAGE' ? 44 : 50),
      heading: currentHeading,
      currentIndex: currIndex,
      isArrivedAtHospital: false
    };

    // Use Smart-EVP Adaptive Junction Algorithm against current active route
    const updatedNodes = corridorService.evaluateJunctionStates(currentNodes, ambulanceTelemetry, effectiveWaypoints);
    nodesRef.current = updatedNodes;
    setNodes(updatedNodes);

    setBoards(prev => prev.map(board => {
      const matching = updatedNodes.find(n => n.id === board.nodeId || n.id === board.id);
      return {
        ...board,
        status: matching ? matching.status : 'UPCOMING'
      };
    }));
  };

  // -------------------------------------------------------------
  // SIMULATION EXECUTION LOOP (Handles Stage 1 then Stage 2)
  // -------------------------------------------------------------
  useEffect(() => {
    if (isSimulating) {
      simulationTimerRef.current = setInterval(() => {
        if (tripStage === 'PICKUP_STAGE') {
          // Driving along pickupWaypoints to patient with Corridor Active ahead of ambulance
          setSimulationIndex(prev => {
            if (prev < pickupWaypoints.length - 1) {
              const nextIdx = prev + 1;
              updateCorridorStateForPosition(nextIdx, false);
              setCurrentSpeedKmh(Math.floor(40 + Math.random() * 12));
              return nextIdx;
            } else {
              // Reached pickup location! Keep corridor ready for patient boarding
              setIsSimulating(false);
              setTripStatus('ARRIVED_AT_PICKUP');
              setCurrentSpeedKmh(0);
              updateCorridorStateForPosition(pickupWaypoints.length - 1, true);
              return prev;
            }
          });
        } else if (tripStage === 'HOSPITAL_STAGE') {
          // Driving along hospitalWaypoints with Corridor Active
          setSimulationIndex(prev => {
            if (prev < hospitalWaypoints.length - 1) {
              const nextIdx = prev + 1;
              updateCorridorStateForPosition(nextIdx, false);
              setCurrentSpeedKmh(Math.floor(48 + Math.random() * 14));
              return nextIdx;
            } else {
              // Reached hospital trauma bay!
              setIsSimulating(false);
              setTripStatus('ARRIVED_AT_HOSPITAL');
              setCorridorStatus('RELEASED');
              setCurrentSpeedKmh(0);
              updateCorridorStateForPosition(hospitalWaypoints.length - 1, true);
              return prev;
            }
          });
        }
      }, 1800 / simulationSpeedMultiplier);
    } else {
      clearInterval(simulationTimerRef.current);
    }

    return () => clearInterval(simulationTimerRef.current);
  }, [isSimulating, simulationSpeedMultiplier, tripStage, pickupWaypoints.length, hospitalWaypoints.length]);

  // -------------------------------------------------------------
  // AMBULANCE ASSIGNMENT ACTIONS (Section 4 & 5)
  // -------------------------------------------------------------
  
  // Manual selection
  const assignAmbulance = (amb) => {
    if (!amb) return;
    setSelectedAmbulance(amb);
    setActiveDriver({
      id: amb.id,
      name: amb.driverName,
      phone: amb.driverPhone,
      vehicleNumber: amb.vehicleNumber,
      rating: amb.driverRating,
      agency: amb.type
    });

    setAvailableAmbulances(prev => prev.map(a => ({
      ...a,
      status: a.id === amb.id ? 'ASSIGNED' : 'AVAILABLE'
    })));

    setTripStatus('ASSIGNED');
    calculateRouteToPickup(amb, pickup);
  };

  const chooseAmbulance = assignAmbulance;

  // Auto-assign nearest available ambulance
  const autoAssignNearestAmbulance = () => {
    const sorted = [...availableAmbulances].sort((a, b) => a.distanceKm - b.distanceKm);
    const nearest = sorted[0] || availableAmbulances[0];
    assignAmbulance(nearest);
  };

  // Hospital selection
  const chooseHospital = (hosp) => {
    setSelectedHospital(hosp);
    setHospitalSelectionDeferred(false);
    calculateRouteToHospital(pickup, hosp);
  };

  // -------------------------------------------------------------
  // STAGE TRANSITIONS & JOURNEY CONTROLS
  // -------------------------------------------------------------

  // STAGE 1 START: Dispatch ambulance to pickup location
  const startPickupJourney = async () => {
    tripStageRef.current = 'PICKUP_STAGE';
    setTripStage('PICKUP_STAGE');
    let routeWps = pickupWaypoints;
    if (!routeWps || routeWps.length < 2) {
      routeWps = await calculateRouteToPickup(selectedAmbulance, pickup);
    }
    if (!routeWps || routeWps.length < 2) return;

    activeWaypointsRef.current = routeWps;
    setTripStatus('EN_ROUTE_TO_PICKUP');
    setCorridorStatus('ACTIVE');
    setActiveWaypoints(routeWps);
    setSimulationIndex(0);
    setCurrentSpeedKmh(45);
    setIsSimulating(true);
    // Initialize corridor junction evaluation for pickup route
    const dynPickupNodes = corridorService.generateCorridorNodesFromRoute(
      routeWps,
      pickup.shortTitle || pickup.name || 'Patient Pickup',
      1
    );
    nodesRef.current = dynPickupNodes;
    setNodes(dynPickupNodes);
    updateCorridorStateForPosition(0, false, dynPickupNodes, routeWps, 'PICKUP_STAGE');
  };

  const startEmergencyJourney = startPickupJourney;

  // STAGE 1 -> STAGE 2 TRANSITION: Patient Picked Up
  const handlePatientPickedUp = () => {
    setTripStatus('PATIENT_ONBOARD');
    setCorridorStatus('ACTIVE');
    setCurrentSpeedKmh(0);
  };

  // STAGE 2 START: Ambulance travels to hospital along hospital route
  const startHospitalJourney = async () => {
    tripStageRef.current = 'HOSPITAL_STAGE';
    setTripStage('HOSPITAL_STAGE');
    let routeWps = hospitalWaypoints;
    if (!routeWps || routeWps.length < 2) {
      routeWps = await calculateRouteToHospital(pickup, selectedHospital);
    }
    if (!routeWps || routeWps.length < 2) return;

    activeWaypointsRef.current = routeWps;
    setTripStatus('EN_ROUTE_TO_HOSPITAL');
    setCorridorStatus('ACTIVE');
    setActiveWaypoints(routeWps);
    setSimulationIndex(0);
    setCurrentSpeedKmh(50);
    setIsSimulating(true);
    // Generate Phase 2 hospital route junctions (J-05..J-08)
    const dynHospitalNodes = corridorService.generateCorridorNodesFromRoute(
      routeWps,
      selectedHospital?.name || 'Hospital Trauma Bay',
      2
    );
    nodesRef.current = dynHospitalNodes;
    setNodes(dynHospitalNodes);
    updateCorridorStateForPosition(0, false, dynHospitalNodes, routeWps, 'HOSPITAL_STAGE');
  };

  // Simulation Controls
  const startSimulation = () => {
    if (tripStatus === 'ARRIVED_AT_HOSPITAL') {
      startHospitalJourney();
      return;
    }
    if (tripStatus === 'ARRIVED_AT_PICKUP') {
      handlePatientPickedUp();
      return;
    }
    if (tripStatus === 'PATIENT_ONBOARD') {
      startHospitalJourney();
      return;
    }
    if (tripStatus === 'AVAILABLE' || tripStatus === 'ASSIGNED') {
      startPickupJourney();
      return;
    }
    setIsSimulating(true);
  };

  const pauseSimulation = () => {
    setIsSimulating(false);
    setCurrentSpeedKmh(0);
  };

  const resetSimulation = () => {
    setIsSimulating(false);
    setSimulationIndex(0);
    if (tripStage === 'PICKUP_STAGE') {
      setTripStatus('EN_ROUTE_TO_PICKUP');
      setCurrentSpeedKmh(45);
      updateCorridorStateForPosition(0, false, null, pickupWaypoints, 'PICKUP_STAGE');
    } else {
      setTripStatus('EN_ROUTE_TO_HOSPITAL');
      setCurrentSpeedKmh(50);
      updateCorridorStateForPosition(0, false, null, hospitalWaypoints, 'HOSPITAL_STAGE');
    }
  };

  const stepForwardSimulation = () => {
    if (tripStage === 'PICKUP_STAGE') {
      if (simulationIndex < pickupWaypoints.length - 1) {
        const nextIdx = simulationIndex + 1;
        setSimulationIndex(nextIdx);
        setCurrentSpeedKmh(45);
        updateCorridorStateForPosition(nextIdx, false, null, pickupWaypoints, 'PICKUP_STAGE');
        if (nextIdx === pickupWaypoints.length - 1) {
          setTripStatus('ARRIVED_AT_PICKUP');
          setCurrentSpeedKmh(0);
          setIsSimulating(false);
          updateCorridorStateForPosition(nextIdx, true, null, pickupWaypoints, 'PICKUP_STAGE');
        }
      }
    } else {
      if (simulationIndex < hospitalWaypoints.length - 1) {
        const nextIdx = simulationIndex + 1;
        setSimulationIndex(nextIdx);
        setCurrentSpeedKmh(50);
        updateCorridorStateForPosition(nextIdx, false, null, hospitalWaypoints, 'HOSPITAL_STAGE');
        if (nextIdx === hospitalWaypoints.length - 1) {
          setTripStatus('ARRIVED_AT_HOSPITAL');
          setCorridorStatus('RELEASED');
          setCurrentSpeedKmh(0);
          setIsSimulating(false);
          updateCorridorStateForPosition(nextIdx, true, null, hospitalWaypoints, 'HOSPITAL_STAGE');
        }
      }
    }
  };

  const handleArrival = () => {
    if (tripStage === 'PICKUP_STAGE') {
      const lastIdx = Math.max(0, pickupWaypoints.length - 1);
      setTripStatus('ARRIVED_AT_PICKUP');
      setIsSimulating(false);
      setCurrentSpeedKmh(0);
      setSimulationIndex(lastIdx);
      updateCorridorStateForPosition(lastIdx, true, null, pickupWaypoints, 'PICKUP_STAGE');
    } else {
      const lastIdx = Math.max(0, hospitalWaypoints.length - 1);
      setTripStatus('ARRIVED_AT_HOSPITAL');
      setCorridorStatus('RELEASED');
      setIsSimulating(false);
      setCurrentSpeedKmh(0);
      setSimulationIndex(lastIdx);
      updateCorridorStateForPosition(lastIdx, true, null, hospitalWaypoints, 'HOSPITAL_STAGE');
    }
  };

  // Section 21: Reset Demo cleanly back to initial state
  const resetDemo = () => {
    setIsSimulating(false);
    clearInterval(simulationTimerRef.current);
    tripStageRef.current = 'PICKUP_STAGE';
    setTripStage('PICKUP_STAGE');
    setTripStatus('AVAILABLE');
    setCorridorStatus('STANDBY');
    setSimulationIndex(0);
    setCurrentSpeedKmh(0);

    const defaultPickup = {
      name: DEMO_CONFIG.pickup.name,
      address: DEMO_CONFIG.pickup.address,
      lat: DEMO_CONFIG.pickup.lat,
      lng: DEMO_CONFIG.pickup.lng,
      shortTitle: DEMO_CONFIG.pickup.shortTitle,
      source: 'DEFAULT_DEMO'
    };
    setPickup(defaultPickup);

    const defaultAmbs = generateDemoAmbulances(DEMO_CONFIG.pickup.lat, DEMO_CONFIG.pickup.lng);
    setAvailableAmbulances(defaultAmbs);
    setSelectedAmbulance(defaultAmbs[0]);

    setSelectedHospital(mockHospitals[0]);
    setNearbyHospitals(mockHospitals);

    setBoards(mockDigitalBoards);
    calculateRouteToPickup(defaultAmbs[0], defaultPickup);
    calculateRouteToHospital(defaultPickup, mockHospitals[0]);
  };

  // Initial calculation
  useEffect(() => {
    calculateRouteToPickup(selectedAmbulance, pickup);
    calculateRouteToHospital(pickup, selectedHospital);
  }, []);

  // Synchronize Socket.IO authenticated connection with current session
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
  }, [authToken, isAuthenticated, authActor]);

  // Helper to commit authenticated session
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

  // Auth Handlers (Backend JWT + RBAC)
  const loginWithGuestSession = ({ token, actor, name }) => {
    commitAuthSession(token, actor, name || 'Guest Requester');
    resetDemo();
  };

  const loginWithDriverCredentials = ({ token, actor }) => {
    commitAuthSession(token, actor, actor.name);
    const driverAmb = availableAmbulances.find(a => a.id === actor.ambulanceId) || availableAmbulances[0];
    if (driverAmb) {
      assignAmbulance(driverAmb);
    }
    setActiveDriver({
      id: actor.ambulanceId || 'AMB-101',
      name: actor.name,
      phone: actor.phone || '+91 98220 11011',
      vehicleNumber: actor.ambulance?.vehicle_number || driverAmb?.vehicleNumber || 'MH 12 AB 1011',
      rating: 4.9,
      agency: 'CorridorX Emergency Medical Fleet'
    });
    const availability = actor.ambulance?.availability_state || actor.ambulance?.status || 'AVAILABLE';
    setDriverDutyStatus(availability === 'OFFLINE' ? 'OFFLINE' : 'ONLINE');
  };

  const loginWithDeviceCredentials = ({ token, actor }) => {
    commitAuthSession(token, actor, actor.intersectionName || actor.makeModel || actor.deviceId);
  };

  // Legacy aliases preserved for internal caller compatibility
  const loginAsCustomer = (name = DEMO_CONFIG.patient.name, phone = DEMO_CONFIG.patient.phone) => {
    setUserName(name);
    setUserPhone(phone);
  };

  const loginAsDriver = (unitId = 'AMB-101') => {
    const amb = availableAmbulances.find(a => a.id === unitId) || availableAmbulances[0];
    if (amb) assignAmbulance(amb);
  };

  const logout = () => {
    sessionStorage.removeItem('corridorx_auth');
    sessionStorage.removeItem('corridorx_token');
    sessionStorage.removeItem('corridorx_role');
    sessionStorage.removeItem('corridorx_actor');
    sessionStorage.removeItem('corridorx_user_name');
    sessionStorage.removeItem('corridorx_user_phone');
    socketService.disconnect();
    setAuthToken(null);
    setAuthActor(null);
    setIsAuthenticated(false);
  };

  const toggleDriverDuty = async () => {
    const nextDuty = driverDutyStatus === 'ONLINE' ? 'OFFLINE' : 'ONLINE';
    setDriverDutyStatus(nextDuty);

    if (authToken && activeDriver?.id) {
      try {
        await fetch(`${API_BASE}/api/ambulances/${activeDriver.id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`
          },
          body: JSON.stringify({
            status: nextDuty === 'ONLINE' ? 'AVAILABLE' : 'OFFLINE',
            availability_state: nextDuty === 'ONLINE' ? 'AVAILABLE' : 'OFFLINE'
          })
        });
        socketService.updateAmbulanceStatus(activeDriver.id, nextDuty === 'ONLINE' ? 'AVAILABLE' : 'OFFLINE');
      } catch (err) {
        console.warn('[Duty Toggle] Backend sync error:', err.message);
      }
    }
  };

  const emergencyRequest = {
    patientName: userName,
    contactNumber: userPhone,
    emergencyType: 'Chest Pain / Acute Cardiac Emergency',
    pickupLocation: pickupLocation.address,
    pickupCoords: { lat: pickupLocation.lat, lng: pickupLocation.lng },
    shortTitle: pickupLocation.shortTitle,
    notes: 'Urgent emergency dispatch. Priority corridor will activate after patient boarding.'
  };

  // Route deviation detection (Smart-EVP Geofence concept)
  const deviationCheck = corridorService.checkRouteDeviation(currentCoords, activeWaypoints);
  const currentHeading = activeWaypoints.length > 1
    ? Math.round(corridorService.calculateBearing(
        currentCoords.lat,
        currentCoords.lng,
        (activeWaypoints[Math.min(simulationIndex + 1, activeWaypoints.length - 1)] || currentCoords).lat,
        (activeWaypoints[Math.min(simulationIndex + 1, activeWaypoints.length - 1)] || currentCoords).lng
      ))
    : 0;

  // Consolidated activeTrip object - SINGLE SOURCE OF TRUTH (Priority 1)
  const activeTrip = {
    tripId: tripId || 'TRIP-CX-8841',
    pickupLocation: {
      lat: pickupLocation.lat,
      lng: pickupLocation.lng,
      address: pickupLocation.address,
      name: pickupLocation.name
    },
    hospital: selectedHospital ? {
      ...selectedHospital,
      lat: selectedHospital.latitude || selectedHospital.lat,
      lng: selectedHospital.longitude || selectedHospital.lng
    } : null,
    selectedHospital: selectedHospital,
    selectedAmbulance: selectedAmbulance,
    ambulanceLocation: {
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      speedKmh: isArrivedAtHospital ? 0 : currentSpeedKmh
    },
    ambulanceStatus: tripStatus,
    route: activeWaypoints,
    ETA: isArrivedAtHospital ? 0 : (tripStage === 'PICKUP_STAGE' ? etaToPickup : etaToHospital),
    distance: isArrivedAtHospital ? 0 : (tripStage === 'PICKUP_STAGE' ? distanceToPickup : distanceToHospital),
    tripPhase: tripStatus,
    corridorState: isArrivedAtHospital ? 'RELEASED' : corridorStatus,
    corridorNodes: nodes,
    routeDeviation: deviationCheck.status,
    isRouteDeviated: deviationCheck.isDeviated,
    deviationDistanceMeters: deviationCheck.minDistanceMeters,
    heading: currentHeading,
    corridor: isArrivedAtHospital ? 'RELEASED' : corridorStatus,
    junctions: nodes,
    // Supporting properties for backward compatibility
    pickup: pickupLocation,
    ambulance: {
      ...selectedAmbulance,
      currentLocation: currentCoords,
      heading: currentHeading,
      speedKmh: isArrivedAtHospital ? 0 : currentSpeedKmh
    },
    phase: tripStatus,
    tripStage,
    tripStatus,
    corridorStatus: isArrivedAtHospital ? 'RELEASED' : corridorStatus,
    availableAmbulances,
    pickupRoute: pickupWaypoints,
    hospitalRoute: hospitalWaypoints,
    activeRoute: activeWaypoints,
    etaToPickup: isArrivedAtPickup || tripStage === 'HOSPITAL_STAGE' ? 0 : etaToPickup,
    distanceToPickup: isArrivedAtPickup || tripStage === 'HOSPITAL_STAGE' ? 0 : distanceToPickup,
    etaToHospital: isArrivedAtHospital ? 0 : etaToHospital,
    distanceToHospital: isArrivedAtHospital ? 0 : distanceToHospital,
    distanceRemainingKm: isArrivedAtHospital ? 0 : distanceRemainingKm,
    etaMinutes: isArrivedAtHospital ? 0 : etaMinutes,
    etaSeconds: isArrivedAtHospital ? 0 : etaSeconds,
    speedKmh: isArrivedAtHospital ? 0 : currentSpeedKmh,
    isArrivedAtPickup,
    isPatientOnboard: tripStatus === 'PATIENT_ONBOARD',
    isArrivedAtHospital,
    isCompleted: isArrivedAtHospital,
    isSimulating
  };

  return (
    <EmergencyContext.Provider
      value={{
        activeTrip,
        tripStage,
        tripStatus,
        setTripStatus,
        corridorStatus,
        isAuthenticated,
        authToken,
        authActor,
        currentUserRole,
        loginWithGuestSession,
        loginWithDriverCredentials,
        loginWithDeviceCredentials,
        loginAsCustomer,
        loginAsDriver,
        logout,
        userName,
        userPhone,
        driverDutyStatus,
        toggleDriverDuty,
        activeDriver,
        emergencyRequest,
        pickupLocation,
        pickup,
        setCustomLocation,
        liveLocation,
        activeCenter,
        currentCoords,
        availableAmbulances,
        selectedAmbulance,
        assignAmbulance,
        chooseAmbulance,
        autoAssignNearestAmbulance,
        nearbyHospitals,
        setNearbyHospitals,
        selectedHospital,
        chooseHospital,
        hospitalSelectionDeferred,
        pickupWaypoints,
        hospitalWaypoints,
        activeWaypoints,
        nodes,
        boards,
        tripId,
        simulationIndex,
        isSimulating,
        startPickupJourney,
        startEmergencyJourney,
        handlePatientPickedUp,
        startHospitalJourney,
        startSimulation,
        pauseSimulation,
        resetSimulation,
        stepForwardSimulation,
        handleArrival,
        resetDemo,
        simulationSpeedMultiplier,
        setSimulationSpeedMultiplier,
        currentSpeedKmh,
        currentHeading,
        heading: currentHeading,
        routeDeviation: deviationCheck.status,
        isRouteDeviated: deviationCheck.isDeviated,
        deviationDistanceMeters: deviationCheck.minDistanceMeters,
        distanceToPickup,
        etaToPickup,
        distanceToHospital,
        etaToHospital,
        distanceRemainingKm,
        etaMinutes,
        etaSeconds,
        isArrivedAtPickup,
        isPatientOnboard: tripStatus === 'PATIENT_ONBOARD',
        isArrivedAtHospital,
        isArrived: isArrivedAtHospital,
        calculatedRoute: {
          distanceKm: distanceRemainingKm,
          etaMinutes: etaMinutes
        },
        locationError,
        hospitalError,
        routeError,
        isSearchingHospitals,
        retryHospitalSearch,
        retryRouteCalculation,
        hasGeoapifyKey: hasGeoapifyKey(),
        mockAmbulances: availableAmbulances,
        mockHospitals,
        mockTrips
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
