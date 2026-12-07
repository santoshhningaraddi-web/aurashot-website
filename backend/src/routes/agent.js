import { Router } from 'express';
import {
  listAgentDevices,
  createAgentDevice,
  deleteAgentDevice,
  agentHandshake,
  agentHeartbeat,
  agentUploadPhoto,
} from '../controllers/agentController.js';
import { authenticate, authorize, authenticateAgent } from '../middleware/auth.js';
import { uploadPhotoMiddleware } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';

const router = Router();

// Photographer / Admin device pairing
router.get('/devices', authenticate, authorize('photographer', 'admin'), listAgentDevices);
router.post('/devices', authenticate, authorize('photographer', 'admin'), createAgentDevice);
router.delete('/devices/:deviceId', authenticate, authorize('photographer', 'admin'), deleteAgentDevice);

// Local DSLR Upload Agent endpoints
router.get('/handshake', authenticateAgent, agentHandshake);
router.post('/heartbeat', authenticateAgent, agentHeartbeat);
router.post(
  '/upload',
  authenticateAgent,
  uploadLimiter,
  uploadPhotoMiddleware.single('photo'),
  agentUploadPhoto
);

export default router;
