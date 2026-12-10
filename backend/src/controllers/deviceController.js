const repository = require('../db/repository');

exports.getDeviceCatalog = async (req, res) => {
  try {
    const [intersections, simulatedVehicles] = await Promise.all([
      repository.findIntersections(),
      repository.findSimulatedVehicles()
    ]);

    return res.status(200).json({
      success: true,
      intersections,
      simulatedVehicles
    });
  } catch (err) {
    console.error('[Device Catalog Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve device catalog.' });
  }
};

exports.getV2IAlerts = async (req, res) => {
  try {
    const { deviceId } = req.params;
    if (req.auth.deviceId !== deviceId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: V2I device cannot view alerts for another intersection device.'
      });
    }

    const intersection = await repository.findIntersectionByDeviceId(deviceId);
    if (!intersection) {
      return res.status(404).json({ success: false, message: 'Intersection device not found.' });
    }

    const alerts = await repository.findAlertsForDevice(deviceId);
    const { device_secret_hash, ...safeIntersection } = intersection;

    return res.status(200).json({
      success: true,
      intersection: safeIntersection,
      alerts
    });
  } catch (err) {
    console.error('[V2I Alerts Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve V2I device alerts.' });
  }
};

exports.getV2VStatus = async (req, res) => {
  try {
    const { deviceId } = req.params;
    if (req.auth.deviceId !== deviceId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: V2V device cannot access another vehicle device.'
      });
    }

    const vehicle = await repository.findSimulatedVehicleByDeviceId(deviceId);
    if (!vehicle) {
      return res.status(404).json({ success: false, message: 'Simulated vehicle device not found.' });
    }

    const alerts = await repository.findAlertsForDevice(deviceId);
    const { device_secret_hash, ...safeVehicle } = vehicle;

    return res.status(200).json({
      success: true,
      vehicle: safeVehicle,
      alerts
    });
  } catch (err) {
    console.error('[V2V Status Error]', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve V2V device status.' });
  }
};
