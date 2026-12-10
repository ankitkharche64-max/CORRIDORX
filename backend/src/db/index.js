const fs = require('fs');
const path = require('path');
const config = require('../config');
const { generateSeedData } = require('./seedData');

class Database {
  constructor() {
    this.dbPath = path.resolve(process.cwd(), config.dbFilePath || './data/database.json');
    this.data = null;
    this.init();
  }

  init() {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (!fs.existsSync(this.dbPath)) {
      this.data = generateSeedData();
      this.ensureEntityCollections();
      this.persist();
      console.log(`[DB] Database initialized and seeded at ${this.dbPath}`);
    } else {
      try {
        const raw = fs.readFileSync(this.dbPath, 'utf8');
        this.data = JSON.parse(raw);
        this.ensureEntityCollections();
        console.log(`[DB] Database loaded from ${this.dbPath}`);
      } catch (err) {
        console.error('[DB] Error loading database file, re-seeding...', err);
        this.data = generateSeedData();
        this.ensureEntityCollections();
        this.persist();
      }
    }
  }

  ensureEntityCollections() {
    const requiredCollections = [
      'users',
      'guest_sessions',
      'customers',
      'drivers',
      'ambulances',
      'hospitals',
      'intersections',
      'simulated_vehicles',
      'emergency_requests',
      'dispatch_offers',
      'trips',
      'gps_updates',
      'locations',
      'corridor_nodes',
      'corridor_events',
      'digital_boards',
      'board_events',
      'alert_events',
      'hospital_status',
      'notifications',
      'audit_logs'
    ];

    requiredCollections.forEach(col => {
      if (!this.data[col]) {
        this.data[col] = [];
      }
    });

    // Ensure Milestone 1 Prototype 1 baseline records exist without overwriting existing data
    this.ensureMilestone1Baseline();

    // Populate routeNodes alias if corridor_nodes is empty
    if (this.data.routeNodes && this.data.routeNodes.length > 0 && this.data.corridor_nodes.length === 0) {
      this.data.corridor_nodes = [...this.data.routeNodes];
    }
    // Populate digitalBoards alias if digital_boards is empty
    if (this.data.digitalBoards && this.data.digitalBoards.length > 0 && this.data.digital_boards.length === 0) {
      this.data.digital_boards = [...this.data.digitalBoards];
    }
  }

  ensureMilestone1Baseline() {
    const bcrypt = require('bcryptjs');
    let mutated = false;
    const defaultPassHash = '$2a$10$/RJy.ic4iDzoB0tvMo4WWe3RtMONz.T0Ad3.zW9oYrDqgIiThGTHG';
    const v2iHash = '$2a$10$qVdw2At4da8F6d5px4kO7.uo8RiuiRmR7W.W3VLAUIASHMqchy4.S';
    const v2vHash = '$2a$10$O/7QUAQy9Kbo0D.jRtnl.eQvKl3Ea8FUV1RDfhN.SpV6qvZPRf8ly';

    const driverSeeds = [
      { id: 'USER-DRV-01', name: 'Rajesh Shinde (Driver)', phone: '+91 98220 14892', email: 'rajesh.pilot@ems-pune.gov.in', role: 'DRIVER', ambulance_id: 'AMB-102' },
      { id: 'USER-DRV-02', name: 'Amit Deshmukh (Driver)', phone: '+91 98901 55432', email: 'amit.pilot@ems-pune.gov.in', role: 'DRIVER', ambulance_id: 'AMB-205' },
      { id: 'USER-DRV-03', name: 'Suresh Patil (Driver)', phone: '+91 97654 32109', email: 'suresh.pilot@ems-pune.gov.in', role: 'DRIVER', ambulance_id: 'AMB-309' }
    ];
    for (const d of driverSeeds) {
      let driverUser = this.data.users.find(u => u.id === d.id || u.email === d.email || u.phone === d.phone);
      if (!driverUser) {
        driverUser = {
          ...d,
          password_hash: defaultPassHash,
          is_active: true,
          createdAt: new Date().toISOString()
        };
        this.data.users.push(driverUser);
        mutated = true;
      } else if (driverUser.is_active === undefined) {
        driverUser.is_active = true;
        mutated = true;
      }
      const amb = this.data.ambulances.find(a => a.id === d.ambulance_id);
      if (amb && amb.driver_user_id !== driverUser.id) {
        amb.driver_user_id = driverUser.id;
        mutated = true;
      }
    }

    if (this.data.intersections.length === 0) {
      this.data.intersections.push(
        { id: 'INT-01', name: 'Karve Road / Kothrud Stand Junction', latitude: 18.5065, longitude: 73.8118, approach_bearing: 72, approach_label: 'Eastbound along Karve Rd', device_id: 'V2I-DEV-01', device_secret_hash: v2iHash, is_verified: true },
        { id: 'INT-02', name: 'Nal Stop Flyover Junction', latitude: 18.5088, longitude: 73.8208, approach_bearing: 78, approach_label: 'Eastbound via Nal Stop', device_id: 'V2I-DEV-02', device_secret_hash: v2iHash, is_verified: true },
        { id: 'INT-03', name: 'Mhatre Bridge River Cross Intersection', latitude: 18.5062, longitude: 73.8258, approach_bearing: 125, approach_label: 'Southeast toward Erandwane', device_id: 'V2I-DEV-03', device_secret_hash: v2iHash, is_verified: true },
        { id: 'INT-04', name: 'Erandwane DP Road Feeder Junction', latitude: 18.5036, longitude: 73.8275, approach_bearing: 145, approach_label: 'Southeast toward Hospital Rd', device_id: 'V2I-DEV-04', device_secret_hash: v2iHash, is_verified: true }
      );
      mutated = true;
    }

    if (this.data.simulated_vehicles.length === 0) {
      this.data.simulated_vehicles.push({
        id: 'SIM-MARUTI-01',
        vehicle_label: 'Maruti Suzuki Demo Vehicle 01',
        make_model: 'Maruti Suzuki Dzire (Simulated V2V)',
        device_id: 'V2V-DEV-01',
        device_secret_hash: v2vHash,
        latitude: 18.5072,
        longitude: 73.8152,
        heading: 75,
        speed_kmh: 30,
        gps_timestamp: new Date().toISOString(),
        is_simulated: true
      });
      mutated = true;
    }

    if (mutated && bcrypt) {
      this.persist();
    }
  }

  persist() {
    try {
      fs.writeFileSync(this.dbPath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (err) {
      console.error('[DB] Failed to persist database to disk:', err);
    }
  }

  // Generic collection helpers (simulates SQL table operations)
  collection(name) {
    if (!this.data[name]) {
      this.data[name] = [];
    }
    return {
      find: (predicate = () => true) => {
        return this.data[name].filter(predicate);
      },
      findOne: (predicate) => {
        return this.data[name].find(predicate) || null;
      },
      findById: (id) => {
        return this.data[name].find(item => item.id === id) || null;
      },
      insert: (record) => {
        const enrichedRecord = {
          ...record,
          created_at: record.created_at || new Date().toISOString()
        };
        this.data[name].push(enrichedRecord);
        this.persist();
        return enrichedRecord;
      },
      update: (id, updates) => {
        const index = this.data[name].findIndex(item => item.id === id);
        if (index === -1) return null;
        this.data[name][index] = { 
          ...this.data[name][index], 
          ...updates, 
          updated_at: new Date().toISOString() 
        };
        this.persist();
        return this.data[name][index];
      },
      delete: (id) => {
        const index = this.data[name].findIndex(item => item.id === id);
        if (index === -1) return false;
        this.data[name].splice(index, 1);
        this.persist();
        return true;
      }
    };
  }

  // Audit Logging
  logAudit(entityType, entityId, action, actorId = 'SYSTEM', metadata = {}) {
    return this.audit_logs.insert({
      id: `AUDIT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      entity_type: entityType,
      entity_id: entityId,
      action,
      actor_id: actorId,
      metadata_json: JSON.stringify(metadata),
      created_at: new Date().toISOString()
    });
  }

  // State Transition Logger for Trips
  recordTripTransition(tripId, fromStatus, toStatus, metadata = {}) {
    this.logAudit('TRIP', tripId, `STATUS_TRANSITION: ${fromStatus} -> ${toStatus}`, metadata.actorId || 'SYSTEM', metadata);
    return this.corridor_events.insert({
      id: `EVENT-${Date.now()}`,
      trip_id: tripId,
      event_type: 'TRIP_STATUS_CHANGED',
      from_status: fromStatus,
      to_status: toStatus,
      metadata_json: JSON.stringify(metadata),
      created_at: new Date().toISOString()
    });
  }

  // Explicit Collection Getters
  get users() { return this.collection('users'); }
  get guest_sessions() { return this.collection('guest_sessions'); }
  get customers() { return this.collection('customers'); }
  get drivers() { return this.collection('drivers'); }
  get ambulances() { return this.collection('ambulances'); }
  get hospitals() { return this.collection('hospitals'); }
  get intersections() { return this.collection('intersections'); }
  get simulated_vehicles() { return this.collection('simulated_vehicles'); }
  get emergency_requests() { return this.collection('emergency_requests'); }
  get dispatch_offers() { return this.collection('dispatch_offers'); }
  get trips() { return this.collection('trips'); }
  get gps_updates() { return this.collection('gps_updates'); }
  get locations() { return this.collection('locations'); }
  get corridor_nodes() { return this.collection('corridor_nodes'); }
  get routeNodes() { return this.collection('corridor_nodes'); }
  get corridor_events() { return this.collection('corridor_events'); }
  get digital_boards() { return this.collection('digital_boards'); }
  get digitalBoards() { return this.collection('digital_boards'); }
  get board_events() { return this.collection('board_events'); }
  get alert_events() { return this.collection('alert_events'); }
  get hospital_status() { return this.collection('hospital_status'); }
  get notifications() { return this.collection('notifications'); }
  get audit_logs() { return this.collection('audit_logs'); }
}

const db = new Database();
module.exports = db;
