-- ============================================================================
-- CorridorX Prototype 1 — Milestone 1 Supabase / PostgreSQL Schema
-- Governing Spec: CorridorX Joint SRS v1.1 + Approved Project Decisions
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 1. Users (Drivers & Authenticated Roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('DRIVER', 'REQUESTER', 'V2V_DEVICE', 'V2I_DEVICE')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);

-- ----------------------------------------------------------------------------
-- 2. Guest Requester Sessions (Modular Simulated OTP Flow)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guest_sessions (
  id TEXT PRIMARY KEY,
  session_token_id TEXT NOT NULL UNIQUE,
  contact_number TEXT NOT NULL,
  otp_code_hash TEXT NOT NULL,
  otp_expires_at TIMESTAMPTZ NOT NULL,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  verification_mode TEXT NOT NULL DEFAULT 'SIMULATED_DEMO_OTP',
  status TEXT NOT NULL DEFAULT 'PENDING_OTP' CHECK (status IN ('PENDING_OTP', 'VERIFIED', 'EXPIRED', 'REVOKED')),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_token ON guest_sessions(session_token_id);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_contact ON guest_sessions(contact_number);

-- ----------------------------------------------------------------------------
-- 3. Registered Ambulances
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ambulances (
  id TEXT PRIMARY KEY,
  driver_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  vehicle_number TEXT NOT NULL UNIQUE,
  driver_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  category TEXT NOT NULL,
  equipment_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  availability_state TEXT NOT NULL DEFAULT 'OFFLINE' CHECK (availability_state IN ('OFFLINE', 'AVAILABLE', 'BUSY')),
  latest_lat DOUBLE PRECISION,
  latest_lng DOUBLE PRECISION,
  gps_accuracy_m DOUBLE PRECISION,
  gps_heading DOUBLE PRECISION,
  gps_speed_kmh DOUBLE PRECISION,
  gps_timestamp TIMESTAMPTZ,
  gps_source TEXT DEFAULT 'DEVICE',
  operator_agency TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ambulances_state ON ambulances(availability_state);
CREATE INDEX IF NOT EXISTS idx_ambulances_driver ON ambulances(driver_user_id);

-- ----------------------------------------------------------------------------
-- 4. Verified Pune Hospitals (No fake live ICU bed claims)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hospitals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  helpline TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. Verified Pune Intersections & V2I Notification Devices
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS intersections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  approach_bearing DOUBLE PRECISION NOT NULL,
  approach_label TEXT NOT NULL,
  device_id TEXT NOT NULL UNIQUE,
  device_secret_hash TEXT NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intersections_device ON intersections(device_id);

-- ----------------------------------------------------------------------------
-- 6. Simulated Connected Vehicles (V2V Maruti Suzuki Prototype)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS simulated_vehicles (
  id TEXT PRIMARY KEY,
  vehicle_label TEXT NOT NULL,
  make_model TEXT NOT NULL,
  device_id TEXT NOT NULL UNIQUE,
  device_secret_hash TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  heading DOUBLE PRECISION DEFAULT 0,
  speed_kmh DOUBLE PRECISION DEFAULT 0,
  gps_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. Emergency Requests
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emergency_requests (
  id TEXT PRIMARY KEY,
  guest_session_id TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL,
  requester_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  contact_number TEXT NOT NULL,
  patient_name TEXT,
  emergency_type TEXT NOT NULL,
  victim_count INTEGER NOT NULL CHECK (victim_count >= 1),
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  pickup_address TEXT,
  status TEXT NOT NULL DEFAULT 'REQUEST_CREATED' CHECK (
    status IN (
      'REQUEST_CREATED',
      'SEARCHING_FOR_AMBULANCE',
      'REQUEST_SENT',
      'ACCEPTED',
      'CANCELLED',
      'EXPIRED',
      'COMPLETED'
    )
  ),
  cancellation_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_requests_guest ON emergency_requests(guest_session_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON emergency_requests(status);

-- ----------------------------------------------------------------------------
-- 8. Trips (Authoritative 11-State Lifecycle)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE REFERENCES emergency_requests(id) ON DELETE CASCADE,
  guest_session_id TEXT REFERENCES guest_sessions(id) ON DELETE SET NULL,
  ambulance_id TEXT REFERENCES ambulances(id) ON DELETE SET NULL,
  hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL,
  custom_hospital_name TEXT,
  custom_hospital_lat DOUBLE PRECISION,
  custom_hospital_lng DOUBLE PRECISION,
  state TEXT NOT NULL DEFAULT 'REQUEST_CREATED' CHECK (
    state IN (
      'REQUEST_CREATED',
      'SEARCHING_FOR_AMBULANCE',
      'REQUEST_SENT',
      'ACCEPTED',
      'EN_ROUTE_TO_PICKUP',
      'PICKUP_CONFIRMED',
      'HOSPITAL_SELECTION',
      'EN_ROUTE_TO_HOSPITAL',
      'COMPLETED',
      'TRIP_SUMMARY_GENERATED',
      'REJECTED',
      'CANCELLED',
      'EXPIRED'
    )
  ),
  accepted_at TIMESTAMPTZ,
  pickup_confirmed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  total_distance_km DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trips_state ON trips(state);
CREATE INDEX IF NOT EXISTS idx_trips_ambulance ON trips(ambulance_id);
CREATE INDEX IF NOT EXISTS idx_trips_guest ON trips(guest_session_id);

-- ----------------------------------------------------------------------------
-- 9. Dispatch Offers (20s Response Timeout & Fallback Tracking)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dispatch_offers (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES emergency_requests(id) ON DELETE CASCADE,
  ambulance_id TEXT NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE,
  offer_status TEXT NOT NULL DEFAULT 'SENT' CHECK (offer_status IN ('SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED')),
  rejection_reason TEXT,
  offered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_offers_req_status ON dispatch_offers(request_id, offer_status);
CREATE INDEX IF NOT EXISTS idx_offers_amb_status ON dispatch_offers(ambulance_id, offer_status);

-- ----------------------------------------------------------------------------
-- 10. GPS Updates History
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS gps_updates (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('AMBULANCE', 'SIMULATED_VEHICLE')),
  entity_id TEXT NOT NULL,
  trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy_m DOUBLE PRECISION,
  heading DOUBLE PRECISION,
  speed_kmh DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT 'DEVICE' CHECK (source IN ('DEVICE', 'SIMULATION')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gps_entity_time ON gps_updates(entity_id, recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 11. V2V & V2I Alert Events
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('V2V', 'V2I')),
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  ambulance_id TEXT NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE,
  target_device_id TEXT NOT NULL,
  intersection_id TEXT REFERENCES intersections(id) ON DELETE SET NULL,
  vehicle_id TEXT REFERENCES simulated_vehicles(id) ON DELETE SET NULL,
  approach_direction TEXT,
  distance_m DOUBLE PRECISION,
  state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE', 'PASSED', 'EXPIRED', 'CLEARED')),
  delivery_status TEXT DEFAULT 'SENT',
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cleared_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_alerts_device_state ON alert_events(target_device_id, state);
CREATE INDEX IF NOT EXISTS idx_alerts_trip_type ON alert_events(trip_id, alert_type);

-- ----------------------------------------------------------------------------
-- 12. Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_role TEXT,
  actor_id TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

COMMIT;
