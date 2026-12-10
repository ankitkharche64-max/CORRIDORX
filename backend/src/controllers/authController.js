const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const repository = require('../db/repository');
const { otpVerificationService } = require('../services/otpVerificationService');
const { normalizeRole } = require('../middleware/auth');

exports.requestGuestOtp = async (req, res) => {
  try {
    const { contactNumber, phone } = req.body;
    const result = await otpVerificationService.requestGuestOtp(contactNumber || phone);
    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({ success: false, message: err.message || 'Failed to generate OTP.' });
  }
};

exports.verifyGuestOtp = async (req, res) => {
  try {
    const { sessionId, otp } = req.body;
    const verifiedSession = await otpVerificationService.verifyGuestOtp(sessionId, otp);

    const token = jwt.sign(
      {
        id: verifiedSession.id,
        role: 'REQUESTER',
        guestSessionId: verifiedSession.id,
        sessionTokenId: verifiedSession.session_token_id,
        contactNumber: verifiedSession.contact_number
      },
      config.jwtSecret,
      { expiresIn: '12h' }
    );

    return res.status(200).json({
      success: true,
      message: 'Guest contact verified via simulated demo OTP.',
      token,
      actor: {
        id: verifiedSession.id,
        role: 'REQUESTER',
        guestSessionId: verifiedSession.id,
        contactNumber: verifiedSession.contact_number,
        verificationMode: verifiedSession.verification_mode
      }
    });
  } catch (err) {
    const code = err.statusCode || 500;
    return res.status(code).json({ success: false, message: err.message || 'OTP verification failed.' });
  }
};

exports.driverLogin = async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: 'Driver email/phone and password are required.' });
    }

    const user = await repository.findUserByIdentifier(identifier.trim());
    if (!user || normalizeRole(user.role) !== 'DRIVER' || user.is_active === false) {
      return res.status(401).json({ success: false, message: 'Invalid driver credentials.' });
    }

    const isMatch = bcrypt.compareSync(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid driver credentials.' });
    }

    const ambulance = await repository.findAmbulanceByDriverUserId(user.id);
    if (!ambulance) {
      return res.status(403).json({ success: false, message: 'No registered ambulance is assigned to this driver.' });
    }

    const token = jwt.sign(
      {
        id: user.id,
        role: 'DRIVER',
        name: user.name,
        ambulanceId: ambulance.id
      },
      config.jwtSecret,
      { expiresIn: '12h' }
    );

    await repository.logAudit('DRIVER', user.id, 'DRIVER_LOGIN', 'DRIVER', user.id, { ambulanceId: ambulance.id });

    return res.status(200).json({
      success: true,
      message: 'Driver authenticated.',
      token,
      actor: {
        id: user.id,
        role: 'DRIVER',
        name: user.name,
        phone: user.phone,
        email: user.email,
        ambulanceId: ambulance.id,
        ambulance
      }
    });
  } catch (err) {
    console.error('[Driver Login Error]', err);
    return res.status(500).json({ success: false, message: 'Server error during driver login.' });
  }
};

exports.deviceLogin = async (req, res) => {
  try {
    const { role, deviceId, devicePasscode } = req.body;
    if (!role || !deviceId || !devicePasscode) {
      return res.status(400).json({ success: false, message: 'role, deviceId, and devicePasscode are required.' });
    }

    if (role === 'V2I_DEVICE') {
      const intersection = await repository.findIntersectionByDeviceId(deviceId.trim());
      if (!intersection || !bcrypt.compareSync(devicePasscode, intersection.device_secret_hash)) {
        return res.status(401).json({ success: false, message: 'Invalid V2I device credentials.' });
      }

      const token = jwt.sign(
        {
          id: intersection.device_id,
          role: 'V2I_DEVICE',
          deviceId: intersection.device_id,
          intersectionId: intersection.id
        },
        config.jwtSecret,
        { expiresIn: '12h' }
      );

      await repository.logAudit('V2I_DEVICE', intersection.device_id, 'DEVICE_LOGIN', 'V2I_DEVICE', intersection.device_id, {
        intersectionId: intersection.id
      });

      return res.status(200).json({
        success: true,
        message: 'V2I intersection device authenticated.',
        token,
        actor: {
          id: intersection.device_id,
          role: 'V2I_DEVICE',
          deviceId: intersection.device_id,
          intersectionId: intersection.id,
          intersectionName: intersection.name,
          latitude: intersection.latitude,
          longitude: intersection.longitude,
          approachBearing: intersection.approach_bearing,
          approachLabel: intersection.approach_label
        }
      });
    }

    if (role === 'V2V_DEVICE') {
      const vehicle = await repository.findSimulatedVehicleByDeviceId(deviceId.trim());
      if (!vehicle || !bcrypt.compareSync(devicePasscode, vehicle.device_secret_hash)) {
        return res.status(401).json({ success: false, message: 'Invalid V2V device credentials.' });
      }

      const token = jwt.sign(
        {
          id: vehicle.device_id,
          role: 'V2V_DEVICE',
          deviceId: vehicle.device_id,
          vehicleId: vehicle.id
        },
        config.jwtSecret,
        { expiresIn: '12h' }
      );

      await repository.logAudit('V2V_DEVICE', vehicle.device_id, 'DEVICE_LOGIN', 'V2V_DEVICE', vehicle.device_id, {
        vehicleId: vehicle.id
      });

      return res.status(200).json({
        success: true,
        message: 'Simulated V2V vehicle device authenticated.',
        token,
        actor: {
          id: vehicle.device_id,
          role: 'V2V_DEVICE',
          deviceId: vehicle.device_id,
          vehicleId: vehicle.id,
          vehicleLabel: vehicle.vehicle_label,
          makeModel: vehicle.make_model,
          latitude: vehicle.latitude,
          longitude: vehicle.longitude,
          heading: vehicle.heading,
          isSimulated: true
        }
      });
    }

    return res.status(400).json({ success: false, message: 'Invalid device role. Must be V2I_DEVICE or V2V_DEVICE.' });
  } catch (err) {
    console.error('[Device Login Error]', err);
    return res.status(500).json({ success: false, message: 'Server error during device authentication.' });
  }
};

// Backward-compatible login endpoint (rejects unverified/non-driver roles safely)
exports.login = async (req, res) => {
  return exports.driverLogin(req, res);
};

exports.register = async (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Self-registration is disabled in Prototype 1. Requesters use Guest OTP; drivers use provisioned test accounts.'
  });
};

exports.getMe = async (req, res) => {
  return res.status(200).json({ success: true, user: req.auth, actor: req.auth });
};
