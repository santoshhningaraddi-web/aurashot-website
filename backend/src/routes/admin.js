import { Router } from 'express';
import {
  getAdminAnalytics,
  listAllUsers,
  listPhotographers,
  generateUniquePhotographerIdEndpoint,
  createPhotographerByAdmin,
  updatePhotographerByAdmin,
  reviewPhotographerApplication,
  createUserByAdmin,
  updateUserByAdmin,
  listAllPhotosAdmin,
  listAdmins,
  requestCreateAdminOtp,
  resendCreateAdminOtp,
  verifyCreateAdminOtp,
  updateAdminAccount,
} from '../controllers/adminController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { otpRequestLimiter, otpVerifyLimiter } from '../middleware/rateLimiters.js';

const router = Router();

router.use(authenticate, authorize('admin'));

router.get('/analytics', getAdminAnalytics);
router.get('/admins', listAdmins);
router.post('/admins/request-otp', otpRequestLimiter, requestCreateAdminOtp);
router.post('/admins/resend-otp', otpRequestLimiter, resendCreateAdminOtp);
router.post('/admins/verify-otp', otpVerifyLimiter, verifyCreateAdminOtp);
router.patch('/admins/:userId', updateAdminAccount);
router.get('/photographers', listPhotographers);
router.post('/photographers/generate-id', generateUniquePhotographerIdEndpoint);
router.post('/photographers', createPhotographerByAdmin);
router.patch('/photographers/:userId', updatePhotographerByAdmin);
router.patch('/photographers/:userId/review', reviewPhotographerApplication);
router.get('/users', listAllUsers);
router.post('/users', createUserByAdmin);
router.patch('/users/:userId', updateUserByAdmin);
router.get('/photos', listAllPhotosAdmin);

export default router;
