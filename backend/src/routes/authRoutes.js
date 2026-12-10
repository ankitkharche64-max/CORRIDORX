const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');

// Guest requester simulated OTP routes (Milestone 1)
router.post('/guest/request-otp', authController.requestGuestOtp);
router.post('/guest/verify-otp', authController.verifyGuestOtp);

// Driver & Device authentication
router.post('/driver/login', authController.driverLogin);
router.post('/device/login', authController.deviceLogin);

// Compatibility & profile routes
router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/me', authenticate, authController.getMe);

module.exports = router;
