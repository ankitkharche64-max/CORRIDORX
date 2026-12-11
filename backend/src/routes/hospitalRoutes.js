const express = require('express');
const router = express.Router();
const hospitalController = require('../controllers/hospitalController');
const { authenticate, authorize } = require('../middleware/auth');

router.get('/ranked', hospitalController.getRankedHospitals);
router.get('/', hospitalController.getAllHospitals);
router.get('/nearby', hospitalController.searchNearbyPlaces);
router.get('/nearby-places', hospitalController.searchNearbyPlaces);
router.get('/search', hospitalController.searchHospitalsByQuery);
router.get('/:id', hospitalController.getHospitalById);

// Live hospital capacity/bed claims excluded in Prototype 1 (Joint SRS v1.1 Sec 2.2)
router.patch('/:id/beds', authenticate, authorize('DRIVER'), (req, res) => {
  return res.status(410).json({ success: false, message: 'Live hospital bed management is excluded from Prototype 1.' });
});
router.patch('/:id/status', authenticate, authorize('DRIVER'), (req, res) => {
  return res.status(410).json({ success: false, message: 'Live hospital admission status is excluded from Prototype 1.' });
});

module.exports = router;
