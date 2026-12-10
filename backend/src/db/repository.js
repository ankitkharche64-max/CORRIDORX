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
  // V2I / V2V Alerts & Audit Logs
  // --------------------------------------------------------------------------
  async findAlertsForDevice(deviceId) {
    if (isPostgresConfigured()) {
      const res = await query(
        'SELECT id, alert_type, trip_id, ambulance_id, target_device_id, intersection_id, vehicle_id, approach_direction, distance_m, state, triggered_at, cleared_at FROM alert_events WHERE target_device_id = $1 ORDER BY triggered_at DESC LIMIT 20',
        [deviceId]
      );
      return res.rows;
    }
    return db.alert_events.find((a) => a.target_device_id === deviceId);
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
