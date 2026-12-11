const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const config = require('./config');
const db = require('./db');
const repository = require('./db/repository');
const { setupCorridorEngine } = require('./socket/corridorEngine');

// Import Route Handlers
const authRoutes = require('./routes/authRoutes');
const ambulanceRoutes = require('./routes/ambulanceRoutes');
const hospitalRoutes = require('./routes/hospitalRoutes');
const tripRoutes = require('./routes/tripRoutes');
const boardRoutes = require('./routes/boardRoutes');
const routeRoutes = require('./routes/routeRoutes');
const locationRoutes = require('./routes/locationRoutes');
const deviceRoutes = require('./routes/deviceRoutes');

const app = express();
const server = http.createServer(app);

const configuredOrigins = (process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || config.clientOrigin || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const isAllowedOrigin = (origin, callback) => {
  if (!origin) return callback(null, true);
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (
    configuredOrigins.includes(cleanOrigin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin) ||
    (process.env.ALLOW_VERCEL_CORS !== 'false' && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(cleanOrigin))
  ) {
    return callback(null, true);
  }
  return callback(new Error(`Origin not allowed by CORS: ${origin}`));
};

// Configure Socket.IO
const io = new Server(server, {
  cors: {
    origin: isAllowedOrigin,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true
  }
});

app.set('io', io);

// Express Middleware
app.use(cors({
  origin: isAllowedOrigin,
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request Logger (Development)
app.use((req, res, next) => {
  console.log(`[HTTP] ${req.method} ${req.url}`);
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/ambulances', ambulanceRoutes);
app.use('/api/hospitals', hospitalRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/boards', boardRoutes);
app.use('/api/routes', routeRoutes);
app.use('/api/location', locationRoutes);
app.use('/api/devices', deviceRoutes);

// Section 34: Google API & Integration Health Diagnostics
app.get('/api/integrations/health', (req, res) => {
  const gMapsKey = process.env.GOOGLE_MAPS_API_KEY;
  const gPlacesKey = process.env.GOOGLE_PLACES_API_KEY || gMapsKey;
  const gRoutesKey = process.env.GOOGLE_ROUTES_API_KEY || gMapsKey;

  const isConfigured = (key) => Boolean(key && key.trim().length > 10 && !key.includes('YourGoogle'));

  const status = {
    googleMaps: isConfigured(gMapsKey) ? 'ok' : 'missing_configuration',
    googlePlaces: isConfigured(gPlacesKey) ? 'ok' : 'missing_configuration',
    googleRoutes: isConfigured(gRoutesKey) ? 'ok' : 'missing_configuration',
    geocoding: isConfigured(gMapsKey) ? 'ok' : 'missing_configuration',
    database: db ? 'ok' : 'error',
    socket: io ? 'ok' : 'error',
    ambulanceProvider: 'demo'
  };

  return res.status(200).json(status);
});

// Standard Production Health Check Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', uptime: process.uptime() });
});

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ONLINE',
    service: 'CorridorX Dynamic Emergency Mobility API',
    databaseMode: repository.getDatabaseMode(),
    demoOtpEnabled: config.demoOtpEnabled,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    metrics: {
      activeAmbulances: db.ambulances.find().length,
      hospitalsOnline: db.hospitals.find().length,
      activeTrips: db.trips.find(t => t.status !== 'COMPLETED').length,
      digitalBoardsSync: db.digitalBoards.find().length
    }
  });
});

// Initialize Real-time Socket.IO Engine
setupCorridorEngine(io);

// Start HTTP & WebSocket Server
server.listen(config.port, () => {
  console.log('========================================================');
  console.log(`🚑 CorridorX Emergency Backend running on port ${config.port}`);
  console.log(`📡 WebSocket Engine active for real-time telemetry`);
  console.log(`🌐 CORS enabled for: ${config.clientOrigin}`);
  console.log(`🏥 Health Check: http://localhost:${config.port}/api/health`);
  console.log('========================================================');
});

module.exports = { app, server, io };
