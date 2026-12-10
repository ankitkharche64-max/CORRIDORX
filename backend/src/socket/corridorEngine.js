const db = require('../db');
const repository = require('../db/repository');
const { resolveActorFromToken, authorizeTripAccess } = require('../middleware/auth');

// Calculate distance in meters between two lat/lon points (Haversine)
const calculateDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
};

// Thresholds for Dynamic Corridor Handover (in meters)
const PREPARING_DISTANCE = parseInt(process.env.PREPARING_DISTANCE || '500', 10);
const ACTIVE_DISTANCE = parseInt(process.env.ACTIVE_DISTANCE || '200', 10);
const PASSED_DISTANCE = parseInt(process.env.PASSED_DISTANCE || '50', 10);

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

    socket.on('join:v2i', (deviceId, ack) => {
      const actor = socket.data.auth;
      if (!actor || actor.role !== 'V2I_DEVICE' || actor.deviceId !== deviceId) {
        socket.emit('auth:error', { event: 'join:v2i', message: 'Access denied: V2I device scope mismatch.' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Access denied: V2I device scope mismatch.' });
        return;
      }
      socket.join(`v2i:${deviceId}`);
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
    // Ambulance Real-Time Telemetry & Corridor Processing
    // ------------------------------------------------------------------
    socket.on('ambulance:telemetry', async (data) => {
      const actor = socket.data.auth;
      const ambulanceId = data?.ambulanceId || actor?.ambulanceId;
      if (!actor || actor.role !== 'DRIVER' || !ambulanceId || actor.ambulanceId !== ambulanceId) {
        socket.emit('auth:error', { event: 'ambulance:telemetry', message: 'Only the assigned authenticated driver can publish telemetry.' });
        return;
      }

      const {
        tripId = 'TRIP-CX-8841',
        latitude,
        longitude,
        accuracy = 10,
        heading = 0,
        speed = 54, // km/h
        timestamp = Date.now()
      } = data;

      if (latitude === undefined || longitude === undefined || isNaN(latitude) || isNaN(longitude)) {
        return;
      }

      const parsedLat = parseFloat(latitude);
      const parsedLng = parseFloat(longitude);

      // Validate sanity of coordinates
      if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
        console.warn(`[Socket Telemetry] Rejected invalid coordinate values: ${parsedLat}, ${parsedLng}`);
        return;
      }

      // Check last known location to reject impossible GPS teleport jumps (> 160 km/h)
      const ambulance = db.ambulances.findById(ambulanceId);
      if (ambulance && ambulance.latitude && ambulance.longitude && ambulance.last_telemetry_time) {
        const timeDiffSeconds = Math.max(1, (timestamp - ambulance.last_telemetry_time) / 1000);
        const distanceMovedMeters = calculateDistanceMeters(
          ambulance.latitude, ambulance.longitude,
          parsedLat, parsedLng
        );
        const calculatedSpeedKmh = (distanceMovedMeters / timeDiffSeconds) * 3.6;

        if (calculatedSpeedKmh > 180 && distanceMovedMeters > 300) {
          console.warn(`[Socket Telemetry] Rejected impossible GPS jump: ${distanceMovedMeters}m in ${timeDiffSeconds}s (${calculatedSpeedKmh.toFixed(0)} km/h)`);
          return;
        }
      }

      // 1. Update Ambulance Location in DB
      await repository.updateAmbulance(ambulanceId, {
        latitude: parsedLat,
        longitude: parsedLng,
        heading,
        speed_kmh: speed,
        last_telemetry_time: timestamp,
        gps_timestamp: new Date(timestamp).toISOString()
      });

      // 2. Persist Location History
      db.locations.insert({
        id: `LOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ambulance_id: ambulanceId,
        trip_id: tripId,
        latitude: parsedLat,
        longitude: parsedLng,
        accuracy,
        heading,
        speed_kmh: speed,
        timestamp: new Date(timestamp).toISOString()
      });

      // 3. Broadcast Location Update to Trip room and Control Center
      const locationPayload = {
        ambulanceId,
        tripId,
        latitude: parsedLat,
        longitude: parsedLng,
        accuracy,
        heading,
        speed,
        timestamp
      };

      io.to(`trip:${tripId}`).emit('trip:locationUpdated', locationPayload);
      io.to(`ambulance:${ambulanceId}`).emit('trip:locationUpdated', locationPayload);

      // 4. Calculate Distance & ETA to Destination Hospital
      const trip = db.trips.findById(tripId);
      const hospitalId = trip ? (trip.hospitalId || trip.hospital_id) : 'HOSP-01';
      const hospital = db.hospitals.findById(hospitalId) || db.hospitals.find()[0];

      if (hospital) {
        const distanceToHospitalMeters = calculateDistanceMeters(
          parsedLat, parsedLng,
          hospital.latitude, hospital.longitude
        );
        const distanceKm = +(distanceToHospitalMeters / 1000).toFixed(1);
        const etaSeconds = Math.max(15, Math.round((distanceKm / Math.max(25, speed)) * 3600));
        const etaMinutes = Math.max(1, Math.ceil(etaSeconds / 60));

        db.trips.update(tripId, {
          distanceMeters: distanceToHospitalMeters,
          etaSeconds
        });

        const etaPayload = {
          tripId,
          ambulanceId,
          distanceMeters: distanceToHospitalMeters,
          distanceKm,
          etaSeconds,
          etaMinutes,
          speedKmh: speed
        };

        io.to(`trip:${tripId}`).emit('trip:etaUpdated', etaPayload);
        io.to(`ambulance:${ambulanceId}`).emit('trip:etaUpdated', etaPayload);
      }

      // 5. Dynamic Corridor Handover Calculation
      let nodes = db.corridor_nodes.find(n => n.trip_id === tripId);
      if (nodes.length === 0) {
        nodes = db.corridor_nodes.find(n => n.trip_id === 'TRIP-CX-8841');
      }

      let activeNodeCount = 0;
      const updatedNodes = nodes.map(node => {
        const dist = calculateDistanceMeters(parsedLat, parsedLng, node.latitude, node.longitude);
        const prevStatus = node.status;
        let newStatus = 'STANDBY';

        if (dist <= PASSED_DISTANCE && (speed > 15 || node.sequence < 3)) {
          newStatus = 'PASSED';
        } else if (dist <= ACTIVE_DISTANCE) {
          newStatus = 'ACTIVE';
          activeNodeCount++;
        } else if (dist <= PREPARING_DISTANCE) {
          newStatus = 'PREPARING';
        } else {
          newStatus = 'STANDBY';
        }

        if (newStatus !== prevStatus) {
          db.corridor_nodes.update(node.id, { status: newStatus });
          if (newStatus === 'ACTIVE') {
            io.to(`trip:${tripId}`).emit('corridor:nodeActive', { tripId, node: { ...node, status: newStatus } });
          } else if (newStatus === 'PREPARING') {
            io.to(`trip:${tripId}`).emit('corridor:nodePreparing', { tripId, node: { ...node, status: newStatus } });
          } else if (newStatus === 'PASSED') {
            io.to(`trip:${tripId}`).emit('corridor:nodePassed', { tripId, node: { ...node, status: newStatus } });
          }
        }

        return {
          ...node,
          status: newStatus,
          distanceMeters: dist
        };
      });

      // 6. Update Digital Message Boards
      const boards = db.digital_boards.find();
      const updatedBoards = boards.map(board => {
        const linkedNode = updatedNodes.find(n => n.id === board.node_id);
        const boardStatus = linkedNode ? linkedNode.status : 'STANDBY';
        
        let line1 = board.message_line1 || '🚨 EMERGENCY CORRIDOR';
        let line2 = 'MAINTAIN REGULAR FLOW';
        let line3 = 'LANE CLEARING STANDBY';

        if (boardStatus === 'ACTIVE') {
          line1 = '🚨 EMERGENCY AMBULANCE APPROACHING';
          line2 = 'ADVISORY: YIELD / CLEAR LANE SAFELY';
          line3 = `SPEED: ${speed} KM/H • AWARENESS ACTIVE`;
        } else if (boardStatus === 'PREPARING') {
          line1 = '⚠️ AMBULANCE EN ROUTE IN AREA';
          line2 = 'PREPARE TO YIELD RIGHT OF WAY';
          line3 = 'ADVISORY CORRIDOR MONITORING';
        }

        db.digital_boards.update(board.id, {
          status: boardStatus,
          message_line1: line1,
          message_line2: line2,
          message_line3: line3
        });

        const boardPayload = {
          id: board.id,
          node_id: board.node_id,
          status: boardStatus,
          message_line1: line1,
          message_line2: line2,
          message_line3: line3
        };

        return boardPayload;
      });

      // Broadcast complete corridor state to authorized trip room
      io.to(`trip:${tripId}`).emit('corridor:node-update', {
        tripId,
        ambulanceId,
        nodes: updatedNodes,
        boards: updatedBoards,
        timestamp: new Date().toISOString()
      });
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
      await repository.updateAmbulance(targetAmbulanceId, {
        status,
        availability_state: status
      });
      io.to(`ambulance:${targetAmbulanceId}`).emit('ambulance:statusUpdated', {
        ambulanceId: targetAmbulanceId,
        status
      });
    });

    // ------------------------------------------------------------------
    // Hospital Status Updates (Excluded in Prototype 1)
    // ------------------------------------------------------------------
    socket.on('hospital:status', () => {
      socket.emit('auth:error', { event: 'hospital:status', message: 'Hospital portal updates are excluded from Prototype 1.' });
    });

    socket.on('disconnect', () => {
      console.log(`[Socket] Client disconnected: ${socket.id}`);
    });
  });
};

module.exports = { setupCorridorEngine };
