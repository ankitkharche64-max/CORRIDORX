const db = require('../db');
const repository = require('../db/repository');
const dispatchService = require('../services/dispatchService');
const { ambulanceProvider, isLiveFleetConnected } = require('../services/ambulanceProvider');

exports.getNearbyAmbulances = async (req, res) => {
  try {
    if (!req.query.lat || !req.query.lng) {
      return res.status(400).json({
        success: false,
        message: 'Selected pickup coordinates (lat, lng) are required to generate local ambulances.'
      });
    }

    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const emergencyType = req.query.emergency_type || '';
    const radius = parseFloat(req.query.radius) || 25;

    // Use dynamic India-wide ambulance provider
    const ambulances = await ambulanceProvider.getNearbyAmbulances(lat, lng, radius, emergencyType);

    return res.status(200).json({
      success: true,
      count: ambulances.length,
      userLocation: { lat, lng },
      isLiveFleetConnected,
      fleetType: isLiveFleetConnected ? 'EXTERNAL_REAL_FLEET' : 'DEMO_DYNAMIC_FLEET',
      ambulances
    });
  } catch (err) {
    console.error('[Ambulance Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve ambulances.' });
  }
};

exports.getAmbulanceById = async (req, res) => {
  try {
    if (req.auth.ambulanceId && req.auth.ambulanceId !== req.params.id) {
      return res.status(403).json({ success: false, message: 'Access denied: cannot view another ambulance profile.' });
    }
    const amb = await repository.findAmbulanceById(req.params.id);
    if (!amb) {
      return res.status(404).json({ success: false, message: 'Ambulance not found.' });
    }
    return res.status(200).json({ success: true, ambulance: amb });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.updateAmbulanceStatus = async (req, res) => {
  try {
    if (req.auth.ambulanceId !== req.params.id) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: driver can only update their own assigned ambulance.'
      });
    }

    const { status, availability_state, latitude, longitude } = req.body;
    const rawState = availability_state || status;
    const normalizedState = rawState === 'ONLINE' ? 'AVAILABLE' : rawState;
    if (normalizedState && !['OFFLINE', 'AVAILABLE', 'BUSY'].includes(normalizedState)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid availability_state. Must be OFFLINE, AVAILABLE, or BUSY.'
      });
    }

    const updates = {};
    if (normalizedState) {
      updates.status = normalizedState;
      updates.availability_state = normalizedState;
    }
    if (latitude !== undefined) {
      updates.latitude = parseFloat(latitude);
      updates.latest_lat = parseFloat(latitude);
    }
    if (longitude !== undefined) {
      updates.longitude = parseFloat(longitude);
      updates.latest_lng = parseFloat(longitude);
    }

    const updated = await repository.updateAmbulance(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Ambulance not found.' });
    }

    await repository.logAudit('AMBULANCE', req.params.id, 'AVAILABILITY_UPDATE', req.auth.role, req.auth.id, updates);

    return res.status(200).json({ success: true, ambulance: updated });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to update ambulance status.' });
  }
};
