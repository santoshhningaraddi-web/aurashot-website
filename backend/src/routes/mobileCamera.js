import { Router } from 'express';
import {
  listMobileCameras,
  createMobileCamera,
  deleteMobileCamera,
  mobileHandshake,
  mobileUpdateStatus,
  mobileUploadPhoto,
} from '../controllers/mobileCameraController.js';
import { authenticate, authorize, authenticateMobileDevice } from '../middleware/auth.js';
import { uploadPhotoMiddleware } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';

const router = Router();

// Photographer / Admin mobile camera pairing
router.get('/devices', authenticate, authorize('photographer', 'admin'), listMobileCameras);
router.post('/devices', authenticate, authorize('photographer', 'admin'), createMobileCamera);
router.delete('/devices/:deviceId', authenticate, authorize('photographer', 'admin'), deleteMobileCamera);

// Mobile Phone Camera Connection endpoints
router.get('/handshake', authenticateMobileDevice, mobileHandshake);
router.post('/status', authenticateMobileDevice, mobileUpdateStatus);
router.post(
  '/upload',
  authenticateMobileDevice,
  uploadLimiter,
  uploadPhotoMiddleware.single('photo'),
  mobileUploadPhoto
);

export default router;
