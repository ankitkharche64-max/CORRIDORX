const jwt = require('jsonwebtoken');
const config = require('../config');
const repository = require('../db/repository');

function normalizeRole(role) {
  if (role === 'AMBULANCE') return 'DRIVER';
  if (role === 'CUSTOMER') return 'REQUESTER';
  return role;
}

async function resolveActorFromToken(token) {
  const decoded = jwt.verify(token, config.jwtSecret);
  const role = normalizeRole(decoded.role);

  if (role === 'REQUESTER') {
    const session = decoded.guestSessionId
      ? await repository.findGuestSessionById(decoded.guestSessionId)
      : null;
    if (!session || session.status !== 'VERIFIED' || session.session_token_id !== decoded.sessionTokenId) {
      throw new Error('Guest session is unverified or expired.');
    }
    return {
      role: 'REQUESTER',
      id: session.id,
      guestSessionId: session.id,
      contactNumber: session.contact_number,
      name: decoded.name || 'Guest Requester',
      verificationMode: session.verification_mode
    };
  }

  if (role === 'DRIVER') {
    const user = await repository.findUserById(decoded.id);
    if (!user || user.is_active === false) {
      throw new Error('Driver account not found or inactive.');
    }
    const userRole = normalizeRole(user.role);
    if (userRole !== 'DRIVER') {
      throw new Error('Account is not authorized as a driver.');
    }
    const ambulance = await repository.findAmbulanceByDriverUserId(user.id)
      || (decoded.ambulanceId ? await repository.findAmbulanceById(decoded.ambulanceId) : null);

    return {
      role: 'DRIVER',
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      ambulanceId: ambulance ? ambulance.id : null
    };
  }

  if (role === 'V2V_DEVICE') {
    const vehicle = await repository.findSimulatedVehicleByDeviceId(decoded.deviceId);
    if (!vehicle) {
      throw new Error('V2V device registration not found.');
    }
    return {
      role: 'V2V_DEVICE',
      id: vehicle.device_id,
      deviceId: vehicle.device_id,
      vehicleId: vehicle.id,
      makeModel: vehicle.make_model,
      isSimulated: true
    };
  }

  if (role === 'V2I_DEVICE') {
    const intersection = await repository.findIntersectionByDeviceId(decoded.deviceId);
    if (!intersection) {
      throw new Error('V2I intersection device registration not found.');
    }
    return {
      role: 'V2I_DEVICE',
      id: intersection.device_id,
      deviceId: intersection.device_id,
      intersectionId: intersection.id,
      intersectionName: intersection.name
    };
  }

  throw new Error('Unsupported role in token.');
}

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required. Missing bearer token.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const actor = await resolveActorFromToken(token);
    req.auth = actor;
    req.user = actor; // Backward-compatible alias
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: err.message || 'Invalid or expired token.' });
  }
};

const authorize = (...roles) => {
  const normalizedAllowed = roles.map(normalizeRole);
  return (req, res, next) => {
    if (!req.auth || !normalizedAllowed.includes(req.auth.role)) {
      return res.status(403).json({ success: false, message: 'Access denied: insufficient role permissions.' });
    }
    next();
  };
};

function authorizeTripAccess(trip, auth) {
  if (!trip || !auth) return false;
  if (auth.role === 'REQUESTER') {
    return Boolean(auth.guestSessionId && trip.guest_session_id === auth.guestSessionId);
  }
  if (auth.role === 'DRIVER') {
    const assignedAmb = trip.ambulance_id || trip.ambulanceId;
    return Boolean(auth.ambulanceId && assignedAmb === auth.ambulanceId);
  }
  // V2V_DEVICE and V2I_DEVICE must never access patient/trip detail routes
  return false;
}

module.exports = {
  authenticate,
  authorize,
  authorizeTripAccess,
  resolveActorFromToken,
  normalizeRole
};
