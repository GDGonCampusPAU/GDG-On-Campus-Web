const express = require('express');
const controller = require('../controllers/eventController');
const authMiddleware = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/roleMiddleware');

const router = express.Router();
router.use(authMiddleware, requireRoles('ORGANIZER', 'ADMIN'));

router.post('/sync', controller.syncNow);
router.get('/status', controller.syncStatus);

module.exports = router;
