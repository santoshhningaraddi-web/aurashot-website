import { Router } from 'express';
import {
  getAdminAnalytics,
  listAllUsers,
  createUserByAdmin,
  updateUserByAdmin,
  listAllPhotosAdmin,
} from '../controllers/adminController.js';
import { authenticate, authorize } from '../middleware/auth.js';

const router = Router();

router.use(authenticate, authorize('admin'));

router.get('/analytics', getAdminAnalytics);
router.get('/users', listAllUsers);
router.post('/users', createUserByAdmin);
router.patch('/users/:userId', updateUserByAdmin);
router.get('/photos', listAllPhotosAdmin);

export default router;
