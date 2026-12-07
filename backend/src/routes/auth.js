import { Router } from 'express';
import {
  getOtpStatus,
  requestRegistrationOtp,
  resendRegistrationOtp,
  verifyRegistrationOtp,
  requestLoginOtp,
  resendLoginOtp,
  verifyLoginOtp,
  requestContactVerifyOtp,
  resendContactVerifyOtp,
  verifyContactOtp,
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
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

router.post('/login/request-otp', otpRequestLimiter, requestLoginOtp);
router.post('/login/resend-otp', otpRequestLimiter, resendLoginOtp);
router.post('/login/verify-otp', otpVerifyLimiter, verifyLoginOtp);

router.post('/verify-contact/request-otp', authenticate, otpRequestLimiter, requestContactVerifyOtp);
router.post('/verify-contact/resend-otp', authenticate, otpRequestLimiter, resendContactVerifyOtp);
router.post('/verify-contact/verify-otp', authenticate, otpVerifyLimiter, verifyContactOtp);

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.get('/me', authenticate, getMe);
router.patch('/profile', authenticate, updateProfile);
router.post('/change-password', authenticate, changePassword);

export default router;
