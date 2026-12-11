const db = require('../db');
const repository = require('../db/repository');
const { resolveActorFromToken, authorizeTripAccess } = require('../middleware/auth');
const routingService = require('../services/routingService');

const PREPARING_DISTANCE_M = parseInt(process.env.PREPARING_DISTANCE || '450', 10);
const V2I_ACTIVE_DISTANCE_M = parseInt(process.env.ACTIVE_DISTANCE || '200', 10);
const PASSED_DISTANCE_M = parseInt(process.env.PASSED_DISTANCE || '55', 10);
const V2V_ALERT_RADIUS_M = parseInt(process.env.V2V_ALERT_RADIUS_M || '300', 10);
const GPS_STALE_MAX_AGE_MS = parseInt(process.env.GPS_STALE_MAX_AGE_MS || '20000', 10);

function findNearestWaypointIndex(lat, lng, waypoints = []) {
  let minDist = Infinity;
  let bestIdx = 0;
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    const d = routingService.haversineDistanceMeters(lat, lng, Number(wp.lat), Number(wp.lng));
    if (d < minDist) {
      minDist = d;
      bestIdx = i;
    }
  }
  return { bestIdx, minDist };
}

function isIntersectionOnRoute(intersection, waypoints = [], maxRouteDistM = 180) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return false;
  const iLat = Number(intersection.latitude);
  const iLng = Number(intersection.longitude);
  for (const wp of waypoints) {
    const d = routingService.haversineDistanceMeters(iLat, iLng, Number(wp.lat), Number(wp.lng));
    if (d <= maxRouteDistM) return true;
  }
  return false;
}

const setupCorridorEngine = (io) => {
  // Enforce JWT authentication during Socket.IO handshake (Prototype 1 RBAC)
  io.use(async (socket, next) => {
    try {
      const headerAuth = socket.handshake?.headers?.authorization;
      const bearerToken = typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')
        ? headerAuth.slice(7).trim()
        : null;
      const token = socket.handshake?.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('AUTH_REQUIRED: Socket connection requires a valid JWT token.'));
      }

      const actor = await resolveActorFromToken(token);
      socket.data.auth = actor;
      return next();
    } catch (err) {
      return next(new Error(`AUTH_INVALID: ${err.message || 'Invalid token'}`));
    }
  });

  io.on('connection', (socket) => {
    const auth = socket.data.auth;
    console.log(`[Socket] Client connected: ${socket.id} (${auth?.role}:${auth?.id})`);

    // ------------------------------------------------------------------
    // Authorized Role & Ownership Room Subscriptions
    // ------------------------------------------------------------------
    socket.on('join:trip', async (tripId, ack) => {
      if (!tripId) {
        if (typeof ack === 'function') ack({ ok: false, message: 'tripId is required.' });
        return;
      }
      const trip = await repository.findTripById(tripId);
      if (!trip || !authorizeTripAccess(trip, socket.data.auth)) {
        socket.emit('auth:error', { event: 'join:trip', message: 'Access denied for trip room.' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Access denied for trip room.' });
        return;
      }
      socket.join(`trip:${tripId}`);
      if (typeof ack === 'function') ack({ ok: true, room: `trip:${tripId}` });
    });

    socket.on('join:ambulance', (ambulanceId, ack) => {
      const actor = socket.data.auth;
      if (!actor || actor.role !== 'DRIVER' || actor.ambulanceId !== ambulanceId) {
        socket.emit('auth:error', { event: 'join:ambulance', message: 'Access denied for ambulance room.' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Access denied for ambulance room.' });
        return;
      }
      socket.join(`ambulance:${ambulanceId}`);
      if (typeof ack === 'function') ack({ ok: true, room: `ambulance:${ambulanceId}` });
    });

    socket.on('join:v2i', async (deviceId, ack) => {
      const actor = socket.data.auth;
      if (!actor || actor.role !== 'V2I_DEVICE' || actor.deviceId !== deviceId) {
        socket.emit('auth:error', { event: 'join:v2i', message: 'Access denied: V2I device scope mismatch.' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Access denied: V2I device scope mismatch.' });
        return;
      }
      socket.join(`v2i:${deviceId}`);
      socket.join('v2i:corridor-feed');
      try {
        const activeTrips = await repository.findActiveTripsList();
        const activeTrip = activeTrips.find((t) => Array.isArray(t.nodes) && t.nodes.length > 0);
        if (activeTrip) {
          socket.emit('v2i:junction-alerts', {
            tripId: activeTrip.id,
            ambulance_id: activeTrip.ambulance_id || activeTrip.ambulanceId,
            stage: activeTrip.tripStage || 'PICKUP_STAGE',
            heading: Math.round(Number(activeTrip.ambulance_heading ?? 0)),
            speedKmh: Number(activeTrip.ambulance_speed_kmh ?? 0),
            gpsTimestamp: activeTrip.gps_timestamp || new Date().toISOString(),
            junctions: activeTrip.nodes.map((n) => ({
              id: n.id,
              node_key: n.node_key,
              name: n.name,
              status: n.status || 'UPCOMING',
              distance_m: Number.isFinite(Number(n.distanceMeters)) ? Math.round(Number(n.distanceMeters)) : null,
              approachBearing: n.approachBearing,
              linkedDeviceId: n.linkedDeviceId,
              linkedIntersectionId: n.linkedIntersectionId
            }))
          });
        }
      } catch {}
      if (typeof ack === 'function') ack({ ok: true, room: `v2i:${deviceId}` });
    });

    socket.on('join:v2v', (deviceId, ack) => {
      const actor = socket.data.auth;
      if (!actor || actor.role !== 'V2V_DEVICE' || actor.deviceId !== deviceId) {
        socket.emit('auth:error', { event: 'join:v2v', message: 'Access denied: V2V device scope mismatch.' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Access denied: V2V device scope mismatch.' });
        return;
      }
      socket.join(`v2v:${deviceId}`);
      if (typeof ack === 'function') ack({ ok: true, room: `v2v:${deviceId}` });
    });

    socket.on('join:hospital', (_hospitalId, ack) => {
      socket.emit('auth:error', { event: 'join:hospital', message: 'Hospital portal room is excluded from Prototype 1.' });
      if (typeof ack === 'function') ack({ ok: false, message: 'Hospital portal room is excluded from Prototype 1.' });
    });

    socket.on('join:control-center', (...args) => {
      const ack = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;
      socket.emit('auth:error', { event: 'join:control-center', message: 'Control Center room is excluded from Prototype 1.' });
      if (ack) ack({ ok: false, message: 'Control Center room is excluded from Prototype 1.' });
    });

    // ------------------------------------------------------------------
    // Authoritative Driver Telemetry -> Synced Trip, V2I & V2V Pipeline
    // ------------------------------------------------------------------
    socket.on('ambulance:telemetry', async (data) => {
      const actor = socket.data.auth;
      const ambulanceId = data?.ambulanceId || actor?.ambulanceId;
      if (!actor || actor.role !== 'DRIVER' || !ambulanceId || actor.ambulanceId !== ambulanceId) {
        socket.emit('auth:error', {
          event: 'ambulance:telemetry',
          message: 'Only the assigned authenticated driver can publish telemetry.'
        });
        return;
      }

      const parsedLat = parseFloat(data?.latitude);
      const parsedLng = parseFloat(data?.longitude);
      if (!routingService.isValidCoord(parsedLat, parsedLng)) {
        return;
      }

      const accuracy = Number.isFinite(Number(data?.accuracy)) ? Number(data.accuracy) : 15;
      const heading = Number.isFinite(Number(data?.heading)) ? ((Number(data.heading) % 360) + 360) % 360 : 0;
      const speed = Number.isFinite(Number(data?.speed)) && Number(data.speed) >= 0 ? Number(data.speed) : 0;
      const timestamp = Number.isFinite(Number(data?.timestamp)) ? Number(data.timestamp) : Date.now();
      const source = data?.source === 'SIMULATION' ? 'SIMULATION' : 'DEVICE';

      // Reject stale telemetry older than threshold (NET-02)
      if (Date.now() - timestamp > GPS_STALE_MAX_AGE_MS) {
        console.warn(`[Socket Telemetry] Rejected stale GPS update (${Math.round((Date.now() - timestamp) / 1000)}s old)`);
        return;
      }

      const ambulance = await repository.findAmbulanceById(ambulanceId);
      const prevLat = Number(ambulance?.latest_lat ?? ambulance?.latitude);
      const prevLng = Number(ambulance?.latest_lng ?? ambulance?.longitude);
      const prevTime = ambulance?.last_telemetry_time || (ambulance?.gps_timestamp ? Date.parse(ambulance.gps_timestamp) : null);

      // Ignore out-of-order packets
      if (prevTime && timestamp < prevTime) {
        return;
      }

      // Guard against impossible teleport jumps (> 180 km/h over 300 m)
      if (routingService.isValidCoord(prevLat, prevLng) && prevTime) {
        const dtSec = Math.max(1, (timestamp - prevTime) / 1000);
        const movedM = routingService.haversineDistanceMeters(prevLat, prevLng, parsedLat, parsedLng);
        const impliedKmh = (movedM / dtSec) * 3.6;
        if (impliedKmh > 180 && movedM > 300) {
          console.warn(`[Socket Telemetry] Rejected teleport jump: ${movedM}m in ${dtSec}s`);
          return;
        }
      }

      // 1. Resolve authoritative active trip owned by this ambulance
      const activeTrips = await repository.findActiveTripsList();
      let trip = data?.tripId
        ? activeTrips.find((t) => t.id === data.tripId && (t.ambulance_id === ambulanceId || t.ambulanceId === ambulanceId))
        : null;
      if (!trip) {
        trip = activeTrips.find((t) => t.ambulance_id === ambulanceId || t.ambulanceId === ambulanceId) || null;
      }

      // 2. Persist authoritative ambulance GPS & audit history
      const isoTs = new Date(timestamp).toISOString();
      await repository.updateAmbulance(ambulanceId, {
        latitude: parsedLat,
        longitude: parsedLng,
        latest_lat: parsedLat,
        latest_lng: parsedLng,
        heading,
        gps_heading: heading,
        speed_kmh: speed,
        gps_speed_kmh: speed,
        last_telemetry_time: timestamp,
        gps_timestamp: isoTs,
        gps_accuracy_m: accuracy,
        gps_source: source
      });

      await repository.recordGpsUpdate({
        id: `LOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        entity_type: 'AMBULANCE',
        entity_id: ambulanceId,
        trip_id: trip ? trip.id : null,
        latitude: parsedLat,
        longitude: parsedLng,
        accuracy_m: accuracy,
        heading,
        speed_kmh: speed,
        source,
        recorded_at: isoTs
      });

      if (!trip) {
        return;
      }

      const tripId = trip.id;
      const waypoints = Array.isArray(trip.activeRouteWaypoints) ? trip.activeRouteWaypoints : [];
      const deviation = routingService.checkRouteDeviation({ lat: parsedLat, lng: parsedLng }, waypoints, 150);
      const { bestIdx: ambWaypointIdx } = findNearestWaypointIndex(parsedLat, parsedLng, waypoints);

      // 3. Calculate distance & ETA to canonical stage destination (Pickup vs Hospital)
      const isHospitalStage =
        trip.tripStage === 'HOSPITAL_STAGE' ||
        ['EN_ROUTE_TO_HOSPITAL', 'EN_ROUTE_HOSPITAL'].includes(trip.status || trip.state);
      const targetLat = isHospitalStage
        ? Number(trip.destinationLatitude ?? trip.custom_hospital_lat)
        : Number(trip.pickupLatitude ?? trip.pickup_lat);
      const targetLng = isHospitalStage
        ? Number(trip.destinationLongitude ?? trip.custom_hospital_lng)
        : Number(trip.pickupLongitude ?? trip.pickup_lng);

      let distanceMeters = trip.distanceMeters ?? 0;
      let etaSeconds = trip.etaSeconds ?? 0;
      if (routingService.isValidCoord(targetLat, targetLng)) {
        distanceMeters = routingService.haversineDistanceMeters(parsedLat, parsedLng, targetLat, targetLng);
        const effSpeedKmh = Math.max(25, speed || 36);
        etaSeconds = distanceMeters <= 40 ? 0 : Math.max(15, Math.round(((distanceMeters / 1000) / effSpeedKmh) * 3600));
      }

      // 4. Synchronously evaluate all corridor junctions (J-01..J-04) for BOTH Driver & Patient
      const currentNodes = await repository.findCorridorNodesForTrip(tripId);
      const updatedNodes = currentNodes.map((node) => {
        const dist = routingService.haversineDistanceMeters(parsedLat, parsedLng, Number(node.latitude), Number(node.longitude));
        const bearingToNode = routingService.calculateBearing(parsedLat, parsedLng, Number(node.latitude), Number(node.longitude));
        const headingDiff = routingService.angularDifference(heading, bearingToNode);
        const wpRemaining =
          waypoints.length > 0 && Number.isFinite(node.waypointIndex) ? node.waypointIndex - ambWaypointIdx : null;
        const isApproaching = headingDiff <= 80 || (wpRemaining !== null && wpRemaining >= 0 && wpRemaining <= 8);
        const alreadyPassedByIndex = wpRemaining !== null && wpRemaining < -1;

        let newStatus = node.status || 'UPCOMING';
        if (newStatus === 'PASSED' || dist <= PASSED_DISTANCE_M || alreadyPassedByIndex) {
          newStatus = 'PASSED';
        } else if (
          (dist <= V2I_ACTIVE_DISTANCE_M && isApproaching && !deviation.isDeviated) ||
          (wpRemaining !== null && wpRemaining >= 0 && wpRemaining <= 3 && !deviation.isDeviated)
        ) {
          newStatus = 'ACTIVE';
        } else if (dist <= PREPARING_DISTANCE_M && isApproaching && !deviation.isDeviated) {
          newStatus = newStatus === 'ACTIVE' ? 'ACTIVE' : 'PREPARING';
        } else if (newStatus === 'ACTIVE' || newStatus === 'PREPARING') {
          // Remain cleared if driven past after active
          newStatus = dist > PREPARING_DISTANCE_M + 80 ? 'UPCOMING' : newStatus;
        }

        return {
          ...node,
          status: newStatus,
          distanceMeters: dist
        };
      });

      if (updatedNodes.length > 0) {
        await repository.upsertCorridorNodesForTrip(tripId, updatedNodes);
      }

      await repository.updateTrip(tripId, {
        ambulance_lat: parsedLat,
        ambulance_lng: parsedLng,
        ambulance_heading: heading,
        ambulance_speed_kmh: speed,
        gps_timestamp: isoTs,
        gps_accuracy: accuracy,
        distanceMeters,
        etaSeconds,
        nodes: updatedNodes
      });

      const locationPayload = {
        tripId,
        ambulanceId,
        latitude: parsedLat,
        longitude: parsedLng,
        accuracy,
        heading,
        speed,
        source,
        gpsTimestamp: isoTs,
        timestamp,
        waypointIndex: ambWaypointIdx,
        routeDeviation: deviation.status,
        isRouteDeviated: deviation.isDeviated
      };

      const etaPayload = {
        tripId,
        ambulanceId,
        distanceMeters,
        distanceKm: +(distanceMeters / 1000).toFixed(1),
        etaSeconds,
        etaMinutes: etaSeconds === 0 ? 0 : Math.max(1, Math.ceil(etaSeconds / 60)),
        speedKmh: speed
      };

      const corridorPayload = {
        tripId,
        ambulanceId,
        stage: isHospitalStage ? 'HOSPITAL_STAGE' : 'PICKUP_STAGE',
        nodes: updatedNodes,
        timestamp: isoTs
      };

      // Broadcast IDENTICAL live state to Patient AND Driver
      io.to(`trip:${tripId}`).emit('trip:locationUpdated', locationPayload);
      io.to(`ambulance:${ambulanceId}`).emit('trip:locationUpdated', locationPayload);
      io.to(`trip:${tripId}`).emit('trip:etaUpdated', etaPayload);
      io.to(`ambulance:${ambulanceId}`).emit('trip:etaUpdated', etaPayload);
      io.to(`trip:${tripId}`).emit('corridor:node-update', corridorPayload);
      io.to(`ambulance:${ambulanceId}`).emit('corridor:node-update', corridorPayload);
      io.to('v2i:corridor-feed').emit('v2i:junction-alerts', {
        tripId,
        ambulance_id: ambulanceId,
        stage: isHospitalStage ? 'HOSPITAL_STAGE' : 'PICKUP_STAGE',
        heading: Math.round(heading),
        speedKmh: speed,
        gpsTimestamp: isoTs,
        junctions: updatedNodes.map((n) => ({
          id: n.id,
          node_key: n.node_key,
          name: n.name,
          status: n.status,
          distance_m: Number.isFinite(n.distanceMeters) ? Math.round(n.distanceMeters) : null,
          approachBearing: n.approachBearing,
          linkedDeviceId: n.linkedDeviceId,
          linkedIntersectionId: n.linkedIntersectionId
        }))
      });

      // 5. V2I Intersection Automatic Alert Engine (200 m + route & direction match; ZERO PII)
      const intersections = await repository.findIntersections();
      for (const inter of intersections) {
        const dist = routingService.haversineDistanceMeters(
          parsedLat,
          parsedLng,
          Number(inter.latitude),
          Number(inter.longitude)
        );
        const onRoute = waypoints.length === 0 ? true : isIntersectionOnRoute(inter, waypoints, 200);
        const bearingToInter = routingService.calculateBearing(
          parsedLat,
          parsedLng,
          Number(inter.latitude),
          Number(inter.longitude)
        );
        const alignedApproach = routingService.angularDifference(heading, bearingToInter) <= 45;
        const activeAlert = await repository.findActiveAlertForTarget(tripId, 'V2I', inter.device_id);

        if (dist <= V2I_ACTIVE_DISTANCE_M && onRoute && alignedApproach && dist > PASSED_DISTANCE_M) {
          if (!activeAlert) {
            const alert = await repository.saveAlertEvent({
              id: `ALT-V2I-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              alert_type: 'V2I',
              trip_id: tripId,
              ambulance_id: ambulanceId,
              target_device_id: inter.device_id,
              intersection_id: inter.id,
              approach_direction: `Heading ${Math.round(heading)}° (${inter.approach_label})`,
              distance_m: dist,
              state: 'ACTIVE',
              triggered_at: isoTs
            });
            io.to(`v2i:${inter.device_id}`).emit('v2i:alert', alert);
          } else {
            await repository.updateAlertEvent(activeAlert.id, { distance_m: dist });
            io.to(`v2i:${inter.device_id}`).emit('v2i:alert', { ...activeAlert, distance_m: dist });
          }
        } else if (activeAlert && (dist <= PASSED_DISTANCE_M || dist > V2I_ACTIVE_DISTANCE_M + 40 || !alignedApproach)) {
          await repository.updateAlertEvent(activeAlert.id, { state: 'PASSED', cleared_at: isoTs });
          io.to(`v2i:${inter.device_id}`).emit('v2i:cleared', {
            id: activeAlert.id,
            deviceId: inter.device_id,
            tripId,
            ambulance_id: ambulanceId,
            approach_direction: activeAlert.approach_direction,
            state: 'PASSED',
            clearedAt: isoTs
          });
        }
      }

      // 6. V2V Connected Vehicle Automatic Alert Engine (300 m + contextual approach; ZERO PII)
      const vehicles = await repository.findSimulatedVehicles();
      for (const veh of vehicles) {
        const evalRes = routingService.evaluateV2VApproach({
          vehicle: veh,
          ambulance: {
            latitude: parsedLat,
            longitude: parsedLng,
            heading,
            gpsTimestamp: timestamp
          },
          maxRadiusMeters: V2V_ALERT_RADIUS_M
        });
        const activeAlert = await repository.findActiveAlertForTarget(tripId, 'V2V', veh.device_id);

        if (evalRes.relevant) {
          const payload = {
            id: activeAlert?.id || `ALT-V2V-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            alert_type: 'V2V',
            deviceId: veh.device_id,
            tripId,
            trip_id: tripId,
            ambulance_id: ambulanceId,
            ambulanceLat: parsedLat,
            ambulanceLng: parsedLng,
            ambulanceHeading: heading,
            ambulanceSpeed: speed,
            gpsTimestamp: isoTs,
            distance_m: evalRes.distanceMeters,
            approach_direction: evalRes.relativeSide,
            isCrossApproach: evalRes.isCrossApproach,
            headline: evalRes.headline,
            routeCoords: waypoints,
            state: 'ACTIVE',
            triggered_at: activeAlert?.triggered_at || isoTs
          };

          if (!activeAlert) {
            await repository.saveAlertEvent({
              ...payload,
              target_device_id: veh.device_id,
              vehicle_id: veh.id
            });
          } else {
            await repository.updateAlertEvent(activeAlert.id, {
              distance_m: evalRes.distanceMeters,
              approach_direction: evalRes.relativeSide
            });
          }

          io.to(`v2v:${veh.device_id}`).emit('v2v:alert', payload);
        } else if (activeAlert) {
          await repository.updateAlertEvent(activeAlert.id, { state: 'CLEARED', cleared_at: isoTs });
          io.to(`v2v:${veh.device_id}`).emit('v2v:cleared', {
            id: activeAlert.id,
            deviceId: veh.device_id,
            tripId,
            ambulance_id: ambulanceId,
            state: 'CLEARED',
            clearedAt: isoTs
          });
        }
      }
    });

    // ------------------------------------------------------------------
    // Ambulance Duty Status Changes (Enforces DRIVER ownership)
    // ------------------------------------------------------------------
    socket.on('ambulance:status', async ({ ambulanceId, status }) => {
      const actor = socket.data.auth;
      const targetAmbulanceId = ambulanceId || actor?.ambulanceId;
      if (!actor || actor.role !== 'DRIVER' || !targetAmbulanceId || actor.ambulanceId !== targetAmbulanceId) {
        socket.emit('auth:error', { event: 'ambulance:status', message: 'Access denied for ambulance status update.' });
        return;
      }
      const norm = status === 'ONLINE' ? 'AVAILABLE' : status;
      await repository.updateAmbulance(targetAmbulanceId, {
        status: norm,
        availability_state: norm
      });
      io.to(`ambulance:${targetAmbulanceId}`).emit('ambulance:statusUpdated', {
        ambulanceId: targetAmbulanceId,
        status: norm
      });
    });

    socket.on('hospital:status', () => {
      socket.emit('auth:error', { event: 'hospital:status', message: 'Hospital portal updates are excluded from Prototype 1.' });
    });

    socket.on('disconnect', () => {
      console.log(`[Socket] Client disconnected: ${socket.id}`);
    });
  });
};

module.exports = { setupCorridorEngine };
