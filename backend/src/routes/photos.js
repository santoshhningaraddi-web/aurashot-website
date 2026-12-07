import { Router } from 'express';
import {
  uploadEventPhotos,
  listEventPhotos,
  updatePhoto,
  deletePhoto,
  downloadPhotosZip,
  createPhotoShareLink,
  reindexEventAi,
} from '../controllers/photoController.js';
import {
  getMyFaceProfile,
  uploadSelfieAndMatch,
  rematchMyFaces,
  deleteMyFaceData,
} from '../controllers/guestFaceController.js';
import { authenticate, optionalAuth, authorize } from '../middleware/auth.js';
import { uploadPhotoMiddleware, uploadSelfieMiddleware } from '../middleware/upload.js';
import { aiMatchLimiter, uploadLimiter } from '../middleware/rateLimiters.js';

const router = Router({ mergeParams: true });

// Event Photos
router.get('/photos', optionalAuth, listEventPhotos);
router.post(
  '/photos',
  authenticate,
  authorize('photographer', 'admin'),
  uploadLimiter,
  uploadPhotoMiddleware.array('photos', 20),
  uploadEventPhotos
);
router.post('/photos/download-zip', optionalAuth, downloadPhotosZip);
router.post('/photos/:photoId/share-link', optionalAuth, createPhotoShareLink);
router.patch('/photos/:photoId', authenticate, authorize('photographer', 'admin'), updatePhoto);
router.delete('/photos/:photoId', authenticate, authorize('photographer', 'admin'), deletePhoto);
router.post('/photos/reindex-ai', authenticate, authorize('photographer', 'admin'), reindexEventAi);

// Consent-based Guest AI Face Matching (strictly private per authenticated user)
router.get('/face-match/me', authenticate, getMyFaceProfile);
router.post(
  '/face-match/selfie',
  authenticate,
  aiMatchLimiter,
  uploadSelfieMiddleware.single('selfie'),
  uploadSelfieAndMatch
);
router.post('/face-match/rematch', authenticate, aiMatchLimiter, rematchMyFaces);
router.delete('/face-match/me', authenticate, deleteMyFaceData);

export default router;
