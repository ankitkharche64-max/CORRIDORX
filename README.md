<div align="center">
  <img src="frontend/public/corridorx-logo.png" alt="CorridorX Logo" width="160" />
  <h1>CorridorX — Dynamic Emergency Corridor Mobility Platform (Prototype 1)</h1>
  <p><strong>Four-device synchronized emergency ambulance dispatch, live GPS navigation, V2V vehicle awareness, and V2I junction advisory system.</strong></p>
</div>

---

## Overview

**CorridorX (Prototype 1)** connects four independent, role-authenticated interfaces through a single authoritative **Node.js + Express + Socket.IO** backend for Pune emergency corridor operations:

1. **Requester / Patient App (`/requester`, `/customer/*`)**
   - Guest access with clearly labelled **Simulated Demo OTP** verification (`SIMULATED_DEMO_OTP`).
   - GPS-assisted and map-verified pickup location, emergency category selection, and victim count intake.
   - Real-time ambulance assignment tracking, live synchronized map route & ETA, pre-pickup cancellation, and trip summary.
2. **Ambulance Driver Cockpit (`/driver`)**
   - Authenticated driver login, `AVAILABLE` / `OFFLINE` duty status, incoming **20-second dispatch offers** (`ACCEPT` / `REJECT` with automatic cascade), and atomic single-winner trip locking.
   - Live browser GPS (`navigator.geolocation`) and route-assisted telemetry transmission synchronized identically with Patient, V2V, and V2I screens.
   - Pickup arrival & boarding confirmation, **OSRM road-distance top-5 hospital ranking**, Stage 2 hospital corridor navigation, and mission completion.
3. **Connected Vehicle V2V Display (`/v2v`)**
   - Google Maps-style navigation interface (`V2V-DEV-01` / simulated Maruti Suzuki vehicle identity) built with MapLibre GL.
   - Receives live zero-PII ambulance telemetry and surfaces contextual approach warnings within a **300-metre radius** (`from behind`, `from your right`, `from your left`, conflicting path), clearing automatically upon passage or stale GPS.
4. **Traffic Intersection V2I Display (`/v2i/:deviceId`)**
   - Advisory alert-only roadside monitor showing both **200-metre** aligned intersection approach alerts and **4-panel live corridor junction displays (`J-01` – `J-04`)** transitioning through `UPCOMING` → `PREPARING` → `ACTIVE` → `PASSED`.

> **Prototype 1 Advisory Scope:** Software-only prototype for Pune demonstrations. Does not perform physical traffic-signal pre-emption control, real C-V2X/DSRC vehicle hardware integration, live hospital ICU bed tracking, or real telecom SMS OTP delivery.

---

## Technology Stack

| Area | Technologies |
|---|---|
| **Frontend** | React `18.3`, Vite `5.4`, React Router `6`, Tailwind CSS `3.4`, Lucide React, Socket.IO Client `4.8` |
| **Maps & Geolocation** | MapLibre GL JS `6.11` (bundled Web Worker), Geoapify (`osm-bright`), OpenStreetMap / CARTO Voyager fallback, HTML5 `navigator.geolocation` |
| **Backend** | Node.js (CommonJS), Express `4.19`, Socket.IO `4.7`, JWT (`jsonwebtoken`), `bcryptjs`, `cors`, `dotenv` |
| **Routing & Geospatial** | OSRM (`router.project-osrm.org` Route & Table APIs), Haversine / bearing / approach-direction validation, 150 m route deviation checks |
| **Database** | PostgreSQL via `pg` `8.23` (Supabase SQL migrations in `backend/supabase/migrations/`), with local JSON fallback (`LOCAL_JSON_FALLBACK`) for offline dev |

---

## Repository Structure

```text
CORRIDORX/
├── frontend/
│   ├── public/
│   │   └── corridorx-logo.png                     # Application brand logo & favicon
│   ├── src/
│   │   ├── components/                            # MapContainer, Navbar, Footer, OlaRideDrawer, CorridorTimeline, SimulationController
│   │   ├── context/EmergencyContext.jsx           # Shared backend trip hydration, telemetry & Socket.IO state
│   │   ├── hooks/useLiveLocation.js               # Browser GPS watcher & staleness checks
│   │   ├── pages/                                 # LoginPage, CustomerDashboard, ActiveEmergencyPage, AmbulanceOperatorDashboard, V2VDashboardPage, V2IDashboardPage
│   │   ├── services/                              # geoapifyService, corridorService, socketService
│   │   └── utils/                                 # apiBase.js, maplibreWorker.js, v2vGeometry.js
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── controllers/                           # authController, tripController, ambulanceController, hospitalController, deviceController
│   │   ├── db/                                    # index.js, pgClient.js, repository.js, migrate.js
│   │   ├── middleware/auth.js                     # JWT verification & strict RBAC / trip / device scoping
│   │   ├── routes/                                # Modular Express routes
│   │   ├── services/                              # dispatchService.js (20s offer & capability map), routingService.js (OSRM & V2V math), otpVerificationService.js
│   │   └── socket/corridorEngine.js               # Socket.IO room authorization, telemetry validation, V2V & V2I engines
│   ├── supabase/migrations/                       # 001_milestone1_schema.sql, 002_seed_pune_baseline.sql
│   └── package.json
├── docs/
│   ├── CorridorX_Technical_Architecture_Specification.md
│   ├── CorridorX_Technical_Architecture_Specification.pdf
│   └── CorridorX_RTM.md
├── .env.example
├── DEPLOYMENT.md
└── README.md
```

---

## Documentation

- [Technical Architecture & Stack Specification (PDF)](docs/CorridorX_Technical_Architecture_Specification.pdf) | [Markdown](docs/CorridorX_Technical_Architecture_Specification.md)
- [Requirements Traceability Matrix (RTM)](docs/CorridorX_RTM.md)
- [Production Deployment Guide (Vercel + Render/Railway + Supabase)](DEPLOYMENT.md)
- [Real-Time Socket Architecture](REALTIME_ARCHITECTURE.md)
- [REST API Documentation](API_DOCUMENTATION.md)

---

## Local Quick Start

### Prerequisites
- Node.js 18+ and npm
- Optional: PostgreSQL / Supabase connection string (`DATABASE_URL` in `backend/.env`) and Geoapify API key (`VITE_GEOAPIFY_API_KEY` in `frontend/.env`). Without `DATABASE_URL`, local dev uses `LOCAL_JSON_FALLBACK`.

### 1. Start Backend (`http://127.0.0.1:5000`)
```bash
cd backend
npm install
# Optional if PostgreSQL DATABASE_URL is configured in backend/.env:
# npm run migrate
npm run dev
```
Verify backend health: `http://127.0.0.1:5000/api/health`

### 2. Start Frontend (`http://127.0.0.1:5173`)
```bash
cd frontend
npm install
npm run dev
```

---

## Four-Device Demo Walkthrough

Open **4 isolated browser tabs or incognito windows** at [http://127.0.0.1:5173/login](http://127.0.0.1:5173/login):

1. **Driver (`/driver`)**: Sign in with demo unit `AMB-102` (`+91 98220 14892` / `corridorx123`).
2. **V2V Connected Vehicle (`/v2v`)**: Sign in with device `V2V-DEV-01` / `corridorx-v2v`.
3. **V2I Intersection (`/v2i/V2I-DEV-01`)**: Sign in with device `V2I-DEV-01` / `corridorx-v2i`.
4. **Requester (`/requester`)**: Request and verify the **Simulated Demo OTP**, then click **`DISPATCH AMB-102 TO PICKUP`**.
5. Click **`OK — ACCEPT PICKUP`** in the Driver window and start driving (`DRIVE TO PICKUP`) — both Patient and Driver synchronize telemetry and `J-01..J-04` junctions in real time while V2V (300 m) and V2I (junction displays) trigger automatically.
