-- ============================================================================
-- CorridorX Prototype 1 — Initial Pune Baseline Seed (Idempotent)
-- Note: Default dev password hash corresponds to 'corridorx123' (drivers)
-- and device passcodes 'corridorx-v2i' / 'corridorx-v2v' (demo devices).
-- ============================================================================

BEGIN;

-- Drivers (test accounts only; bcrypt hash for 'corridorx123')
INSERT INTO users (id, name, phone, email, password_hash, role, is_active)
VALUES
  ('USER-DRV-01', 'Rajesh Shinde (Driver)', '+91 98220 14892', 'rajesh.pilot@ems-pune.gov.in', '$2a$10$/RJy.ic4iDzoB0tvMo4WWe3RtMONz.T0Ad3.zW9oYrDqgIiThGTHG', 'DRIVER', TRUE),
  ('USER-DRV-02', 'Amit Deshmukh (Driver)', '+91 98901 55432', 'amit.pilot@ems-pune.gov.in', '$2a$10$/RJy.ic4iDzoB0tvMo4WWe3RtMONz.T0Ad3.zW9oYrDqgIiThGTHG', 'DRIVER', TRUE),
  ('USER-DRV-03', 'Suresh Patil (Driver)', '+91 97654 32109', 'suresh.pilot@ems-pune.gov.in', '$2a$10$/RJy.ic4iDzoB0tvMo4WWe3RtMONz.T0Ad3.zW9oYrDqgIiThGTHG', 'DRIVER', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Registered Ambulances
INSERT INTO ambulances (id, driver_user_id, vehicle_number, driver_name, phone, category, equipment_json, availability_state, latest_lat, latest_lng, gps_source, operator_agency)
VALUES
  ('AMB-102', 'USER-DRV-01', 'MH 12 QX 4521', 'Rajesh Shinde', '+91 98220 14892', 'ALS', '["Ventilator","Defibrillator","Monitor","Oxygen"]'::jsonb, 'OFFLINE', 18.5085, 73.8180, 'SIMULATION', 'Pune EMS Demo Fleet'),
  ('AMB-205', 'USER-DRV-02', 'MH 12 RN 8812', 'Amit Deshmukh', '+91 98901 55432', 'TRAUMA', '["Oxygen","AED","Trauma Kit"]'::jsonb, 'OFFLINE', 18.5145, 73.8340, 'SIMULATION', 'Sanjeevani Demo Fleet'),
  ('AMB-309', 'USER-DRV-03', 'MH 14 TC 1009', 'Suresh Patil', '+91 97654 32109', 'BLS', '["Oxygen","Stretcher","First Aid"]'::jsonb, 'OFFLINE', 18.4980, 73.8050, 'SIMULATION', 'Apex Care Demo Fleet')
ON CONFLICT (id) DO NOTHING;

-- Initial Pune Hospitals (verified coordinates; no fake live ICU capacity)
INSERT INTO hospitals (id, name, address, latitude, longitude, helpline, is_verified)
VALUES
  ('HOSP-01', 'Deenanath Mangeshkar Hospital & Research Center', 'Erandwane, Near Mhatre Bridge, Pune 411004', 18.5020, 73.8290, '+91 20 4015 1000', TRUE),
  ('HOSP-02', 'Sahyadri Super Speciality Hospital', 'Plot No. 30 C, Karve Rd, Deccan Gymkhana, Pune 411004', 18.5132, 73.8378, '+91 20 6721 3000', TRUE),
  ('HOSP-03', 'MAI Mangeshkar Hospital', 'Survey No. 11/1, Mumbai Bangalore Highway, Warje, Pune 411058', 18.4835, 73.7990, '+91 20 4054 1000', TRUE),
  ('HOSP-04', 'Ruby Hall Clinic', '40 Sassoon Road, Sangamvadi, Pune 411001', 18.5310, 73.8745, '+91 20 6645 5100', TRUE),
  ('HOSP-05', 'Poona Hospital & Research Centre', '27, Ganeshmala, Sadashiv Peth, Pune 411030', 18.5115, 73.8480, '+91 20 2433 1707', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Initial Pune Intersections & Assigned V2I Devices (bcrypt hash for 'corridorx-v2i')
INSERT INTO intersections (id, name, latitude, longitude, approach_bearing, approach_label, device_id, device_secret_hash, is_verified)
VALUES
  ('INT-01', 'Karve Road / Kothrud Stand Junction', 18.5065, 73.8118, 72.0, 'Eastbound along Karve Rd', 'V2I-DEV-01', '$2a$10$qVdw2At4da8F6d5px4kO7.uo8RiuiRmR7W.W3VLAUIASHMqchy4.S', TRUE),
  ('INT-02', 'Nal Stop Flyover Junction', 18.5088, 73.8208, 78.0, 'Eastbound via Nal Stop', 'V2I-DEV-02', '$2a$10$qVdw2At4da8F6d5px4kO7.uo8RiuiRmR7W.W3VLAUIASHMqchy4.S', TRUE),
  ('INT-03', 'Mhatre Bridge River Cross Intersection', 18.5062, 73.8258, 125.0, 'Southeast toward Erandwane', 'V2I-DEV-03', '$2a$10$qVdw2At4da8F6d5px4kO7.uo8RiuiRmR7W.W3VLAUIASHMqchy4.S', TRUE),
  ('INT-04', 'Erandwane DP Road Feeder Junction', 18.5036, 73.8275, 145.0, 'Southeast toward Hospital Rd', 'V2I-DEV-04', '$2a$10$qVdw2At4da8F6d5px4kO7.uo8RiuiRmR7W.W3VLAUIASHMqchy4.S', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Simulated Maruti Suzuki Connected Vehicle (V2V Prototype; bcrypt hash for 'corridorx-v2v')
INSERT INTO simulated_vehicles (id, vehicle_label, make_model, device_id, device_secret_hash, latitude, longitude, heading, speed_kmh, is_simulated)
VALUES
  ('SIM-MARUTI-01', 'Maruti Suzuki Demo Vehicle 01', 'Maruti Suzuki Dzire (Simulated V2V)', 'V2V-DEV-01', '$2a$10$O/7QUAQy9Kbo0D.jRtnl.eQvKl3Ea8FUV1RDfhN.SpV6qvZPRf8ly', 18.5072, 73.8152, 75.0, 30.0, TRUE)
ON CONFLICT (id) DO NOTHING;

COMMIT;
