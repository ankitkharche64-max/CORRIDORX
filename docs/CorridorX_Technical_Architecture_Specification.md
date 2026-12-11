# CorridorX — Complete Technical Architecture & Technology Specification

**Version:** Prototype 1  
**Workspace:** `corridorx-v2` (Git branch: `feature/milestone-1-foundation`)  
**Governing Spec:** CorridorX Joint SRS v1.1 + Approved Prototype Decisions

---

## 1. System Architecture Overview

CorridorX is a multi-device emergency mobility and corridor advisory platform connecting **four distinct role interfaces** over a single authoritative **Node.js + Express + Socket.IO** coordination backend:

1. **Device 1 — Requester / Patient (`REQUESTER`)**: Guest OTP onboarding, GPS/map pickup confirmation, emergency category & victim count submission, automated dispatch tracking, live ambulance map & ETA, pre-pickup cancellation, trip completion summary.
2. **Device 2 — Ambulance Driver (`DRIVER`)**: Authenticated driver cockpit, `AVAILABLE` / `OFFLINE` / `BUSY` duty transitions, 20-second dispatch offer acceptance/rejection, live foreground GPS / route telemetry transmission, pickup arrival & boarding confirmation, OSRM road-distance hospital ranking selection, Stage 2 emergency run, and trip completion.
3. **Device 3 — Connected Vehicle (`V2V_DEVICE`)**: Google Maps-style navigation interface (`V2V-DEV-01` / `SIM-MARUTI-01`) consuming real-time ambulance coordinates to surface contextual proximity warnings within **300 metres** and automatically clear upon passage or stale GPS.
4. **Device 4 — Traffic Intersection Advisory Monitor (`V2I_DEVICE`)**: Advisory alert-only roadside displays (`V2I-DEV-01`..`V2I-DEV-04`) showing **200-metre** aligned intersection approach alerts and **200–450 m** corridor-wide junction panels (`J-01`..`J-04`), transitioning through `UPCOMING` → `PREPARING` → `ACTIVE` → `PASSED`.

```mermaid
flowchart LR
  D1["Requester App (React + MapLibre)"] <-->|"REST + Socket.IO (JWT)"| BE["Node.js / Express + Socket.IO Engine"]
  D2["Driver Cockpit (React + MapLibre)"] <-->|"REST + Telemetry (~3s) + JWT"| BE
  BE -->|"v2v:alert / v2v:cleared (<=300m, Zero PII)"| D3["V2V Navigation Display (React + MapLibre)"]
  BE -->|"v2i:alert / v2i:junction-alerts (Zero PII)"| D4["V2I Alert Display (React)"]
  BE <-->|"Repository Layer"| DB["Supabase PostgreSQL (pg) / Local JSON Fallback"]
  BE <-->|"Road Geometry & Table Matrix"| OSRM["OSRM Routing API (router.project-osrm.org)"]
  D1 & D2 & D3 -->|"Vector Styles & Geocoding"| GEO["Geoapify / OSM CARTO Voyager"]
```

---

## 2. Frontend Technology Stack (`frontend/`)

| Layer | Technology / Package | Version (`package.json`) | Purpose |
|---|---|---|---|
| **UI Framework** | React & React DOM | `^18.3.1` | Component architecture, hooks, Context state |
| **Build Tool / Dev Server** | Vite & `@vitejs/plugin-react` | `^5.4.6` / `^4.3.1` | ES module bundling, HMR dev proxy on port `5173` |
| **Routing** | `react-router-dom` | `^6.26.2` | Role-gated SPA routes (`ProtectedRoute`) |
| **Styling** | Tailwind CSS, PostCSS, Autoprefixer | `^3.4.11` / `^10.4.20` / `^8.4.47` | Responsive mobile & laptop UI classes |
| **Class Utilities** | `clsx`, `tailwind-merge` | `^2.1.1` / `^2.5.2` | Conditional class merging |
| **Icons** | `lucide-react` | `^0.441.0` | Vector iconography |
| **Maps Engine** | `maplibre-gl` | `^6.11.2` | Hardware-accelerated vector tile maps & markers (custom Web Worker via `maplibreWorker.js`) |
| **Map Providers** | Geoapify (`osm-bright`), OpenStreetMap / CARTO Voyager fallback | External / Env-configured | Map styles, address autocomplete, place search (`VITE_GEOAPIFY_API_KEY`) |
| **Real-Time Client** | `socket.io-client` | `^4.8.4` | Authenticated WebSocket event subscriptions & driver telemetry emission |
| **Browser Geolocation** | HTML5 `navigator.geolocation` | Browser Web API | Foreground device GPS (`watchPosition` / freshness checks) in `useLiveLocation.js` |
| **Legacy Packages Present** | `leaflet`, `react-leaflet`, `@googlemaps/js-api-loader`, `@vis.gl/react-google-maps` | `^1.9.4`, `^4.2.1`, `^2.1.3`, `^1.10.1` | Retained in dependencies; active maps use MapLibre GL |

### Frontend Entry Points & Pages
- `/login` — `LoginPage.jsx` (4-role gateway: Simulated Demo OTP, Driver login, V2V & V2I device login).
- `/requester` (`/customer`, `/customer/request`, `/customer/ambulances`, `/customer/hospitals`, `/customer/emergency`) — `CustomerDashboard.jsx`, `EmergencyRequestPage.jsx`, `ActiveEmergencyPage.jsx`, `OlaRideDrawer.jsx`, `CorridorTimeline.jsx`, `SimulationController.jsx`.
- `/driver` (`/ambulance`) — `AmbulanceOperatorDashboard.jsx`.
- `/v2v` — `V2VDashboardPage.jsx` (clean Google Maps-style navigation overlay).
- `/v2i/:deviceId` — `V2IDashboardPage.jsx` (advisory alert-only screen + per-junction cards `J-01..J-04`).

---

## 3. Backend Technology Stack (`backend/`)

| Layer | Technology / Package | Version (`package.json`) | Purpose |
|---|---|---|---|
| **Runtime** | Node.js | CommonJS (`src/server.js`) | Async event-driven server runtime |
| **HTTP Server** | `express` | `^4.19.2` | RESTful API routing & middleware |
| **WebSockets** | `socket.io` | `^4.7.5` | Real-time bidirectional room broadcasts |
| **Authentication** | `jsonwebtoken` | `^9.0.2` | Signed JWT tokens carrying role & scope claims |
| **Password / OTP Hashing** | `bcryptjs` | `^2.4.3` | Hashed driver passwords, device secrets, and demo OTP codes |
| **Database Driver** | `pg` (node-postgres) | `^8.23.1` | PostgreSQL / Supabase connection & migrations |
| **CORS Middleware** | `cors` | `^2.8.5` | Origin validation (`localhost`/`127.0.0.1` and `CLIENT_ORIGIN`) |
| **Config Loader** | `dotenv` | `^16.4.5` | Loads `backend/.env` environment variables |

### Core Backend Services
1. **`dispatchService.js`**:
   - **Emergency-to-Capability Mapping (`CATEGORY_CAPABILITY_MAP`)**:
     - `CARDIAC`, `STROKE` → `['ALS']`
     - `TRAUMA`, `BURN` → `['TRAUMA', 'ALS']`
     - `RESPIRATORY`, `PEDIATRIC`, `OTHER` → `['ALS', 'TRAUMA', 'BLS']`
   - Sequential **20-second dispatch offer timeout** (`OFFER_TIMEOUT_MS = 20000`) with automatic cascade to next eligible unit on reject/expiry and atomic in-memory lock (`acceptLocks`) preventing dual-driver acceptance.
2. **`routingService.js`**:
   - **`computeRoadRoute`**: Queries `https://router.project-osrm.org/route/v1/driving/...` (`overview=full&geometries=geojson`) for Stage 1 (ambulance → pickup) and Stage 2 (pickup → hospital) real road waypoints.
   - **`rankHospitalsByRoadDistance`**: Queries OSRM Table API (`annotations=distance,duration`) to strictly rank top-5 verified Pune hospitals by road distance.
   - **`buildCorridorNodesForRoute`**: Places `J-01`..`J-04` junctions along 25%/50%/75%/end road waypoints, deduplicating verified V2I intersections within 220 m (`usedInterIds`).
   - **`evaluateV2VApproach`**: Computes Haversine distance (`<= 300 m`), ambulance GPS staleness rejection (`> 15,000 ms`), relative side (`from behind`, `from your right`, `from your left`, `ahead`), and cross-approach heading check.
   - **`checkRouteDeviation`**: Detects off-route divergence (`> 150 m`).
3. **`corridorEngine.js` (Socket.IO Real-Time Engine)**:
   - Verifies JWT during Socket.IO handshake (`io.use`) and restricts `join:trip`, `join:ambulance`, `join:v2v`, `join:v2i` by role/ownership.
   - Guards incoming telemetry against non-finite inputs, stale timestamps, out-of-order packets, and teleport jumps (`> 180 km/h` over `> 300 m`).
   - Evaluates unified corridor junction state transitions (`UPCOMING` → `PREPARING` at `450 m` → `ACTIVE` at `200 m` → `PASSED` at `55 m` or passed waypoint index, with `80°` curve tolerance / `wpRemaining` route guard).
   - Emits zero-PII V2V alerts (`<= 300 m`), per-intersection V2I alerts (`<= 200 m` & `<= 45°` aligned approach), and corridor-wide `v2i:junction-alerts`.

---

## 4. Database Schema (`001_milestone1_schema.sql`)

Dual-mode persistence via [repository.js](file:///C:/Users/shrey/.gemini/antigravity/scratch/corridorx-v2/backend/src/db/repository.js) supporting **Supabase PostgreSQL (`pg`)** when `DATABASE_URL` is configured or **local JSON storage** (`LOCAL_JSON_FALLBACK` in dev):

| # | Table Name | Key Columns & Purpose |
|---|---|---|
| 1 | `schema_migrations` | Tracks applied SQL migration versions (`version`, `applied_at`). |
| 2 | `users` | Authenticated drivers/actors (`id`, `name`, `phone`, `email`, `password_hash`, `role`). |
| 3 | `guest_sessions` | Modular guest OTP sessions (`session_token_id`, `contact_number`, `otp_code_hash`, `otp_expires_at`, `verification_mode = 'SIMULATED_DEMO_OTP'`, `status`). |
| 4 | `ambulances` | Registered fleet (`id`, `driver_user_id`, `vehicle_number`, `category`, `availability_state`, `latest_lat`, `latest_lng`, `gps_accuracy_m`, `gps_heading`, `gps_speed_kmh`, `gps_timestamp`). |
| 5 | `hospitals` | Verified Pune hospitals (`id`, `name`, `address`, `latitude`, `longitude`, `helpline`, `is_verified`). *(No simulated live ICU bed counts).* |
| 6 | `intersections` | Verified V2I junctions (`id`, `name`, `latitude`, `longitude`, `approach_bearing`, `approach_label`, `device_id`, `device_secret_hash`). |
| 7 | `simulated_vehicles` | Simulated V2V connected vehicles (`id`, `vehicle_label`, `make_model`, `device_id`, `latitude`, `longitude`, `heading`, `speed_kmh`). |
| 8 | `emergency_requests` | Emergency intake (`guest_session_id`, `emergency_type`, `victim_count`, `pickup_lat`, `pickup_lng`, `status`, `cancellation_reason`). |
| 9 | `trips` | Authoritative 11-state lifecycle (`request_id`, `guest_session_id`, `ambulance_id`, `hospital_id`, `state`, `accepted_at`, `pickup_confirmed_at`, `completed_at`, `total_distance_km`). |
| 10 | `dispatch_offers` | 20s offer lifecycle & rejections/expiries (`request_id`, `ambulance_id`, `offer_status`, `rejection_reason`, `expires_at`). |
| 11 | `gps_updates` | Telemetry audit log (`entity_type`, `entity_id`, `trip_id`, `latitude`, `longitude`, `accuracy_m`, `heading`, `speed_kmh`, `source`). |
| 12 | `alert_events` | V2V/V2I notifications (`alert_type`, `trip_id`, `ambulance_id`, `target_device_id`, `approach_direction`, `distance_m`, `state`). |
| 13 | `audit_logs` | Security and lifecycle audit trail (`entity_type`, `entity_id`, `action`, `actor_role`, `actor_id`, `metadata_json`). |

---

## 5. REST API Endpoints & Socket.IO Events

### REST Endpoints
- **Health:** `GET /health`, `GET /api/health`, `GET /api/integrations/health`
- **Auth (`/api/auth`):** `POST /guest/request-otp`, `POST /guest/verify-otp`, `POST /driver/login`, `POST /device/login`, `GET /me`
- **Trips (`/api/trips`):**
  - Requester (`REQUESTER`): `POST /request`, `POST /:id/cancel`
  - Scoped Read (`REQUESTER`, `DRIVER`): `GET /active`, `GET /:id`, `GET /:id/corridor`
  - Driver (`DRIVER`): `POST /:id/respond`, `POST /:id/select-ambulance`, `POST /:id/select-hospital`, `PATCH /:id/status`
  - Excluded (Prototype 1): `POST /qr-session` (`410 Gone`)
- **Ambulances (`/api/ambulances`):** `GET /nearby` (`DRIVER`, `REQUESTER`), `GET /:id` (`DRIVER`), `PATCH /:id/status` (`DRIVER`)
- **Hospitals (`/api/hospitals`):** `GET /ranked` (OSRM road-distance ranking), `GET /`, `GET /nearby`, `GET /search`, `GET /:id` (`PATCH /:id/beds` & `PATCH /:id/status` return `410 Gone`)
- **Devices (`/api/devices`):** `GET /catalog`, `GET /v2i/:deviceId/alerts` (`V2I_DEVICE` own-device only), `GET /v2v/:deviceId/status` (`V2V_DEVICE` own-device only)

### Socket.IO Events
- **Client → Server:** `join:trip`, `join:ambulance`, `join:v2v`, `join:v2i`, `ambulance:telemetry`, `ambulance:status`
- **Server → Client:**
  - Dispatch & Sync: `dispatch:offer`, `dispatch:offerCleared`, `dispatch:searching`, `dispatch:unavailable`, `trip:created`, `trip:assigned`, `trip:synced`, `trip:statusChanged`, `trip:cancelled`, `trip:completed`
  - Live Telemetry & Corridor: `trip:locationUpdated`, `trip:etaUpdated`, `corridor:node-update`
  - Zero-PII Vehicle/Intersection Alerts: `v2v:alert`, `v2v:cleared`, `v2i:alert`, `v2i:cleared`, `v2i:junction-alerts`

---

## 6. Security, Access Control & Scope Safeguards

- **Strict Role & Resource Isolation (RBAC):** JWT enforcement across all REST & Socket routes:
  - Unauthenticated requests receive `401 Unauthorized` / `AUTH_REQUIRED`.
  - Requesters cannot execute driver operations (`403 Forbidden`) and cannot access another guest session's trip (`403 Forbidden`).
  - Drivers can only modify and broadcast telemetry for their assigned ambulance ID (`403 Forbidden` otherwise).
  - V2I/V2V device payloads strictly exclude requester name, contact number, and private request details; cross-device `/v2i/:otherId` requests return `403 Forbidden`.
- **Advisory Boundaries:** No traffic-signal pre-emption control claims, no physical C-V2X/DSRC hardware claims, no live hospital bed availability claims, and clearly labelled development Simulated Demo OTP until live SMS/OTP telecom integration.

---

## 7. Environment Configuration Reference

| Variable | Side | Purpose |
|---|---|---|
| `PORT` | Backend | Express/Socket HTTP port (default `5000`) |
| `NODE_ENV` | Backend | `development` / `production` (disables demo OTP in prod unless enabled) |
| `JWT_SECRET` | Backend | Signing key for role-scoped JWTs |
| `CLIENT_ORIGIN` | Backend | Allowed frontend CORS origin (default `http://127.0.0.1:5173`) |
| `DATABASE_URL` | Backend | Supabase PostgreSQL connection string |
| `SUPABASE_URL` | Backend | Supabase project URL |
| `DB_FILE_PATH` | Backend | Local fallback JSON database file path |
| `DISPATCH_OFFER_TIMEOUT_MS` | Backend | Driver offer window (default `20000` ms) |
| `V2V_ALERT_RADIUS_M` / `ACTIVE_DISTANCE` | Backend | V2V threshold (`300` m) & V2I threshold (`200` m) |
| `VITE_GEOAPIFY_API_KEY` | Frontend | Optional Geoapify basemap style & geocoding API key |
| `VITE_API_URL` | Frontend | Optional explicit backend API base URL |
