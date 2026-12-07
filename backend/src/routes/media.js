import { Router } from 'express';
import { serveSignedMedia } from '../controllers/mediaController.js';

const router = Router();

router.get('/access', serveSignedMedia);

export default router;
