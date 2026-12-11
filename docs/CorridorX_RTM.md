# CorridorX — Requirement Traceability Matrix (RTM)

**Document Version:** 1.1  
**Last Updated:** 2026-12-11 (Milestone 1 Exit Gate)  
**Governing Specification:** `CorridorX_Joint_SRS_v1.1.pdf` (Joint SRS v1.1 — 10 December 2026) + Approved Stage 3 Project Decisions  
**Scope:** Prototype 1 — Emergency Mobility Communication Network (Selected areas of Pune, Maharashtra; 4-device demonstration)

---

## 1. Traceability Rules & Status Legend

* **Exact Requirement IDs:** Preserves all numbered requirement IDs from Joint SRS v1.1 (`MAP-01`–`MAP-10`, `REQ-01`–`REQ-08`, `DRV-01`–`DRV-08`, `V2V-01`–`V2V-06`, `V2I-01`–`V2I-09`, `NET-01`–`NET-07`) plus explicit section-backed IDs for cross-cutting specifications (`ARCH-01`, `SEC-01`–`SEC-06`, `DATA-01`–`DATA-02`, `LIFE-01`, `SUM-01`, `ERR-01`–`ERR-04`).
* **Evidence Policy:** No requirement is marked `Verified` without executed test evidence. UI placeholders or unverified code remain `Partial` or `Not Started`.
* **Status Legend:**
  * `Not Started` — Not yet implemented for Prototype 1.
  * `Partial` — Baseline/partial code exists, but full SRS + backend enforcement is incomplete.
  * `Implemented (Pending Test)` — Code complete, awaiting verification.
  * `Verified (M1)` / `Verified` — Tested and passing with recorded evidence.
  * `Conflicting` — Existing legacy implementation conflicts with Joint SRS v1.1 boundaries.

---

## 2. Forward Traceability Matrix (Requirements → Design / Code → Test Cases → Evidence)

### 2.1 Architecture, Security, Data & Cross-Cutting Requirements (Joint SRS v1.1 Sec 4, 11, 13–18 & Approved Decisions)

| Req ID | Category | Requirement Description (Source: Joint SRS v1.1 / Approved Decisions) | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `ARCH-01` | Architecture | One responsive web app with 4 role entry points: Requester (`/requester`), Driver (`/driver`), V2V (`/v2v`), V2I (`/v2i/:deviceId`); no central admin dashboard (Sec 2.2, Sec 4, Sec 5). | P0 | — | M1 | `Verified (M1)` | `frontend/src/App.jsx`, `LoginPage.jsx`, `V2VDashboardPage.jsx`, `V2IDashboardPage.jsx` | `TC-M1-01` | Browser verified across `/login`, `/requester`, `/driver` (`390x844`), `/v2v`, `/v2i/V2I-DEV-01`; `/control-center` & `/hospital` redirect away cleanly |
| `DATA-01` | Database & Hosting | PostgreSQL/Supabase relational schema, migrations, constraints, indexes, and HTTPS deployment readiness; preserve JSON fallback until validated (Sec 14, Decision F). | P0 | — | M1 | `Partial` | `backend/supabase/migrations/001_milestone1_schema.sql`, `002_seed_pune_baseline.sql`, `backend/src/db/repository.js` | `TC-M1-02`, `TC-M1-03` | `npm run migrate` & `LOCAL_JSON_FALLBACK` disk persistence verified (`m1_verify.mjs` 35/35); live Supabase PostgreSQL + HTTPS awaits user `DATABASE_URL` |
| `DATA-02` | Data Privacy | Minimal prototype data only; synthetic patient data; zero patient PII on V2V/V2I screens (Sec 14, Sec 15). | P0 | `DATA-01`, `SEC-03` | M1 (auth), M4 (alerts) | `Verified (M1)` | `backend/src/routes/deviceRoutes.js`, `V2VDashboardPage.jsx`, `V2IDashboardPage.jsx` | `TC-M1-06`, `TC-V2V-04` | V2V/V2I REST & UI verified zero PII (`m1_verify.mjs` + browser); M4 alert events pending |
| `SEC-01` | Auth & RBAC | Driver authentication required before going online or accessing driver endpoints (Sec 15, `REQ-03`). | P0 | `DATA-01` | M1 | `Verified (M1)` | `backend/src/controllers/authController.js`, `backend/src/middleware/auth.js` | `TC-M1-04` | `401` on unauth/bad password, `200` DRIVER JWT bound to `AMB-102` (`m1_verify.mjs` + browser `/driver`) |
| `SEC-02` | Auth & RBAC | Guest requester session with modular simulated OTP contact verification (dev/demo only, no SMS/WhatsApp) (Decision C). | P0 | `DATA-01` | M1 | `Verified (M1)` | `backend/src/services/otpVerificationService.js`, `authController.js` | `TC-M1-05` | `SIMULATED_DEMO_OTP` issued/verified, wrong OTP `401`, requester JWT issued (`m1_verify.mjs` + browser `/requester`) |
| `SEC-03` | Auth & RBAC | Server-enforced role authorization across REST and Socket.IO; requester cannot execute driver operations (Sec 4, Sec 15). | P0 | `SEC-01`, `SEC-02` | M1 | `Verified (M1)` | `backend/src/middleware/auth.js`, `backend/src/routes/*.js`, `backend/src/socket/corridorEngine.js` | `TC-M1-06`, `TC-M1-07` | Requester `403` on driver/trip mutation APIs, Driver `403` on `AMB-205`, Socket handshake/room checks (`m1_verify.mjs`) |
| `SEC-04` | Auth & RBAC | Trip ownership isolation: one guest requester cannot access another guest's trip over REST or Socket.IO (Sec 15, Decision C). | P0 | `SEC-02`, `SEC-03` | M1 | `Verified (M1)` | `backend/src/middleware/auth.js`, `tripController.js`, `corridorEngine.js` | `TC-M1-08` | Guest 2 `403` on Guest 1 `/trips/:id` & `/corridor`, excluded from `/trips/active`, Socket `join:trip` rejected (`m1_verify.mjs`) |
| `SEC-05` | Auth & RBAC | V2V/V2I device authentication; one V2I device cannot access or subscribe to another intersection device's alerts (Sec 15, `V2I-08`). | P0 | `DATA-01`, `SEC-03` | M1 | `Verified (M1)` | `authController.js`, `deviceRoutes.js`, `corridorEngine.js` | `TC-M1-09` | `V2I-DEV-01` `403` on `V2I-DEV-02` alerts + Socket `join:v2i` rejected; V2V/V2I `403` on `/trips/:id` (`m1_verify.mjs`) |
| `SEC-06` | Safety & Compliance | Neutral informational alerts only; no signal-control/pre-emption claims, no unsafe driving instructions, clear simulated labels (Sec 2.2, Sec 15, Sec 17). | P0 | `ARCH-01` | M1 (shells), M4 (alerts) | `Partial` | `V2VDashboardPage.jsx`, `V2IDashboardPage.jsx`, `corridorEngine.js`, legacy `DigitalBoardCard.jsx` | `TC-M1-01`, `TC-V2I-04` | M1 V2V/V2I UI + `corridorEngine.js` neutral; `POST /boards/:id/override` `410`; unused legacy `DigitalBoardCard.jsx` M4 |
| `LIFE-01` | Trip Lifecycle | Backend-validated 11-state trip lifecycle synced across authorised interfaces (Sec 11). | P0 | `DATA-01`, `SEC-03` | M2–M5 | `Partial` | `backend/src/controllers/tripController.js` | `TC-LIFE-01` | Pending M2 |
| `SUM-01` | Trip Summary | Role-appropriate completion summaries (distance, durations, timestamps, neutral intersection activity) (Sec 13, `DRV-08`). | P1 | `LIFE-01`, `V2I-03` | M5 | `Not Started` | — | `TC-SUM-01` | Not started |
| `ERR-01` | Error Handling | Location permission denied handled with explanation + manual pickup fallback (Sec 18). | P1 | `MAP-02` | M1 / M3 | `Partial` | `frontend/src/hooks/useLiveLocation.js`, `LocationPicker.jsx` | `TC-ERR-01` | Pending verification |
| `ERR-02` | Error Handling | Routing/geocoding failure shows clear unavailable state; no fabricated distance/ETA/route (Sec 18). | P0 | `MAP-04`, `MAP-06` | Pre-M1 (`fix/map-rendering`) | `Implemented (Pending Test)` | `geoapifyService.js`, `EmergencyContext.jsx`, `MapContainer.jsx` | `TC-M1-10`, `TC-MAP-02` | OSRM/MapLibre verified; offline error case pending explicit test |
| `ERR-03` | Error Handling | No suitable ambulance shows clear searching/unavailable status (Sec 18, Decision E). | P0 | `REQ-04` | M2 | `Not Started` | — | `TC-DISP-03` | Not started |
| `ERR-04` | Error Handling | Multi-trip isolation: 2 simultaneous active trips never mix GPS, route, or V2V/V2I alerts (Sec 16, Sec 19.1). | P0 | `LIFE-01`, `V2I-07`, `V2V-03` | M4–M6 | `Not Started` | — | `TC-E2E-02` | Not started |

### 2.2 Maps, Routing & Location Requirements (`MAP-01`–`MAP-10`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `MAP-01` | Maps | Real geographical map on requester, driver, and V2V connected-vehicle views. | P0 | `ARCH-01` | Pre-M1 + M1 | `Verified (M1)` | `MapContainer.jsx`, `geoapifyService.js`, `V2VDashboardPage.jsx` | `TC-M1-01`, `TC-M1-10` | Browser verified CARTO/MapLibre maps across `/requester`, `/driver` (`390x844`), `/v2v` (`0` console errors) |
| `MAP-02` | Maps | Pickup location from device GPS with map drag/click/search adjustment. | P0 | `MAP-01` | Pre-M1 | `Verified` | `LocationPicker.jsx`, `CustomerDashboard.jsx`, `useLiveLocation.js` | `TC-M1-10` | Verified on `7678a0f` (`1280x800` & `390x844`, `0` console errors) |
| `MAP-03` | Maps / GPS | Driver publishes live GPS during active trip; requester map updates automatically. | P0 | `SEC-01`, `NET-01`, `LIFE-01` | M3 | `Partial` | `useLiveLocation.js`, `corridorEngine.js`, `socketService.js` | `TC-GPS-01` | Local sim only; cross-device live sync pending M3 |
| `MAP-04` | Routing | Route from ambulance position to pickup displayed after acceptance. | P0 | `MAP-01`, `DRV-02` | Pre-M1 + M3 | `Partial` | `geoapifyService.js` (`computeRoadRoute`), `MapContainer.jsx` | `TC-M1-10`, `TC-RTE-01` | OSRM pickup route verified client-side (`7678a0f`); backend trip sync pending M3 |
| `MAP-05` | Hospitals | After Pickup, show 5 nearest verified Pune hospitals ranked by **road distance** + Custom search. | P0 | `DRV-04`, `DATA-01` | M3 | `Partial` | `backend/src/controllers/hospitalController.js`, `HospitalSelectionPage.jsx` | `TC-HOSP-01` | Currently Haversine straight-line + client list; road-distance ranking pending M3 |
| `MAP-06` | Routing | Shared hospital destination, route, road distance, and ETA across driver & requester. | P0 | `MAP-05`, `LIFE-01` | M3 | `Partial` | `geoapifyService.js`, `EmergencyContext.jsx` | `TC-RTE-02` | Client-side OSRM route verified (`7678a0f`); cross-device sync pending M3 |
| `MAP-07` | Maps / V2I | V2I alert screen displays configured intersection & device ID; driver route highlights upcoming intersections. | P0 | `MAP-01`, `V2I-01` | M1 (V2I display) + M4 | `Partial` | `V2IDashboardPage.jsx` (alert-only display), `MapContainer.jsx` | `TC-M1-01`, `TC-V2I-01` | M1 `V2IDashboardPage` pure alert-only display verified (`V2I-DEV-01`); M4 dynamic driver route markers pending |
| `MAP-08` | Maps / V2V | V2V Google Maps-style navigation shows connected vehicle position/heading and ambulance position/distance/direction when relevant. | P0 | `MAP-01`, `V2V-01` | M1 (V2V nav UI) + M4 | `Partial` | `V2VDashboardPage.jsx`, `frontend/src/utils/v2vGeometry.js` | `TC-M1-01`, `TC-V2V-01` | M1 Google Maps-style V2V UI & approach geometry helpers verified; M4 live backend trigger pending |
| `MAP-09` | GPS Freshness | Show age/status of location data; stale or invalid coords do not trigger alerts. | P0 | `NET-02` | M1 (indicator) + M3/M4 | `Partial` | `useLiveLocation.js`, `ConnectionFreshnessBadge.jsx` (M1), `v2vGeometry.js` | `TC-M1-11`, `TC-GPS-02` | UI freshness badge verified on desktop + `390x844` mobile navbar; backend staleness gate in M3/M4 |
| `MAP-10` | GPS / Fallback | Real device GPS for primary demo; controlled simulation fallback for dev only. | P0 | `MAP-03`, `NET-05` | M3 | `Partial` | `SimulationController.jsx`, `useLiveLocation.js` | `TC-GPS-01` | Currently defaults to simulation; real GPS primary pending M3 |

### 2.3 Requester & Automatic Dispatch Requirements (`REQ-01`–`REQ-08`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `REQ-01` | Requester | Submit emergency request with pickup coords, verified contact, emergency type, victim count, optional patient name. | P0 | `SEC-02`, `MAP-02` | M1 (auth/API) + M2 (form) | `Partial` | `EmergencyRequestPage.jsx`, `tripController.js` | `TC-REQ-01` | `EmergencyRequestPage` lacks `victimCount`, requires `patientName`, and crashes on submit |
| `REQ-02` | Requester | Mandatory emergency type (multiple choice + Other), mandatory victim count (`1`, `2`, `Other`), prefilled/editable verified contact. | P0 | `REQ-01` | M2 | `Partial` | `EmergencyRequestPage.jsx` | `TC-REQ-02` | Pending M2 |
| `REQ-03` | Availability | Driver authenticates before `Go Online`/`Go Offline`; only online/available with recent valid GPS receive requests; accepted becomes Busy. | P0 | `SEC-01`, `NET-02` | M1 (auth) + M2 | `Partial` | `ambulanceController.js`, `EmergencyContext.jsx` | `TC-M1-04`, `TC-DISP-01` | Local toggle only; DB + GPS freshness gate pending M1/M2 |
| `REQ-04` | Dispatch | Explicit emergency-category → ambulance mapping table; auto-offer to nearest suitable online/available ambulance. | P0 | `DATA-01`, `REQ-03` | M2 | `Partial` | `dispatchService.js` | `TC-DISP-02`, `TC-DISP-03` | Soft bonus only + falls back to unavailable units; strict table pending M2 |
| `REQ-05` | Dispatch Fallback | **20-second** response timeout; on reject/unavailable/timeout, auto-offer to next suitable ambulance; prevent multi-driver accept. | P0 | `REQ-04` | M2 | `Not Started` | — | `TC-DISP-04`, `TC-DISP-05` | Not started |
| `REQ-06` | Visibility | Requester receives assignment confirmation & tracks assigned ambulance; Busy/offline ambulances excluded. | P0 | `REQ-05` | M2 | `Partial` | `CustomerDashboard.jsx` | `TC-DISP-06` | Currently allows manual customer selection (to be removed in M2) |
| `REQ-07` | Tracking | Requester sees live ambulance location, route, selected hospital, ETA, journey status without refresh. | P0 | `MAP-03`, `MAP-06`, `NET-06` | M3 | `Partial` | `ActiveEmergencyPage.jsx`, `OlaRideDrawer.jsx` | `TC-GPS-01`, `TC-RTE-02` | Single-browser only; live Socket sync pending M3 |
| `REQ-08` | Cancellation | Support `Cancelled` (requester before pickup) and `Expired` states; record reason & timestamp. | P0 | `LIFE-01`, `REQ-05` | M2 | `Not Started` | `tripController.js` (`CANCELLED` enum only) | `TC-REQ-03` | Not started |

### 2.4 Driver & Trip Management Requirements (`DRV-01`–`DRV-08`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `DRV-01` | Driver | Driver receives incoming request offer with details needed to decide and 20s countdown. | P0 | `REQ-04`, `REQ-05` | M2 | `Not Started` | `AmbulanceOperatorDashboard.jsx` | `TC-DISP-04` | Not started |
| `DRV-02` | Driver | Driver can accept or reject (with reason before acceptance); rejection recorded and dispatch moves to next unit. | P0 | `DRV-01` | M2 | `Not Started` | — | `TC-DISP-04`, `TC-DISP-05` | Not started |
| `DRV-03` | Driver Nav | After acceptance, driver sees pickup marker, live GPS, road route, and upcoming mapped intersections. | P0 | `DRV-02`, `MAP-04` | M3 | `Partial` | `AmbulanceOperatorDashboard.jsx`, `MapContainer.jsx` | `TC-RTE-01` | Local simulation route works; live GPS + verified intersections pending M3/M4 |
| `DRV-04` | Pickup | Driver presses `Pickup` at requester; confirms pickup and automatically opens hospital selection. | P0 | `DRV-03`, `LIFE-01` | M3 | `Partial` | `AmbulanceOperatorDashboard.jsx` (`PATIENT PICKED UP` button) | `TC-HOSP-01` | Does not auto-open hospital selection or sync to backend |
| `DRV-05` | Hospitals | Driver sees 5 nearest Pune hospitals by road distance + Custom search. | P0 | `DRV-04`, `MAP-05` | M3 | `Partial` | `hospitalController.js`, `HospitalSelectionPage.jsx` | `TC-HOSP-01` | Pending M3 |
| `DRV-06` | Destination | Route guidance continues from pickup to selected hospital; synced with requester. | P0 | `DRV-05`, `MAP-06` | M3 | `Partial` | `EmergencyContext.jsx`, `MapContainer.jsx` | `TC-RTE-02` | Pending M3 |
| `DRV-07` | Completion | Driver marks trip `Completed` at hospital; ambulance becomes available again only after completion + driver return online. | P0 | `DRV-06`, `LIFE-01` | M5 | `Partial` | `AmbulanceOperatorDashboard.jsx` (`ARRIVED AT HOSPITAL` local only) | `TC-LIFE-01` | Pending M5 |
| `DRV-08` | Summary | Generate requester summary and detailed driver operational summary on completion. | P1 | `DRV-07`, `SUM-01` | M5 | `Not Started` | — | `TC-SUM-01` | Not started |

### 2.5 V2V Connected Vehicle Dashboard Requirements (`V2V-01`–`V2V-06`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `V2V-01` | V2V | Laptop 1 represents simulated Maruti Suzuki connected vehicle in backend with Google Maps-style navigation UI (no Maruti branding). | P0 | `ARCH-01`, `DATA-01`, `SEC-05` | M1 (nav UI) + M4 | `Partial` | `V2VDashboardPage.jsx`, `v2vGeometry.js` | `TC-M1-01`, `TC-M1-09` | M1 auth + clean Google Maps-style `/v2v` navigation UI verified; M4 live proximity alert stream pending |
| `V2V-02` | V2V | Display simulated vehicle position on real map; movement configurable/simulated for demo. | P0 | `V2V-01`, `MAP-08` | M4 | `Not Started` | — | `TC-V2V-01` | Not started |
| `V2V-03` | V2V | Backend evaluates ambulance proximity within **300 m** + direction logic with valid fresh GPS. | P0 | `V2V-02`, `NET-02` | M4 | `Not Started` | — | `TC-V2V-02` | Not started |
| `V2V-04` | V2V | Show ambulance ID, distance, relative direction, approach status, ETA; no collision-prediction claims. | P0 | `V2V-03` | M4 | `Not Started` | — | `TC-V2V-02` | Not started |
| `V2V-05` | V2V | V2V alerts update and auto-clear when out of 300 m relevance or trip ends; prevent repeated notifications for same approach. | P0 | `V2V-03` | M4 | `Not Started` | — | `TC-V2V-03` | Not started |
| `V2V-06` | V2V Privacy | V2V dashboard must never receive/display patient name, contact number, or medical details. | P0 | `V2V-03`, `DATA-02` | M1 (auth), M4 (events) | `Not Started` | — | `TC-V2V-04` | Pending M1/M4 |

### 2.6 V2I Intersection Dashboard & Alert Engine Requirements (`V2I-01`–`V2I-09`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `V2I-01` | V2I | Manually prepared & verified Pune intersection dataset (`id`, `name`, `lat`, `lng`, `approach_bearing`, `device_id`). | P0 | `DATA-01` | M1 | `Partial` | `002_seed_pune_baseline.sql`, `backend/src/db/index.js` | `TC-M1-02`, `TC-V2I-01` | Seeded `INT-01..04` / `V2I-DEV-01..04` verified via `/api/devices/catalog` & `/v2i/V2I-DEV-01`; PostgreSQL execution awaits `DATABASE_URL` |
| `V2I-02` | V2I | Backend matches active route & correct travel direction (`45°` tolerance); reject parallel/opposite roads. | P0 | `V2I-01`, `MAP-04`, `MAP-06` | M4 | `Partial` | Client `corridorService.js` verified (`3ec1aef`); backend `corridorEngine.js` missing route/direction checks | `TC-V2I-02` | Unit-tested client-side only; backend missing |
| `V2I-03` | V2I | Automatic trigger at **200 m** with valid fresh GPS + route/direction match. | P0 | `V2I-02`, `NET-02` | M4 | `Partial` | `corridorEngine.js` (Haversine-only currently) | `TC-V2I-01`, `TC-V2I-02` | Pending M4 |
| `V2I-04` | V2I | Authorised intersection view shows `AMBULANCE APPROACHING` + approach direction; no patient PII. | P0 | `V2I-03`, `SEC-05` | M1 (shell) + M4 | `Partial` | `V2IDashboardPage.jsx` (M1 clean), legacy unused `DigitalBoardCard.jsx` | `TC-M1-01`, `TC-V2I-04` | M1 V2I view neutral with zero PII; M4 live alert rendering pending |
| `V2I-05` | V2I | No manual alert trigger button on intersection screen or API. | P0 | `ARCH-01`, `V2I-04` | M1 | `Verified (M1)` | `boardRoutes.js` (`410`), `V2IDashboardPage.jsx` | `TC-M1-01`, `TC-M1-07` | `POST /api/boards/:id/override` returns `410`; zero manual trigger buttons verified on `/v2i/V2I-DEV-01` |
| `V2I-06` | V2I | Auto-clear alert back to normal state after ambulance passes or alert expires. | P0 | `V2I-03` | M4 | `Not Started` | — | `TC-V2I-03` | Not started |
| `V2I-07` | V2I | Prevent duplicate alerts for same ambulance/intersection approach; isolate multiple trips. | P0 | `V2I-03`, `ERR-04` | M4 | `Not Started` | — | `TC-V2I-03`, `TC-E2E-02` | Not started |
| `V2I-08` | V2I Auth | Each intersection screen/device receives only alerts authorised for its assigned intersection. | P0 | `SEC-05`, `V2I-01` | M1 | `Verified (M1)` | `corridorEngine.js`, `deviceRoutes.js` | `TC-M1-09` | Verified `403` + Socket room rejection for `V2I-DEV-01` accessing `V2I-DEV-02` (`m1_verify.mjs`) |
| `V2I-09` | V2I Scope | Informational simulation only; never control or modify traffic signals. | P0 | `SEC-06` | M1 / M4 | `Conflicting` | Legacy `trafficSignalProvider.js` & signal-override UI copy | `TC-M1-01`, `TC-V2I-04` | Pending cleanup |

### 2.7 GPS, Connectivity & Real-Time Communication (`NET-01`–`NET-07`)

| Req ID | Category | Requirement Description | Priority | Dependencies | Milestone | Status | Implementation / Module | Test Case IDs | Actual Result & Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `NET-01` | GPS / Net | Driver device sends authenticated GPS updates ~every **3 seconds** while foreground active. | P0 | `SEC-01`, `MAP-03` | M3 | `Partial` | `useLiveLocation.js`, `socketService.js` | `TC-GPS-01` | Pending M3 |
| `NET-02` | GPS Freshness | Backend validates timestamp & reliability; outdated/unreliable GPS excluded from alert triggers. | P0 | `NET-01` | M3 / M4 | `Not Started` | `corridorEngine.js` (teleport check only) | `TC-GPS-02` | Not started |
| `NET-03` | Connectivity | Interfaces clearly show `Connected`, `Reconnecting`, or `Unavailable` states. | P0 | `ARCH-01` | M1 | `Verified (M1)` | `ConnectionFreshnessBadge.jsx`, `Navbar.jsx`, `socketService.js` | `TC-M1-11` | Verified `RECONNECTING` -> `CONNECTED` state badge in desktop (`1280x800`) and mobile (`390x844`) navbars |
| `NET-04` | Recovery | On reconnect, clients resubscribe & reconcile from authoritative backend state without stale UI. | P0 | `NET-03`, `LIFE-01` | M5 | `Partial` | `socketService.js` resubscribes rooms; no REST state reconciliation | `TC-NET-01` | Pending M5 |
| `NET-05` | Foreground | Foreground web GPS limitation acknowledged; keep driver page active/awake; no false background promises. | P1 | `NET-01` | M3 | `Partial` | `useLiveLocation.js` | `TC-GPS-01` | Pending M3 |
| `NET-06` | Real-Time | Assignment, trip state, location, and V2V/V2I alerts pushed without manual refresh. | P0 | `SEC-03`, `NET-03` | M1 (auth), M2–M4 | `Partial` | `server.js` + `socketService.js` (`HospitalDashboard` only) | `TC-E2E-01` | Pending M2–M4 |
| `NET-07` | Exclusions | SMS-based alert fallback excluded from Prototype 1 (no Twilio/WhatsApp). | P0 | `SEC-02` | M1 | `Verified (M1)` | `.env.example`, `otpVerificationService.js` | `TC-M1-05` | Twilio/WhatsApp placeholders removed; `SimulatedDemoOtpProvider` runs without telecom SDKs |

---

## 3. Backward Traceability Matrix (Test Cases → Requirements)

| Test Case ID | Test Case Description | Mapped Requirement IDs | Milestone | Status | Evidence |
|---|---|---|---|---|---|
| `TC-M1-01` | All 4 responsive role entry points (`/requester`, `/driver`, `/v2v`, `/v2i/:deviceId`) render cleanly on phone & laptop; no admin dashboard, no manual V2I trigger, no signal-override UI. | `ARCH-01`, `MAP-01`, `MAP-07`, `MAP-08`, `V2V-01`, `V2I-04`, `V2I-05`, `V2I-09`, `SEC-06` | M1 | `Passed` | Browser verified `1280x800` & `390x844` (zero overflow, zero console errors); `/control-center` & `/hospital` redirect away |
| `TC-M1-02` | PostgreSQL/Supabase migration schema (`001_milestone1_schema.sql`) & Pune baseline seed (`002_seed_pune_baseline.sql`) parse cleanly and enforce FKs/constraints. | `DATA-01`, `V2I-01` | M1 | `Partial (Local Fallback)` | `npm run migrate` verified both SQL migration files ready; live PostgreSQL execution awaits user `DATABASE_URL` |
| `TC-M1-03` | Database persistence survives record creation, update, and server restart (verified on local store / PostgreSQL when configured). | `DATA-01` | M1 | `Passed (Local JSON)` | `m1_verify.mjs`: verified created `TRIP-CX-1790` + verified guest session written to disk (`LOCAL_JSON_FALLBACK`) |
| `TC-M1-04` | Unauthenticated driver REST & Socket.IO requests rejected (`401`); valid driver login succeeds and binds `ambulanceId`. | `SEC-01`, `REQ-03` | M1 | `Passed` | `m1_verify.mjs` (`35/35`): `401` unauth/bad pw, `200` DRIVER JWT (`AMB-102`), `AMB-205` mutation `403`, `/driver` browser verified |
| `TC-M1-05` | Guest requester requests demo OTP (`SIMULATED_DEMO_OTP`), verifies OTP, receives scoped `REQUESTER` JWT; wrong/expired OTP rejected (`400`/`401`); zero SMS/WhatsApp calls. | `SEC-02`, `NET-07` | M1 | `Passed` | `m1_verify.mjs` (`401` bad OTP, `200` demoOtp + JWT) + browser `/login` -> `/requester` verified |
| `TC-M1-06` | Requester token cannot call driver endpoints (`select-ambulance`, `select-hospital`, `status`, `ambulance status` -> `403`); V2V/V2I endpoints expose zero patient PII. | `SEC-03`, `DATA-02` | M1 | `Passed` | `m1_verify.mjs`: all driver trip/ambulance mutations returned `403`; V2V/V2I verified zero PII |
| `TC-M1-07` | Unauthenticated / unauthorized Socket.IO connections, room joins, and `ambulance:telemetry` emits are rejected; `POST /api/boards/:id/override` disabled (`410`). | `SEC-03`, `V2I-05` | M1 | `Passed` | `m1_verify.mjs`: unauth Socket rejected (`AUTH_REQUIRED`), excluded rooms rejected, `/boards/:id/override` `410` |
| `TC-M1-08` | Guest Session A cannot read Guest Session B's trip via REST (`403`) or join Guest B's trip Socket.IO room. | `SEC-04` | M1 | `Passed` | `m1_verify.mjs`: Guest 2 returned `403` on Guest 1 trip/corridor, excluded from `/active`, Socket `join:trip` ack `ok:false` |
| `TC-M1-09` | V2I device `V2I-DEV-01` cannot read alerts or join Socket room for `V2I-DEV-02` (`403`); V2V device auth scoped to `V2V-DEV-01`. | `SEC-05`, `V2V-01`, `V2I-08` | M1 | `Passed` | `m1_verify.mjs`: `V2I-DEV-01` got `403` on `V2I-DEV-02` alerts + Socket `join:v2i` `ok:false`; `V2V-DEV-01` `200` |
| `TC-M1-10` | Existing MapLibre map, CARTO/OSM tiles, OSRM road route, pickup picker, and hospital markers render cleanly with 0 console errors; V2I stays alert-only. | `MAP-01`, `MAP-02`, `MAP-04`, `ERR-02` | M1 | `Passed` | Browser verified CARTO map, Pune street labels, routes & markers across `/requester`, `/driver`, `/v2v`, and alert-only `/v2i/V2I-DEV-01` (`0` console errors) |
| `TC-M1-11` | Connection state (`Connected`/`Reconnecting`/`Unavailable`) and GPS freshness (`Live`/`Stale`/`Unavailable`) indicators render accurately. | `MAP-09`, `NET-03` | M1 | `Passed` | `ConnectionFreshnessBadge` verified on desktop (`1280x800`) and mobile (`390x844`) headers showing `CONNECTED` & `GPS`/`Sim GPS` |
| `TC-REQ-01` | Submit emergency request without patient name succeeds; missing emergency type, victim count, or unverified contact fails (`400`). | `REQ-01` | M2 | `Not Started` | — |
| `TC-REQ-02` | Emergency type `Other` and victim count `1`, `2`, `Other` (exact integer) validate properly. | `REQ-02` | M2 | `Not Started` | — |
| `TC-REQ-03` | Requester cancels before pickup (`CANCELLED`, reason saved, ambulance freed); cancellation blocked post-pickup. | `REQ-08` | M2 | `Not Started` | — |
| `TC-DISP-01` | Driver `Go Online`/`Go Offline` persists; offline/busy ambulances excluded from dispatch. | `REQ-03` | M2 | `Not Started` | — |
| `TC-DISP-02` | Emergency-category mapping table selects only capability-matching ambulances. | `REQ-04` | M2 | `Not Started` | — |
| `TC-DISP-03` | No suitable online ambulance shows clear unavailable state (`ERR-03`); never assigns unsuitable unit. | `REQ-04`, `ERR-03` | M2 | `Not Started` | — |
| `TC-DISP-04` | Offer sent to Driver 1 with 20s countdown; ignoring 20s marks offer `EXPIRED` and auto-offers to Driver 2. | `REQ-05`, `DRV-01`, `DRV-02` | M2 | `Not Started` | — |
| `TC-DISP-05` | Driver 1 rejection records reason & triggers next ambulance; concurrent accept by 2 drivers allows only 1 winner. | `REQ-05`, `DRV-02` | M2 | `Not Started` | — |
| `TC-DISP-06` | Accepted assignment updates requester view automatically without manual refresh. | `REQ-06` | M2 | `Not Started` | — |
| `TC-GPS-01` | Driver phone streams real foreground GPS (~3s cadence) and updates requester map live without refresh. | `MAP-03`, `MAP-10`, `REQ-07`, `NET-01`, `NET-05` | M3 | `Not Started` | — |
| `TC-GPS-02` | Stale (>threshold) or invalid GPS readings flagged on UI and excluded by backend from dispatch and alert triggers. | `MAP-09`, `NET-02` | M3 | `Not Started` | — |
| `TC-ERR-01` | Location permission denied displays clear explanation and allows manual pickup adjustment on map. | `ERR-01` | M3 | `Not Started` | — |
| `TC-MAP-02` | Routing failure displays clear route/ETA unavailable banner without drawing straight/curved line. | `ERR-02` | M3 | `Not Started` | — |
| `TC-RTE-01` | Driver pickup navigation displays real road route and upcoming verified Pune intersections. | `MAP-04`, `DRV-03` | M3 | `Not Started` | — |
| `TC-HOSP-01` | Driver `Pickup` confirms pickup, auto-opens hospital selection showing 5 nearest Pune hospitals ranked by road distance + Custom search. | `MAP-05`, `DRV-04`, `DRV-05` | M3 | `Not Started` | — |
| `TC-RTE-02` | Driver & requester show identical selected hospital, road route, distance, and ETA. | `MAP-06`, `REQ-07`, `DRV-06` | M3 | `Not Started` | — |
| `TC-V2I-01` | Verified Pune intersections display on V2I map; ambulance within 200 m on route triggers `AMBULANCE APPROACHING` + direction automatically. | `MAP-07`, `V2I-01`, `V2I-03` | M4 | `Not Started` | — |
| `TC-V2I-02` | Parallel or opposite-direction ambulance within 200 m does NOT trigger unrelated intersection alert. | `V2I-02`, `V2I-03` | M4 | `Not Started` | — |
| `TC-V2I-03` | Duplicate alerts prevented for same approach; alert auto-clears after pass/expiry. | `V2I-06`, `V2I-07` | M4 | `Not Started` | — |
| `TC-V2I-04` | V2I alert copy is neutral/informational (zero signal-control claims, zero patient PII). | `V2I-04`, `V2I-09`, `SEC-06` | M4 | `Not Started` | — |
| `TC-V2V-01` | Simulated Maruti Suzuki vehicle displays on V2V map with configurable/simulated position. | `MAP-08`, `V2V-02` | M4 | `Not Started` | — |
| `TC-V2V-02` | Ambulance within 300 m aligned approach triggers V2V alert with ID, distance, direction, ETA. | `V2V-03`, `V2V-04` | M4 | `Not Started` | — |
| `TC-V2V-03` | V2V alert prevents repeat spam on same approach and auto-clears beyond 300 m or trip end. | `V2V-05` | M4 | `Not Started` | — |
| `TC-V2V-04` | V2V Socket/REST payloads contain zero patient name, phone, or medical details. | `DATA-02`, `V2V-06` | M4 | `Not Started` | — |
| `TC-LIFE-01` | Full 11-state trip transitions validated by backend; driver `Completed` frees ambulance only on return online. | `LIFE-01`, `DRV-07` | M5 | `Not Started` | — |
| `TC-SUM-01` | Completion generates concise requester summary & detailed driver summary with neutral intersection wording. | `SUM-01`, `DRV-08` | M5 | `Not Started` | — |
| `TC-NET-01` | Socket disconnect/reconnect shows status and reconciles authoritative backend trip/alert state. | `NET-04` | M5 | `Not Started` | — |
| `TC-E2E-01` | Full 4-device live Pune demonstration over HTTPS (2 phones + 2 laptops) completes without manual refresh. | `NET-06` | M6 | `Not Started` | — |
| `TC-E2E-02` | Two simultaneous active trips remain completely isolated across locations, routes, V2V, and V2I alerts. | `ERR-04` | M6 | `Not Started` | — |
