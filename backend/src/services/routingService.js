const EARTH_RADIUS_M = 6371000;

function isValidCoord(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c);
}

function calculateBearing(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angularDifference(bearingA, bearingB) {
  if (!Number.isFinite(bearingA) || !Number.isFinite(bearingB)) return 180;
  const diff = Math.abs(bearingA - bearingB) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function checkRouteDeviation(currentCoords, waypoints, thresholdMeters = 150) {
  if (!currentCoords || !Array.isArray(waypoints) || waypoints.length === 0) {
    return { isDeviated: false, minDistanceMeters: 0, status: 'ON_ROUTE' };
  }
  const cLat = Number(currentCoords.lat ?? currentCoords.latitude);
  const cLng = Number(currentCoords.lng ?? currentCoords.longitude);
  if (!isValidCoord(cLat, cLng)) {
    return { isDeviated: false, minDistanceMeters: 0, status: 'ON_ROUTE' };
  }
  let minDistance = Infinity;
  for (const wp of waypoints) {
    const wLat = Number(wp.lat ?? wp.latitude);
    const wLng = Number(wp.lng ?? wp.longitude);
    if (!isValidCoord(wLat, wLng)) continue;
    const d = haversineDistanceMeters(cLat, cLng, wLat, wLng);
    if (d < minDistance) minDistance = d;
  }
  if (!Number.isFinite(minDistance)) {
    return { isDeviated: false, minDistanceMeters: 0, status: 'ON_ROUTE' };
  }
  const isDeviated = minDistance > thresholdMeters;
  return {
    isDeviated,
    minDistanceMeters: Math.round(minDistance),
    status: isDeviated ? 'ROUTE_DEVIATION_DETECTED' : 'ON_ROUTE'
  };
}

/**
 * Fetch real road route from OSRM public router cleanly on backend.
 * Throws if unreachable rather than fabricating a straight/curved line.
 */
async function computeRoadRoute(start, end) {
  const sLat = Number(start?.lat ?? start?.latitude);
  const sLng = Number(start?.lng ?? start?.longitude);
  const eLat = Number(end?.lat ?? end?.latitude);
  const eLng = Number(end?.lng ?? end?.longitude);

  if (!isValidCoord(sLat, sLng) || !isValidCoord(eLat, eLng)) {
    throw new Error('Invalid coordinates supplied to road router.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${sLng},${sLat};${eLng},${eLat}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`OSRM routing failed with HTTP ${res.status}`);
    }
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route || !Array.isArray(route.geometry?.coordinates) || route.geometry.coordinates.length < 2) {
      throw new Error('OSRM returned no valid road geometry.');
    }

    const waypoints = route.geometry.coordinates.map(([lng, lat]) => ({
      lat: +Number(lat).toFixed(6),
      lng: +Number(lng).toFixed(6)
    }));
    const distanceMeters = Math.round(route.distance);
    const durationSeconds = Math.max(30, Math.round(route.duration));

    return {
      waypoints,
      distanceMeters,
      distanceKm: +(distanceMeters / 1000).toFixed(2),
      durationSeconds,
      etaMinutes: Math.max(1, Math.ceil(durationSeconds / 60)),
      provider: 'OSRM'
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Derive up to 4 canonical corridor junctions anchored along the road waypoints,
 * integrating real verified Pune intersections where aligned along the route.
 */
function buildCorridorNodesForRoute(tripId, waypoints, stagePrefix = 1, targetName = 'Destination', verifiedIntersections = []) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return [];

  const candidateIndices = [];
  let prevBearing = calculateBearing(waypoints[0].lat, waypoints[0].lng, waypoints[1].lat, waypoints[1].lng);
  for (let i = 1; i < waypoints.length - 1; i++) {
    const b = calculateBearing(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng);
    if (angularDifference(b, prevBearing) >= 22) {
      candidateIndices.push(i);
      prevBearing = b;
    }
  }

  const targetCount = 4;
  let selectedIndices = [];
  if (candidateIndices.length >= targetCount) {
    const stride = Math.floor(candidateIndices.length / targetCount);
    for (let k = 0; k < targetCount; k++) {
      selectedIndices.push(candidateIndices[k * stride]);
    }
  } else {
    const step = Math.max(1, Math.floor(waypoints.length / (targetCount + 1)));
    for (let k = 1; k <= targetCount; k++) {
      selectedIndices.push(Math.min(k * step, waypoints.length - 1));
    }
  }
  selectedIndices = [...new Set(selectedIndices)].sort((a, b) => a - b);
  if (selectedIndices[selectedIndices.length - 1] < waypoints.length - 1) {
    selectedIndices[selectedIndices.length - 1] = waypoints.length - 1;
  }

  const stageNames = stagePrefix === 1
    ? [
        'Feeder Junction Ahead',
        'Arterial Cross-Intersection',
        'Approach Pre-Corridor Junction',
        `Final Approach (${targetName})`
      ]
    : [
        'Evacuation Corridor Junction',
        'Main Arterial Crossing',
        'Hospital Approach Junction',
        `${targetName} Entry`
      ];

  const usedInterIds = new Set();

  return selectedIndices.map((wpIndex, idx) => {
    const wp = waypoints[wpIndex];
    const nextWp = waypoints[Math.min(wpIndex + 1, waypoints.length - 1)];
    const prevWp = waypoints[Math.max(wpIndex - 1, 0)];
    const bearing = calculateBearing(prevWp.lat, prevWp.lng, nextWp.lat, nextWp.lng);

    // Check if an unused verified V2I intersection lies near this road point (pick nearest)
    let matchedIntersection = null;
    let bestDist = Infinity;
    for (const inter of verifiedIntersections) {
      if (usedInterIds.has(inter.id)) continue;
      const dist = haversineDistanceMeters(wp.lat, wp.lng, Number(inter.latitude), Number(inter.longitude));
      if (dist <= 220 && dist < bestDist) {
        bestDist = dist;
        matchedIntersection = inter;
      }
    }
    if (matchedIntersection) {
      usedInterIds.add(matchedIntersection.id);
    }

    const seq = idx + 1;
    const nodeCode = `J-0${seq}`;
    return {
      id: nodeCode,
      node_key: `${tripId}-S${stagePrefix}-${nodeCode}`,
      trip_id: tripId,
      stage: stagePrefix,
      sequence: seq,
      name: matchedIntersection ? matchedIntersection.name : stageNames[idx] || `Corridor Junction ${seq}`,
      latitude: matchedIntersection ? Number(matchedIntersection.latitude) : wp.lat,
      longitude: matchedIntersection ? Number(matchedIntersection.longitude) : wp.lng,
      approachBearing: Math.round(matchedIntersection ? Number(matchedIntersection.approach_bearing ?? bearing) : bearing),
      waypointIndex: wpIndex,
      linkedIntersectionId: matchedIntersection ? matchedIntersection.id : null,
      linkedDeviceId: matchedIntersection ? matchedIntersection.device_id : null,
      status: 'UPCOMING',
      distanceMeters: null
    };
  });
}

/**
 * Evaluate V2V relative approach between a connected vehicle and active ambulance.
 */
function evaluateV2VApproach({ vehicle, ambulance, maxRadiusMeters = 300, nowMs = Date.now() }) {
  if (!vehicle || !ambulance) return { relevant: false, reason: 'MISSING_ENTITY' };

  const vLat = Number(vehicle.latitude);
  const vLng = Number(vehicle.longitude);
  const aLat = Number(ambulance.latitude ?? ambulance.latest_lat);
  const aLng = Number(ambulance.longitude ?? ambulance.latest_lng);

  if (!isValidCoord(vLat, vLng) || !isValidCoord(aLat, aLng)) {
    return { relevant: false, reason: 'INVALID_GPS' };
  }

  const ts = ambulance.gpsTimestamp || ambulance.gps_timestamp;
  if (ts) {
    const ms = typeof ts === 'number' ? ts : Date.parse(ts);
    if (!Number.isFinite(ms) || nowMs - ms > 15000) {
      return { relevant: false, reason: 'STALE_AMBULANCE_GPS' };
    }
  }

  const distanceMeters = haversineDistanceMeters(vLat, vLng, aLat, aLng);
  if (distanceMeters > maxRadiusMeters) {
    return { relevant: false, reason: 'OUT_OF_RANGE', distanceMeters };
  }

  const vHeading = Number.isFinite(Number(vehicle.heading)) ? Number(vehicle.heading) : 0;
  const aHeading = Number.isFinite(Number(ambulance.heading ?? ambulance.gps_heading))
    ? Number(ambulance.heading ?? ambulance.gps_heading)
    : null;

  const bearingVehToAmb = calculateBearing(vLat, vLng, aLat, aLng);
  const relativeAngle = ((bearingVehToAmb - vHeading) + 360) % 360;

  let relativeSide = 'ahead';
  if (relativeAngle >= 135 && relativeAngle <= 225) relativeSide = 'from behind';
  else if (relativeAngle > 45 && relativeAngle < 135) relativeSide = 'from your right';
  else if (relativeAngle > 225 && relativeAngle < 315) relativeSide = 'from your left';

  const bearingAmbToVeh = (bearingVehToAmb + 180) % 360;
  const isConverging = aHeading === null ? true : angularDifference(aHeading, bearingAmbToVeh) <= 65;
  const headingCrossAngle = aHeading === null ? 0 : angularDifference(aHeading, vHeading);
  const isCrossApproach =
    (relativeSide === 'from your left' || relativeSide === 'from your right') &&
    headingCrossAngle >= 35 &&
    headingCrossAngle <= 145 &&
    isConverging;

  const headline = isCrossApproach
    ? `Ambulance approaching on a potentially conflicting route — ${distanceMeters} m away.`
    : relativeSide === 'ahead'
      ? `Ambulance nearby ahead — ${distanceMeters} m away.`
      : `Ambulance approaching ${relativeSide} — ${distanceMeters} m away.`;

  return {
    relevant: true,
    distanceMeters,
    relativeSide,
    isConverging,
    isCrossApproach,
    headline
  };
}

/**
 * Rank hospitals strictly by real OSRM road distance using OSRM Table API.
 */
async function rankHospitalsByRoadDistance(originLat, originLng, hospitals = []) {
  const oLat = Number(originLat);
  const oLng = Number(originLng);
  if (!isValidCoord(oLat, oLng) || hospitals.length === 0) return [];

  const coords = [[oLng, oLat], ...hospitals.map((h) => [Number(h.longitude), Number(h.latitude)])];
  const coordStr = coords.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const url = `https://router.project-osrm.org/table/v1/driving/${coordStr}?sources=0&annotations=distance,duration`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`OSRM table failed with HTTP ${res.status}`);
    }
    const data = await res.json();
    const distances = data?.distances?.[0];
    const durations = data?.durations?.[0];
    if (!Array.isArray(distances) || distances.length !== hospitals.length + 1) {
      throw new Error('OSRM table returned incomplete distance matrix.');
    }

    return hospitals
      .map((h, idx) => {
        const roadMeters = distances[idx + 1];
        const roadSecs = durations?.[idx + 1];
        if (!Number.isFinite(roadMeters)) return null;
        return {
          ...h,
          distanceMeters: Math.round(roadMeters),
          distanceKm: +(roadMeters / 1000).toFixed(2),
          etaSeconds: Number.isFinite(roadSecs) ? Math.max(60, Math.round(roadSecs)) : Math.max(60, Math.round((roadMeters / 1000) * 120)),
          etaMinutes: Number.isFinite(roadSecs) ? Math.max(1, Math.ceil(roadSecs / 60)) : Math.max(1, Math.ceil((roadMeters / 1000) * 2)),
          rankingBasis: 'OSRM_ROAD_DISTANCE'
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  isValidCoord,
  haversineDistanceMeters,
  calculateBearing,
  angularDifference,
  checkRouteDeviation,
  computeRoadRoute,
  buildCorridorNodesForRoute,
  evaluateV2VApproach,
  rankHospitalsByRoadDistance
};
