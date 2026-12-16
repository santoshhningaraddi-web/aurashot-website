import { Router } from 'express';
import {
  getOtpStatus,
  requestRegistrationOtp,
  resendRegistrationOtp,
  verifyRegistrationOtp,
  requestPhotographerRegistrationOtp,
  resendPhotographerRegistrationOtp,
  verifyPhotographerRegistrationOtp,
  rejectPublicPhotographerRegistration,
  photographerLogin,
  getAdminSetupStatus,
  requestAdminSetupOtp,
  resendAdminSetupOtp,
  verifyAdminSetupOtp,
  setupFirstAdmin,
  adminLogin,
  requestLoginOtp,
  resendLoginOtp,
  verifyLoginOtp,
  requestContactVerifyOtp,
  resendContactVerifyOtp,
  verifyContactOtp,
  register,
  login,
  forgotPassword,
  requestPasswordResetOtp,
  resendPasswordResetOtp,
  verifyPasswordResetOtp,
  validateResetToken,
  resetPassword,
  getMe,
  updateProfile,
  updateProfilePhoto,
  changePassword,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { uploadSelfieMiddleware } from '../middleware/upload.js';
import {
  authLimiter,
  otpRequestLimiter,
  otpVerifyLimiter,
} from '../middleware/rateLimiters.js';

const router = Router();

router.get('/otp-status', getOtpStatus);

router.post('/register/request-otp', otpRequestLimiter, requestRegistrationOtp);
router.post('/register/resend-otp', otpRequestLimiter, resendRegistrationOtp);
router.post('/register/verify-otp', otpVerifyLimiter, verifyRegistrationOtp);

router.post('/photographer/register/request-otp', rejectPublicPhotographerRegistration);
router.post('/photographer/register/resend-otp', rejectPublicPhotographerRegistration);
router.post('/photographer/register/verify-otp', rejectPublicPhotographerRegistration);
router.post('/photographer/login', authLimiter, photographerLogin);

router.get('/admin/setup-status', getAdminSetupStatus);
router.post('/admin/setup/request-otp', otpRequestLimiter, requestAdminSetupOtp);
router.post('/admin/setup/resend-otp', otpRequestLimiter, resendAdminSetupOtp);
router.post('/admin/setup/verify-otp', otpVerifyLimiter, verifyAdminSetupOtp);
router.post('/admin/setup', authLimiter, setupFirstAdmin);
router.post('/admin/login', authLimiter, adminLogin);

router.post('/login/request-otp', otpRequestLimiter, requestLoginOtp);
router.post('/login/resend-otp', otpRequestLimiter, resendLoginOtp);
router.post('/login/verify-otp', otpVerifyLimiter, verifyLoginOtp);

router.post('/verify-contact/request-otp', authenticate, otpRequestLimiter, requestContactVerifyOtp);
router.post('/verify-contact/resend-otp', authenticate, otpRequestLimiter, resendContactVerifyOtp);
router.post('/verify-contact/verify-otp', authenticate, otpVerifyLimiter, verifyContactOtp);

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/forgot-password', otpRequestLimiter, forgotPassword);
router.post('/forgot-password/request-otp', otpRequestLimiter, requestPasswordResetOtp);
router.post('/forgot-password/resend-otp', otpRequestLimiter, resendPasswordResetOtp);
router.post('/forgot-password/verify-otp', otpVerifyLimiter, verifyPasswordResetOtp);
router.get('/reset-password/validate', validateResetToken);
router.post('/reset-password', otpVerifyLimiter, resetPassword);
router.get('/me', authenticate, getMe);
router.patch('/profile', authenticate, updateProfile);
router.post(
  '/profile/photo',
  authenticate,
  uploadSelfieMiddleware.single('profilePhoto'),
  updateProfilePhoto
);
router.post('/change-password', authenticate, changePassword);

export default router;
