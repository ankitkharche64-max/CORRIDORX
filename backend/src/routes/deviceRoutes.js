const express = require('express');
const router = express.Router();
const deviceController = require('../controllers/deviceController');
const { authenticate, authorize } = require('../middleware/auth');

// Public non-PII device selector catalog for V2I/V2V entry points
router.get('/catalog', deviceController.getDeviceCatalog);

// Device-scoped authorized status/alerts endpoints (V2I-08 / V2V-06)
router.get('/v2i/:deviceId/alerts', authenticate, authorize('V2I_DEVICE'), deviceController.getV2IAlerts);
router.get('/v2v/:deviceId/status', authenticate, authorize('V2V_DEVICE'), deviceController.getV2VStatus);

module.exports = router;
