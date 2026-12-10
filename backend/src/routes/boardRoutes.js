const express = require('express');
const router = express.Router();
const boardController = require('../controllers/boardController');
const { authenticate, authorize } = require('../middleware/auth');

router.get('/status', authenticate, authorize('DRIVER', 'V2I_DEVICE'), boardController.getBoardsStatus);

// SRS V2I-05: No manual intersection alert trigger allowed
router.post('/:id/override', authenticate, (req, res) => {
  return res.status(410).json({
    success: false,
    message: 'Manual intersection alert override is disabled (SRS V2I-05).'
  });
});

module.exports = router;
