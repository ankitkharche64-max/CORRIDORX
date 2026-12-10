const express = require('express');
const router = express.Router();
const ambulanceController = require('../controllers/ambulanceController');
const { authenticate, authorize } = require('../middleware/auth');

router.get('/nearby', authenticate, authorize('DRIVER', 'REQUESTER'), ambulanceController.getNearbyAmbulances);
router.get('/:id', authenticate, authorize('DRIVER'), ambulanceController.getAmbulanceById);
router.patch('/:id/status', authenticate, authorize('DRIVER'), ambulanceController.updateAmbulanceStatus);

module.exports = router;
