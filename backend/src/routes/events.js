import { Router } from 'express';
import {
  listEvents,
  createEvent,
  getEventById,
  updateEvent,
  uploadEventCover,
  deleteEvent,
  getEventQrCode,
  accessEventBySlug,
  verifyEventPin,
  getGuestDashboardData,
} from '../controllers/eventController.js';
import { authenticate, optionalAuth, authorize } from '../middleware/auth.js';
import { uploadPhotoMiddleware } from '../middleware/upload.js';

const router = Router();

// Guest / QR public access routes
router.get('/access/:slug', optionalAuth, accessEventBySlug);
router.post('/access/:slug/verify-pin', verifyEventPin);
router.get('/guest/dashboard', authenticate, getGuestDashboardData);

// Authenticated / studio routes
router.get('/', optionalAuth, listEvents);
router.post(
  '/',
  authenticate,
  authorize('photographer', 'admin'),
  uploadPhotoMiddleware.single('cover'),
  createEvent
);
router.get('/:id', authenticate, authorize('photographer', 'admin'), getEventById);
router.patch('/:id', authenticate, authorize('photographer', 'admin'), updateEvent);
router.post(
  '/:id/cover',
  authenticate,
  authorize('photographer', 'admin'),
  uploadPhotoMiddleware.single('cover'),
  uploadEventCover
);
router.delete('/:id', authenticate, authorize('photographer', 'admin'), deleteEvent);
router.get('/:id/qr', authenticate, authorize('photographer', 'admin'), getEventQrCode);

export default router;
