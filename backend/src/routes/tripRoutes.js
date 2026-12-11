const express = require('express');
const router = express.Router();
const tripController = require('../controllers/tripController');
const { authenticate, authorize } = require('../middleware/auth');

// Requester creates trip & initiates capability-mapped auto-dispatch
router.post('/request', authenticate, authorize('REQUESTER'), tripController.requestTrip);

// Requester cancels trip before pickup
router.post('/:id/cancel', authenticate, authorize('REQUESTER'), tripController.cancelTrip);

// QR flow excluded in Prototype 1 (Joint SRS v1.1)
router.post('/qr-session', authenticate, (req, res) => {
  return res.status(410).json({ success: false, message: 'QR emergency onboarding is outside Prototype 1 scope.' });
});

// Scoped reads (Requester sees own trips; Driver sees assigned trips + incoming pending offer)
router.get('/active', authenticate, authorize('REQUESTER', 'DRIVER'), tripController.getActiveTrips);
router.get('/:id', authenticate, authorize('REQUESTER', 'DRIVER'), tripController.getTripById);
router.get('/:id/corridor', authenticate, authorize('REQUESTER', 'DRIVER'), tripController.getTripCorridor);

// Driver-only dispatch & trip lifecycle operations (Requester receives 403)
router.post('/:id/respond', authenticate, authorize('DRIVER'), tripController.respondToOffer);
router.post('/:id/select-ambulance', authenticate, authorize('DRIVER'), tripController.selectAmbulance);
router.post('/:id/select-hospital', authenticate, authorize('DRIVER'), tripController.selectHospital);
router.patch('/:id/status', authenticate, authorize('DRIVER'), tripController.updateTripStatus);

module.exports = router;
