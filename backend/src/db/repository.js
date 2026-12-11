const db = require('./index');
const { isPostgresConfigured, query } = require('./pgClient');

function getDatabaseMode() {
  return isPostgresConfigured() ? 'POSTGRESQL' : 'LOCAL_JSON_FALLBACK';
}

const repository = {
  getDatabaseMode,

  // --------------------------------------------------------------------------
  // Users
  // --------------------------------------------------------------------------
  async findUserByIdentifier(identifier) {
    if (isPostgresConfigured()) {
      const res = await query(
        'SELECT * FROM users WHERE email = $1 OR phone = $1 LIMIT 1',
        [identifier]
      );
      return res.rows[0] || null;
    }
    return db.users.findOne((u) => u.email === identifier || u.phone === identifier);
  },

  async findUserById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.users.findById(id);
  },

  async createUser(user) {
    if (isPostgresConfigured()) {
      const res = await query(
        `INSERT INTO users (id, name, phone, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [user.id, user.name, user.phone, user.email, user.password_hash, user.role, user.is_active ?? true]
      );
      return res.rows[0];
    }
    return db.users.insert(user);
  },

  // --------------------------------------------------------------------------
  // Guest Sessions (Simulated OTP)
  // --------------------------------------------------------------------------
  async createGuestSession(session) {
    if (isPostgresConfigured()) {
      const res = await query(
        `INSERT INTO guest_sessions (
           id, session_token_id, contact_number, otp_code_hash, otp_expires_at,
           otp_attempts, verification_mode, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          session.id,
          session.session_token_id,
          session.contact_number,
          session.otp_code_hash,
          session.otp_expires_at,
          session.otp_attempts || 0,
          session.verification_mode || 'SIMULATED_DEMO_OTP',
          session.status || 'PENDING_OTP'
        ]
      );
      return res.rows[0];
    }
    return db.guest_sessions.insert(session);
  },

  async findGuestSessionById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM guest_sessions WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.guest_sessions.findById(id);
  },

  async updateGuestSession(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      for (const key of ['otp_code_hash', 'otp_expires_at', 'otp_attempts', 'status', 'verified_at']) {
        if (updates[key] !== undefined) {
          fields.push(`${key} = $${idx++}`);
          values.push(updates[key]);
        }
      }
      fields.push(`updated_at = NOW()`);
      values.push(id);
      const res = await query(
        `UPDATE guest_sessions SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.guest_sessions.update(id, updates);
  },

  // --------------------------------------------------------------------------
  // Ambulances
  // --------------------------------------------------------------------------
  async findAmbulanceById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM ambulances WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.ambulances.findById(id);
  },

  async findAmbulanceByDriverUserId(driverUserId) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM ambulances WHERE driver_user_id = $1 LIMIT 1', [driverUserId]);
      return res.rows[0] || null;
    }
    return db.ambulances.findOne((a) => a.driver_user_id === driverUserId);
  },

  async findAllAmbulances() {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM ambulances ORDER BY id ASC');
      return res.rows;
    }
    return db.ambulances.find();
  },

  async updateAmbulance(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      const map = {
        availability_state: updates.availability_state ?? updates.status,
        latest_lat: updates.latest_lat ?? updates.latitude,
        latest_lng: updates.latest_lng ?? updates.longitude,
        gps_heading: updates.gps_heading ?? updates.heading,
        gps_speed_kmh: updates.gps_speed_kmh ?? updates.speed_kmh,
        gps_timestamp: updates.gps_timestamp
      };
      for (const [k, v] of Object.entries(map)) {
        if (v !== undefined) {
          fields.push(`${k} = $${idx++}`);
          values.push(v);
        }
      }
      if (fields.length === 0) return this.findAmbulanceById(id);
      fields.push(`updated_at = NOW()`);
      values.push(id);
      const res = await query(
        `UPDATE ambulances SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.ambulances.update(id, updates);
  },

  // --------------------------------------------------------------------------
  // Hospitals, Intersections & Simulated V2V Vehicles
  // --------------------------------------------------------------------------
  async findHospitals() {
    if (isPostgresConfigured()) {
      const res = await query('SELECT id, name, address, latitude, longitude, helpline, is_verified FROM hospitals ORDER BY id ASC');
      return res.rows;
    }
    return db.hospitals.find().map((h) => ({
      id: h.id,
      name: h.name,
      address: h.address,
      latitude: h.latitude,
      longitude: h.longitude,
      helpline: h.helpline,
      is_verified: h.is_verified ?? true
    }));
  },

  async findIntersections() {
    if (isPostgresConfigured()) {
      const res = await query(
        'SELECT id, name, latitude, longitude, approach_bearing, approach_label, device_id, is_verified FROM intersections ORDER BY id ASC'
      );
      return res.rows;
    }
    return db.intersections.find().map(({ device_secret_hash, ...safe }) => safe);
  },

  async findIntersectionByDeviceId(deviceId) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM intersections WHERE device_id = $1 LIMIT 1', [deviceId]);
      return res.rows[0] || null;
    }
    return db.intersections.findOne((i) => i.device_id === deviceId);
  },

  async findSimulatedVehicles() {
    if (isPostgresConfigured()) {
      const res = await query(
        'SELECT id, vehicle_label, make_model, device_id, latitude, longitude, heading, speed_kmh, gps_timestamp, is_simulated FROM simulated_vehicles ORDER BY id ASC'
      );
      return res.rows;
    }
    return db.simulated_vehicles.find().map(({ device_secret_hash, ...safe }) => safe);
  },

  async findSimulatedVehicleByDeviceId(deviceId) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM simulated_vehicles WHERE device_id = $1 LIMIT 1', [deviceId]);
      return res.rows[0] || null;
    }
    return db.simulated_vehicles.findOne((v) => v.device_id === deviceId);
  },

  // --------------------------------------------------------------------------
  // Emergency Requests & Trips
  // --------------------------------------------------------------------------
  async createEmergencyRequestAndTrip(reqRecord, tripRecord) {
    if (isPostgresConfigured()) {
      await query(
        `INSERT INTO emergency_requests (
           id, guest_session_id, requester_user_id, contact_number, patient_name,
           emergency_type, victim_count, pickup_lat, pickup_lng, pickup_address, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          reqRecord.id,
          reqRecord.guest_session_id || null,
          reqRecord.requester_user_id || null,
          reqRecord.contact_number,
          reqRecord.patient_name || null,
          reqRecord.emergency_type,
          reqRecord.victim_count || 1,
          reqRecord.pickup_lat,
          reqRecord.pickup_lng,
          reqRecord.pickup_address || null,
          reqRecord.status || 'REQUEST_CREATED'
        ]
      );
      const tripRes = await query(
        `INSERT INTO trips (
           id, request_id, guest_session_id, ambulance_id, hospital_id, state
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          tripRecord.id,
          reqRecord.id,
          tripRecord.guest_session_id || null,
          tripRecord.ambulance_id || null,
          tripRecord.hospital_id || null,
          tripRecord.state || 'REQUEST_CREATED'
        ]
      );
      return tripRes.rows[0];
    }
    db.emergency_requests.insert(reqRecord);
    return db.trips.insert(tripRecord);
  },

  async findTripById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM trips WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.trips.findById(id);
  },

  async findTripsForActor(auth) {
    if (isPostgresConfigured()) {
      if (auth.role === 'REQUESTER') {
        const res = await query(
          `SELECT * FROM trips WHERE guest_session_id = $1 ORDER BY created_at DESC`,
          [auth.guestSessionId]
        );
        return res.rows;
      }
      if (auth.role === 'DRIVER') {
        const res = await query(
          `SELECT * FROM trips WHERE ambulance_id = $1 ORDER BY created_at DESC`,
          [auth.ambulanceId]
        );
        return res.rows;
      }
      return [];
    }
    return db.trips.find((t) => {
      if (auth.role === 'REQUESTER') {
        return Boolean(auth.guestSessionId && t.guest_session_id === auth.guestSessionId);
      }
      if (auth.role === 'DRIVER') {
        return Boolean(auth.ambulanceId && (t.ambulance_id === auth.ambulanceId || t.ambulanceId === auth.ambulanceId));
      }
      return false;
    });
  },

  async updateTrip(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      for (const [k, v] of Object.entries(updates)) {
        if (['ambulance_id', 'hospital_id', 'state', 'accepted_at', 'pickup_confirmed_at', 'completed_at', 'total_distance_km'].includes(k)) {
          fields.push(`${k} = $${idx++}`);
          values.push(v);
        }
      }
      if (fields.length === 0) return this.findTripById(id);
      fields.push('updated_at = NOW()');
      values.push(id);
      const res = await query(
        `UPDATE trips SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.trips.update(id, updates);
  },

  // --------------------------------------------------------------------------
  // V2I / V2V Alerts, Offers, GPS & Audit Logs
  // --------------------------------------------------------------------------
  async findRequestById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM emergency_requests WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.emergency_requests.findById(id);
  },

  async updateEmergencyRequest(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      for (const k of ['status', 'cancellation_reason', 'cancelled_at']) {
        if (updates[k] !== undefined) {
          fields.push(`${k} = $${idx++}`);
          values.push(updates[k]);
        }
      }
      if (fields.length === 0) return this.findRequestById(id);
      fields.push('updated_at = NOW()');
      values.push(id);
      const res = await query(
        `UPDATE emergency_requests SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.emergency_requests.update(id, updates);
  },

  async createDispatchOffer(offer) {
    if (isPostgresConfigured()) {
      const res = await query(
        `INSERT INTO dispatch_offers (id, request_id, ambulance_id, offer_status, offered_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [offer.id, offer.request_id, offer.ambulance_id, offer.offer_status || 'SENT', offer.offered_at, offer.expires_at]
      );
      return res.rows[0];
    }
    return db.dispatch_offers.insert(offer);
  },

  async findDispatchOfferById(id) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM dispatch_offers WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    }
    return db.dispatch_offers.findById(id);
  },

  async findOffersByRequestId(requestId) {
    if (isPostgresConfigured()) {
      const res = await query('SELECT * FROM dispatch_offers WHERE request_id = $1 ORDER BY offered_at ASC', [requestId]);
      return res.rows;
    }
    return db.dispatch_offers.find((o) => o.request_id === requestId);
  },

  async findPendingOfferForAmbulance(ambulanceId) {
    if (isPostgresConfigured()) {
      const res = await query(
        `SELECT * FROM dispatch_offers WHERE ambulance_id = $1 AND offer_status = 'SENT' ORDER BY offered_at DESC LIMIT 1`,
        [ambulanceId]
      );
      return res.rows[0] || null;
    }
    const matches = db.dispatch_offers.find((o) => o.ambulance_id === ambulanceId && o.offer_status === 'SENT');
    return matches[matches.length - 1] || null;
  },

  async updateDispatchOffer(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      for (const k of ['offer_status', 'rejection_reason', 'responded_at']) {
        if (updates[k] !== undefined) {
          fields.push(`${k} = $${idx++}`);
          values.push(updates[k]);
        }
      }
      if (fields.length === 0) return this.findDispatchOfferById(id);
      values.push(id);
      const res = await query(
        `UPDATE dispatch_offers SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.dispatch_offers.update(id, updates);
  },

  async findActiveTripsList() {
    if (isPostgresConfigured()) {
      const res = await query(
        `SELECT * FROM trips WHERE state NOT IN ('COMPLETED', 'TRIP_SUMMARY_GENERATED', 'CANCELLED', 'EXPIRED') ORDER BY created_at DESC`
      );
      return res.rows;
    }
    return db.trips.find((t) => {
      const s = t.status || t.state;
      return !['COMPLETED', 'TRIP_SUMMARY_GENERATED', 'CANCELLED', 'EXPIRED'].includes(s);
    });
  },

  async upsertCorridorNodesForTrip(tripId, nextNodes) {
    db.data.corridor_nodes = (db.data.corridor_nodes || []).filter((n) => n.trip_id !== tripId);
    const normalized = (nextNodes || []).map((node, idx) => ({
      ...node,
      trip_id: tripId,
      node_key: node.node_key || `${tripId}-S${node.stage || 1}-J-0${node.sequence || idx + 1}`
    }));
    db.data.corridor_nodes.push(...normalized);
    db.persist();
    if (!isPostgresConfigured()) {
      db.trips.update(tripId, { nodes: normalized });
    }
    return normalized;
  },

  async findCorridorNodesForTrip(tripId) {
    const stored = db.corridor_nodes.find((n) => n.trip_id === tripId);
    if (stored.length > 0) return stored.sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
    const trip = await this.findTripById(tripId);
    return Array.isArray(trip?.nodes) ? trip.nodes : [];
  },

  async recordGpsUpdate(entry) {
    if (isPostgresConfigured()) {
      await query(
        `INSERT INTO gps_updates (id, entity_type, entity_id, trip_id, latitude, longitude, accuracy_m, heading, speed_kmh, source, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          entry.id,
          entry.entity_type || 'AMBULANCE',
          entry.entity_id,
          entry.trip_id || null,
          entry.latitude,
          entry.longitude,
          entry.accuracy_m ?? null,
          entry.heading ?? null,
          entry.speed_kmh ?? null,
          entry.source || 'DEVICE',
          entry.recorded_at || new Date().toISOString()
        ]
      );
      return entry;
    }
    return db.gps_updates.insert(entry);
  },

  async findActiveAlertForTarget(tripId, alertType, targetDeviceId) {
    if (isPostgresConfigured()) {
      const res = await query(
        `SELECT * FROM alert_events WHERE trip_id = $1 AND alert_type = $2 AND target_device_id = $3 AND state = 'ACTIVE' LIMIT 1`,
        [tripId, alertType, targetDeviceId]
      );
      return res.rows[0] || null;
    }
    return db.alert_events.findOne(
      (a) => a.trip_id === tripId && a.alert_type === alertType && a.target_device_id === targetDeviceId && a.state === 'ACTIVE'
    );
  },

  async saveAlertEvent(alert) {
    if (isPostgresConfigured()) {
      const res = await query(
        `INSERT INTO alert_events (id, alert_type, trip_id, ambulance_id, target_device_id, intersection_id, vehicle_id, approach_direction, distance_m, state, delivery_status, triggered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
        [
          alert.id,
          alert.alert_type,
          alert.trip_id,
          alert.ambulance_id,
          alert.target_device_id,
          alert.intersection_id || null,
          alert.vehicle_id || null,
          alert.approach_direction || null,
          alert.distance_m ?? null,
          alert.state || 'ACTIVE',
          alert.delivery_status || 'SENT',
          alert.triggered_at || new Date().toISOString()
        ]
      );
      return res.rows[0];
    }
    return db.alert_events.insert(alert);
  },

  async updateAlertEvent(id, updates) {
    if (isPostgresConfigured()) {
      const fields = [];
      const values = [];
      let idx = 1;
      for (const k of ['state', 'distance_m', 'approach_direction', 'cleared_at']) {
        if (updates[k] !== undefined) {
          fields.push(`${k} = $${idx++}`);
          values.push(updates[k]);
        }
      }
      if (fields.length === 0) return null;
      values.push(id);
      const res = await query(
        `UPDATE alert_events SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
        values
      );
      return res.rows[0] || null;
    }
    return db.alert_events.update(id, updates);
  },

  async findAlertsForDevice(deviceId) {
    if (isPostgresConfigured()) {
      const res = await query(
        'SELECT id, alert_type, trip_id, ambulance_id, target_device_id, intersection_id, vehicle_id, approach_direction, distance_m, state, triggered_at, cleared_at FROM alert_events WHERE target_device_id = $1 ORDER BY triggered_at DESC LIMIT 20',
        [deviceId]
      );
      return res.rows;
    }
    return db.alert_events.find((a) => a.target_device_id === deviceId).slice(-20).reverse();
  },

  async logAudit(entityType, entityId, action, actorRole, actorId, metadata = {}) {
    if (isPostgresConfigured()) {
      const id = `AUDIT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      await query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_role, actor_id, metadata_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [id, entityType, entityId, action, actorRole || null, actorId || 'SYSTEM', JSON.stringify(metadata)]
      );
      return;
    }
    db.logAudit(entityType, entityId, action, actorId, { actorRole, ...metadata });
  }
};

module.exports = repository;
