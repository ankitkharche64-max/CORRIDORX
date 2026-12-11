/**
 * Pure geospatial & relative-approach classification utilities for V2V navigation.
 * Derives direction, distance, and potential path conflict strictly from real GPS
 * and heading values without fabricating lane-level accuracy.
 */

const EARTH_RADIUS_M = 6371000;

export function isValidCoord(lat, lng) {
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

export function isFreshTimestamp(timestamp, maxAgeMs = 15000, nowMs = Date.now()) {
  if (!timestamp) return false;
  const ms = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms <= maxAgeMs;
}

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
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

export function calculateBearingDegrees(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const lambda1 = toRad(lng1);
  const lambda2 = toRad(lng2);

  const y = Math.sin(lambda2 - lambda1) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(lambda2 - lambda1);

  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function angularDifferenceDegrees(angleA, angleB) {
  if (!Number.isFinite(angleA) || !Number.isFinite(angleB)) return 180;
  const diff = Math.abs((((angleA - angleB) % 360) + 540) % 360 - 180);
  return diff;
}

export function classifyAmbulanceApproach({ vehicle, ambulance, maxRadiusMeters = 300, nowMs = Date.now() }) {
  if (!vehicle || !ambulance) {
    return { relevant: false, reason: 'MISSING_ENTITY' };
  }

  const vLat = Number(vehicle.latitude);
  const vLng = Number(vehicle.longitude);
  const aLat = Number(ambulance.latitude);
  const aLng = Number(ambulance.longitude);

  if (!isValidCoord(vLat, vLng) || !isValidCoord(aLat, aLng)) {
    return { relevant: false, reason: 'INVALID_GPS' };
  }

  if (ambulance.gpsTimestamp && !isFreshTimestamp(ambulance.gpsTimestamp, 15000, nowMs)) {
    return { relevant: false, reason: 'STALE_AMBULANCE_GPS' };
  }

  const distanceMeters = haversineDistanceMeters(vLat, vLng, aLat, aLng);
  if (distanceMeters > maxRadiusMeters) {
    return { relevant: false, reason: 'OUT_OF_RANGE', distanceMeters };
  }

  const vHeading = Number.isFinite(Number(vehicle.heading)) ? Number(vehicle.heading) : 0;
  const aHeading = Number.isFinite(Number(ambulance.heading)) ? Number(ambulance.heading) : null;

  // Bearing from connected vehicle toward ambulance tells us which side the ambulance is on
  const bearingVehToAmb = calculateBearingDegrees(vLat, vLng, aLat, aLng);
  const relativeAngle = ((bearingVehToAmb - vHeading) + 360) % 360;

  let relativeSide = 'ahead';
  if (relativeAngle >= 135 && relativeAngle <= 225) {
    relativeSide = 'from behind';
  } else if (relativeAngle > 45 && relativeAngle < 135) {
    relativeSide = 'from your right';
  } else if (relativeAngle > 225 && relativeAngle < 315) {
    relativeSide = 'from your left';
  }

  // Bearing from ambulance toward vehicle checks whether ambulance is moving toward vehicle
  const bearingAmbToVeh = (bearingVehToAmb + 180) % 360;
  const isConverging = aHeading === null ? true : angularDifferenceDegrees(aHeading, bearingAmbToVeh) <= 65;
  const headingCrossAngle = aHeading === null ? 0 : angularDifferenceDegrees(aHeading, vHeading);
  const isCrossApproach = (relativeSide === 'from your left' || relativeSide === 'from your right') &&
    headingCrossAngle >= 35 && headingCrossAngle <= 145 && isConverging;

  let headline;
  if (isCrossApproach) {
    headline = `Ambulance approaching on a potentially conflicting route — ${distanceMeters} m away.`;
  } else if (relativeSide === 'ahead') {
    headline = `Ambulance nearby ahead — ${distanceMeters} m away.`;
  } else {
    headline = `Ambulance approaching ${relativeSide} — ${distanceMeters} m away.`;
  }

  return {
    relevant: true,
    distanceMeters,
    relativeSide,
    isConverging,
    isCrossApproach,
    headline,
    advisory: 'Prepare to give way when safe. Position and direction are approximate from live GPS.'
  };
}
