const express = require('express');
const controller = require('../controllers/eventController');
const authMiddleware = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/roleMiddleware');
const { uploadGalleryImages } = require('../middleware/uploadMiddleware');

const router = express.Router();
const staff = [authMiddleware, requireRoles('ORGANIZER', 'ADMIN')];

router.get('/', controller.listEvents);
router.get('/admin', ...staff, controller.listAllEvents); // /:slug'dan önce
router.get('/:slug', controller.getEvent);
router.patch('/:id', ...staff, controller.updateEvent);
router.post('/:id/gallery', ...staff, uploadGalleryImages.array('photos'), controller.addGalleryImages);
router.delete('/:id/gallery/:imageId', ...staff, controller.deleteGalleryImage);

module.exports = router;
