import sharp from 'sharp';
import { z } from 'zod';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { OtpChallenge } from '../models/OtpChallenge.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { generateRandomToken, sha256Hex, signJwt } from '../utils/tokens.js';
import { resolveBrowserClientOrigin } from '../utils/network.js';
import { logActivity } from '../utils/activity.js';
import { normalizeMobileNumber, maskEmail, maskMobileNumber } from '../utils/phone.js';
import { serializeUser } from '../utils/userSerializer.js';
import { getStorageProvider } from '../services/storage/index.js';
import { assertValidImageBuffers } from '../middleware/upload.js';
import {
  ensureRuntimeOwnerToken,
  clearRuntimeOwnerToken,
  isOwnerSetupConfigured,
  verifyOwnerSetupAuthorization,
} from '../services/adminSetupService.js';
import {
  generateSixDigitOtp,
  hashOtp,
  verifyOtpHash,
  dispatchOtp,
  getOtpDeliveryStatus,
  sendPasswordResetEmail,
} from '../services/otpService.js';

const optionalEmailSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z.union([z.literal(''), z.string().email('Please provide a valid email address')]).optional().default('')
);

const optionalPasswordSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v : ''),
  z
    .union([
      z.literal(''),
      z.string().min(6, 'Password must be at least 6 characters').max(128),
    ])
    .optional()
    .default('')
);

const requestOtpSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: optionalEmailSchema,
  password: optionalPasswordSchema,
  role: z.enum(['guest']).optional().default('guest'),
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
  channel: z.enum(['email', 'sms']),
});

const loginRequestOtpSchema = z.object({
  channel: z.enum(['email', 'sms']),
  email: optionalEmailSchema,
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
  autoCreateGuest: z.boolean().optional().default(false),
  name: z.string().trim().max(120).optional().default(''),
  portal: z.enum(['guest', 'photographer', 'admin']).optional(),
});

const verifyContactRequestSchema = z.object({
  channel: z.enum(['email', 'sms']),
  email: optionalEmailSchema,
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
});

const verifyOtpSchema = z.object({
  challengeId: z.string().trim().min(6, 'Missing verification session ID'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit number'),
});

const loginSchema = z.object({
  email: z.string().trim().min(3, 'Email or mobile number with country code is required'),
  password: z.string().min(1, 'Password is required'),
});

const portfolioUrlSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z
    .string()
    .min(1, 'Portfolio URL is required')
    .max(300)
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'Portfolio URL must be a valid http:// or https:// website link')
);

const photographerRequestOtpSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
    email: z.string().trim().email('Please provide a valid email address'),
    phone: z.string().trim().min(5, 'Mobile number is required').max(30),
    countryCode: z.string().trim().max(8).optional().default('+91'),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(128, 'Password must be 128 characters or fewer'),
    confirmPassword: z.string().min(6, 'Please confirm your password').max(128),
    studioName: z.string().trim().min(2, 'Studio name must be at least 2 characters').max(120),
    location: z.string().trim().min(2, 'Location is required').max(160),
    experience: z.string().trim().min(1, 'Photography experience is required').max(120),
    portfolioUrl: portfolioUrlSchema,
    channel: z.enum(['email', 'sms']),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const adminSetupSchema = z
  .object({
    name: z.string().trim().min(2, 'Admin name must be at least 2 characters').max(120),
    email: z.string().trim().email('Please provide a valid admin email address'),
    phone: z.string().trim().min(5, 'Mobile number is required').max(30),
    countryCode: z.string().trim().max(8).optional().default('+91'),
    password: z
      .string()
      .min(8, 'Admin password must be at least 8 characters')
      .max(128, 'Password must be 128 characters or fewer'),
    confirmPassword: z.string().min(8, 'Please confirm your password').max(128),
    setupKey: z.string().trim().min(1, 'Admin setup key is required'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const sanitizeUser = serializeUser;

function formatMaskedTarget(channel, email, phone) {
  return channel === 'email' ? maskEmail(email) : maskMobileNumber(phone);
}

function buildDeliveryNotice(channel, maskedTarget, deliveryResult) {
  if (deliveryResult?.deliveryMode === 'self_managed_dev' || deliveryResult?.deliveryMode === 'console') {
    return `Dev mode: Self-managed ${channel === 'email' ? 'Email' : 'SMS'} OTP generated for ${maskedTarget} (no external delivery provider configured — view OTP in backend terminal).`;
  }
  return channel === 'email'
    ? `Verification OTP sent to ${maskedTarget}`
    : `Verification SMS OTP sent to ${maskedTarget}`;
}

async function ensureNoCooldown({ purpose, channel, target, now }) {
  const existingChallenge = await OtpChallenge.findOne({
    purpose,
    channel,
    target,
    locked: false,
    expiresAt: { $gt: new Date(now) },
  }).sort({ createdAt: -1 });

  if (existingChallenge && existingChallenge.resendAvailableAt.getTime() > now) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existingChallenge.resendAvailableAt.getTime() - now) / 1000)
    );
    return retryAfterSeconds;
  }
  return 0;
}

async function validateAndConsumeChallenge({ challengeId, otp, expectedPurpose }) {
  const challenge = await OtpChallenge.findOne({ challengeId });
  if (!challenge || (expectedPurpose && challenge.purpose !== expectedPurpose)) {
    return {
      errorStatus: 404,
      errorBody: {
        error: 'Verification session not found or expired. Please request a new OTP.',
      },
    };
  }

  if (challenge.locked || challenge.attempts >= challenge.maxAttempts) {
    return {
      errorStatus: 429,
      errorBody: {
        error: 'Maximum incorrect OTP attempts reached. Please request a new OTP.',
        attemptsRemaining: 0,
        locked: true,
      },
    };
  }

  if (challenge.expiresAt.getTime() <= Date.now()) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    return {
      errorStatus: 410,
      errorBody: {
        error: `This OTP has expired after ${env.otp.expiryMinutes} minutes. Please request a new OTP.`,
      },
    };
  }

  const isMatch = verifyOtpHash(otp, challenge.otpSalt, challenge.otpHash);
  if (!isMatch) {
    challenge.attempts += 1;
    if (challenge.attempts >= challenge.maxAttempts) {
      challenge.locked = true;
    }
    await challenge.save();

    const remaining = Math.max(0, challenge.maxAttempts - challenge.attempts);
    return {
      errorStatus: challenge.locked ? 429 : 400,
      errorBody: {
        error: challenge.locked
          ? 'Too many incorrect OTP attempts. Request a new OTP to continue.'
          : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        attemptsRemaining: remaining,
        locked: challenge.locked,
      },
    };
  }

  return { challenge };
}

async function handleResendChallenge(req, res, expectedPurpose) {
  try {
    const challengeId = String(req.body?.challengeId || '').trim();
    if (!challengeId) {
      return res.status(400).json({ error: 'Verification session ID is required' });
    }

    const challenge = await OtpChallenge.findOne({ challengeId });
    if (!challenge || (expectedPurpose && challenge.purpose !== expectedPurpose)) {
      return res.status(404).json({
        error: 'Verification session not found or expired. Please request a new OTP.',
      });
    }

    if (expectedPurpose === 'verify_contact' && req.user) {
      if (!challenge.userId || challenge.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ error: 'Unauthorized verification session' });
      }
    }

    const now = Date.now();
    if (challenge.expiresAt.getTime() <= now) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(410).json({
        error: `OTP session expired (${env.otp.expiryMinutes}-minute limit). Please request a new OTP.`,
      });
    }

    if (challenge.resendAvailableAt.getTime() > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((challenge.resendAvailableAt.getTime() - now) / 1000)
      );
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before resending OTP.`,
        retryAfterSeconds,
      });
    }

    if (challenge.resendCount >= 5) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(429).json({
        error: 'Maximum resend attempts reached. Please start a new OTP request.',
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const statusInfo = getOtpDeliveryStatus();
    const isDummyReset = challenge.purpose === 'password_reset' && !challenge.userId;

    let otpSalt;
    let otpHash;
    let deliveryResult;

    if (isDummyReset) {
      ({ otpSalt, otpHash } = hashOtp(generateRandomToken('dummy_', 16)));
      const fallbackMode =
        challenge.channel === 'email'
          ? statusInfo.emailLiveConfigured
            ? 'smtp'
            : 'self_managed_dev'
          : statusInfo.smsLiveConfigured
          ? statusInfo.smsProvider
          : 'self_managed_dev';
      deliveryResult = { deliveryMode: fallbackMode };
    } else {
      const otp = generateSixDigitOtp();
      ({ otpSalt, otpHash } = hashOtp(otp));
      deliveryResult = await dispatchOtp({
        channel: challenge.channel,
        email: challenge.email,
        phone: challenge.phone,
        otp,
        name: challenge.name,
        purpose: challenge.purpose,
        expiryMinutes,
      });
    }

    challenge.otpSalt = otpSalt;
    challenge.otpHash = otpHash;
    challenge.attempts = 0;
    challenge.locked = false;
    challenge.resendCount += 1;
    challenge.resendAvailableAt = new Date(now + cooldownSeconds * 1000);
    challenge.expiresAt = new Date(now + expiryMinutes * 60 * 1000);
    await challenge.save();

    const maskedTarget = formatMaskedTarget(challenge.channel, challenge.email, challenge.phone);
    const isSelfManagedDev =
      deliveryResult?.deliveryMode === 'self_managed_dev' ||
      deliveryResult?.deliveryMode === 'console';

    const resendMessage =
      challenge.purpose === 'password_reset'
        ? isSelfManagedDev
          ? `Dev mode: If an account is registered with ${maskedTarget}, a new 6-digit OTP has been generated (view OTP in backend terminal).`
          : `If an account is registered with ${maskedTarget}, a new 6-digit OTP has been sent.`
        : isSelfManagedDev
        ? `Dev mode: New self-managed 6-digit OTP generated for ${maskedTarget} (view OTP in backend terminal)`
        : `A new 6-digit OTP has been sent to ${maskedTarget}`;

    return res.json({
      message: resendMessage,
      challengeId: challenge.challengeId,
      purpose: challenge.purpose,
      channel: challenge.channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || challenge.channel,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts: challenge.maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[OTP] Resend failed (${expectedPurpose || 'auth'}): ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to resend verification OTP' });
  }
}

export async function getOtpStatus(_req, res) {
  const status = getOtpDeliveryStatus();
  return res.json({
    ...status,
    expirySeconds: env.otp.expiryMinutes * 60,
    resendCooldownSeconds: env.otp.resendCooldownSeconds,
    maxAttempts: env.otp.maxAttempts,
  });
}

export async function requestRegistrationOtp(req, res) {
  try {
    const parsed = requestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid registration details',
      });
    }

    const { name, email, password, phone, countryCode, channel } = parsed.data;
    const role = 'guest';
    const cleanEmail = email ? email.toLowerCase() : '';

    if (channel === 'email' && !cleanEmail) {
      return res.status(400).json({ error: 'Please provide a valid email address for Email OTP.' });
    }

    let normalizedPhone = '';
    if (channel === 'sms' || String(phone || '').trim().length > 0) {
      const normalized = normalizeMobileNumber(phone, countryCode);
      if (!normalized) {
        return res.status(400).json({
          error:
            'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671, +44 7911123456).',
        });
      }
      normalizedPhone = normalized;
    }

    if (cleanEmail) {
      const dupEmail = await User.findOne({ email: cleanEmail }).select('_id');
      if (dupEmail) {
        return res.status(409).json({
          error: 'An account with this email address already exists. Try signing in with Email OTP.',
        });
      }
    }
    if (normalizedPhone) {
      const dupPhone = await User.findOne({ phone: normalizedPhone }).select('_id');
      if (dupPhone) {
        return res.status(409).json({
          error: 'An account with this mobile number already exists. Try signing in with Mobile SMS OTP.',
        });
      }
    }

    const target = channel === 'email' ? cleanEmail : normalizedPhone;
    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'register',
      channel,
      target,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;

    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const passwordHash = password ? await User.hashPassword(password) : '';
    const challengeId = generateRandomToken('otp_', 16);

    const deliveryResult = await dispatchOtp({
      channel,
      email: cleanEmail,
      phone: normalizedPhone,
      otp,
      name,
      purpose: 'register',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'register', channel, target });

    await OtpChallenge.create({
      challengeId,
      purpose: 'register',
      channel,
      target,
      name,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: 'guest',
      studioName: '',
      otpHash,
      otpSalt,
      attempts: 0,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
      locked: false,
    });

    const maskedTarget = formatMaskedTarget(channel, cleanEmail, normalizedPhone);

    return res.status(201).json({
      message: buildDeliveryNotice(channel, maskedTarget, deliveryResult),
      challengeId,
      purpose: 'register',
      channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || channel,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[OTP] Registration OTP failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send verification OTP' });
  }
}

export async function resendRegistrationOtp(req, res) {
  return handleResendChallenge(req, res, 'register');
}

export async function verifyRegistrationOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const { challengeId, otp } = parsed.data;
    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'register',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;

    if (challenge.email) {
      const dupEmail = await User.findOne({ email: challenge.email }).select('_id');
      if (dupEmail) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
    }
    if (challenge.phone) {
      const dupPhone = await User.findOne({ phone: challenge.phone }).select('_id');
      if (dupPhone) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({
          error: 'An account with this mobile number already exists.',
        });
      }
    }

    const user = await User.create({
      name: challenge.name,
      email: challenge.email || '',
      phone: challenge.phone || '',
      passwordHash: challenge.passwordHash || '',
      role: 'guest',
      studioName: '',
      emailVerified: challenge.channel === 'email',
      phoneVerified: challenge.channel === 'sms',
      verificationMethod: challenge.channel === 'email' ? 'email_otp' : 'sms_otp',
      lastLoginAt: new Date(),
    });

    await OtpChallenge.deleteOne({ _id: challenge._id });

    await logActivity({
      actor: user,
      action: 'user.registered',
      summary: `${user.name} registered as ${user.role} (${challenge.channel.toUpperCase()} OTP verified)`,
    });

    const token = signJwt(user);
    return res.status(201).json({
      message: 'Account verified and created successfully!',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'An account with this email or mobile number already exists.',
      });
    }
    return res.status(500).json({ error: err.message || 'OTP verification failed' });
  }
}

export async function requestLoginOtp(req, res) {
  try {
    const parsed = loginRequestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid OTP sign-in request',
      });
    }

    const { channel, email, phone, countryCode, autoCreateGuest, name, portal } = parsed.data;
    const cleanEmail = email ? email.toLowerCase() : '';
    let normalizedPhone = '';
    let user = null;

    if (channel === 'email') {
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      user = await User.findOne({ email: cleanEmail });
    } else if (String(phone || '').trim()) {
      const normalized = normalizeMobileNumber(phone, countryCode);
      if (!normalized) {
        return res.status(400).json({
          error:
            'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671, +44 7911123456).',
        });
      }
      normalizedPhone = normalized;
      user = await User.findOne({ phone: normalizedPhone });
    } else if (cleanEmail) {
      // Allow looking up a registered user's mobile number by their account email
      user = await User.findOne({ email: cleanEmail });
      if (!user) {
        return res.status(404).json({
          error: 'No account found with this email address. Please register first.',
        });
      }
      if (!user.phone) {
        return res.status(400).json({
          error: 'No mobile number is registered on this account. Enter your mobile number or use Email OTP.',
        });
      }
      normalizedPhone = user.phone;
    } else {
      return res.status(400).json({
        error: 'Enter a valid mobile number with country code (e.g. +91 9876543210).',
      });
    }

    if (portal === 'photographer' || (user && user.role === 'photographer')) {
      return res.status(403).json({
        error: 'Photographers must sign in using their Admin-issued Photographer ID and password.',
      });
    }
    if (user && !user.isActive) {
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }
    if (user && portal && user.role !== portal) {
      return res.status(403).json({
        error:
          portal === 'admin'
            ? 'Administrator privileges are required for the Admin portal.'
            : `Please sign in through the Admin login portal.`,
      });
    }

    if (!user && (!autoCreateGuest || (portal && portal !== 'guest'))) {
      return res.status(404).json({
        error:
          channel === 'email'
            ? 'No account found with this email address. Please register first.'
            : 'No account found with this mobile number. Please register first.',
      });
    }

    const target = channel === 'email' ? cleanEmail : normalizedPhone;
    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'login',
      channel,
      target,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const challengeId = generateRandomToken('otp_', 16);

    const displayName =
      user?.name ||
      name ||
      (cleanEmail ? cleanEmail.split('@')[0] : 'AuraShot Guest');

    const deliveryResult = await dispatchOtp({
      channel,
      email: cleanEmail,
      phone: normalizedPhone,
      otp,
      name: displayName,
      purpose: 'login',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'login', channel, target });

    await OtpChallenge.create({
      challengeId,
      purpose: 'login',
      userId: user?._id || null,
      autoCreateGuest: Boolean(!user && autoCreateGuest),
      channel,
      target,
      name: displayName,
      email: cleanEmail,
      phone: normalizedPhone,
      role: 'guest',
      otpHash,
      otpSalt,
      attempts: 0,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
      locked: false,
    });

    const maskedTarget = formatMaskedTarget(channel, cleanEmail, normalizedPhone);

    return res.status(201).json({
      message: buildDeliveryNotice(channel, maskedTarget, deliveryResult),
      challengeId,
      purpose: 'login',
      channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || channel,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[OTP] Sign-in OTP failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send sign-in OTP' });
  }
}

export async function resendLoginOtp(req, res) {
  return handleResendChallenge(req, res, 'login');
}

export async function verifyLoginOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const { challengeId, otp } = parsed.data;
    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'login',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    let user = challenge.userId ? await User.findById(challenge.userId) : null;

    if (!user && challenge.autoCreateGuest) {
      const existing =
        challenge.channel === 'email'
          ? await User.findOne({ email: challenge.email })
          : await User.findOne({ phone: challenge.phone });

      if (existing) {
        user = existing;
      } else {
        user = await User.create({
          name: challenge.name || 'AuraShot Guest',
          email: challenge.email || '',
          phone: challenge.phone || '',
          passwordHash: '',
          role: 'guest',
          emailVerified: challenge.channel === 'email',
          phoneVerified: challenge.channel === 'sms',
          verificationMethod: challenge.channel === 'email' ? 'email_otp' : 'sms_otp',
          lastLoginAt: new Date(),
        });

        await logActivity({
          actor: user,
          action: 'user.registered',
          summary: `${user.name} joined as guest via ${challenge.channel.toUpperCase()} OTP`,
        });
      }
    }

    if (!user) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(404).json({ error: 'Account not found. Please register first.' });
    }
    if (!user.isActive) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }

    if (challenge.channel === 'email') user.emailVerified = true;
    if (challenge.channel === 'sms') user.phoneVerified = true;
    user.lastLoginAt = new Date();
    await user.save();

    await OtpChallenge.deleteOne({ _id: challenge._id });

    const token = signJwt(user);
    return res.json({
      message: 'OTP verified! Signed in successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'OTP sign-in verification failed' });
  }
}

export async function requestContactVerifyOtp(req, res) {
  try {
    const parsed = verifyContactRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid verification target',
      });
    }

    const { channel, email, phone, countryCode } = parsed.data;
    const cleanEmail = email ? email.toLowerCase() : '';
    let normalizedPhone = '';

    if (channel === 'email') {
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      const dup = await User.findOne({ email: cleanEmail, _id: { $ne: req.user._id } }).select('_id');
      if (dup) {
        return res.status(409).json({ error: 'This email address is already linked to another account.' });
      }
    } else {
      const normalized = normalizeMobileNumber(phone, countryCode);
      if (!normalized) {
        return res.status(400).json({
          error:
            'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671).',
        });
      }
      normalizedPhone = normalized;
      const dup = await User.findOne({ phone: normalizedPhone, _id: { $ne: req.user._id } }).select(
        '_id'
      );
      if (dup) {
        return res.status(409).json({ error: 'This mobile number is already linked to another account.' });
      }
    }

    const target = channel === 'email' ? cleanEmail : normalizedPhone;
    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'verify_contact',
      channel,
      target,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const challengeId = generateRandomToken('otp_', 16);

    const deliveryResult = await dispatchOtp({
      channel,
      email: cleanEmail,
      phone: normalizedPhone,
      otp,
      name: req.user.name,
      purpose: 'verify_contact',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'verify_contact', channel, target });

    await OtpChallenge.create({
      challengeId,
      purpose: 'verify_contact',
      userId: req.user._id,
      channel,
      target,
      name: req.user.name,
      email: cleanEmail,
      phone: normalizedPhone,
      otpHash,
      otpSalt,
      attempts: 0,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
      locked: false,
    });

    const maskedTarget = formatMaskedTarget(channel, cleanEmail, normalizedPhone);

    return res.status(201).json({
      message: buildDeliveryNotice(channel, maskedTarget, deliveryResult),
      challengeId,
      purpose: 'verify_contact',
      channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || channel,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[OTP] Contact verification OTP failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send verification OTP' });
  }
}

export async function resendContactVerifyOtp(req, res) {
  return handleResendChallenge(req, res, 'verify_contact');
}

export async function verifyContactOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const { challengeId, otp } = parsed.data;
    const existing = await OtpChallenge.findOne({ challengeId });
    if (
      existing &&
      existing.userId &&
      existing.userId.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ error: 'Unauthorized verification session' });
    }

    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'verify_contact',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ error: 'User account not found' });
    }

    if (challenge.channel === 'email') {
      const dup = await User.findOne({ email: challenge.email, _id: { $ne: user._id } }).select('_id');
      if (dup) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({ error: 'This email address is already linked to another account.' });
      }
      user.email = challenge.email;
      user.emailVerified = true;
    } else {
      const dup = await User.findOne({ phone: challenge.phone, _id: { $ne: user._id } }).select('_id');
      if (dup) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({ error: 'This mobile number is already linked to another account.' });
      }
      user.phone = challenge.phone;
      user.phoneVerified = true;
    }

    await user.save();
    await OtpChallenge.deleteOne({ _id: challenge._id });

    return res.json({
      message:
        challenge.channel === 'email'
          ? 'Email address verified and updated!'
          : 'Mobile number verified and updated!',
      user: sanitizeUser(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Contact already linked to another account.' });
    }
    return res.status(500).json({ error: err.message || 'Contact verification failed' });
  }
}

export async function register(_req, res) {
  return res.status(400).json({
    error:
      'OTP verification is required before account creation. Verify via Email OTP or Mobile SMS OTP first.',
  });
}

async function performPasswordLogin(req, res, expectedRole = null) {
  try {
    const body = {
      email: req.body?.email || req.body?.identifier || '',
      password: req.body?.password || '',
    };
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: 'Valid email or mobile number and password are required' });
    }
    const rawIdentifier = parsed.data.email.trim();
    const { password } = parsed.data;

    let query = { email: rawIdentifier.toLowerCase() };
    let isPhoneLogin = false;
    if (!rawIdentifier.includes('@')) {
      const normalizedMobile = normalizeMobileNumber(rawIdentifier);
      if (!normalizedMobile) {
        return res.status(400).json({
          error:
            'Please enter a valid email address or mobile number with country code (e.g. +91 9876543210).',
        });
      }
      query = { phone: normalizedMobile };
      isPhoneLogin = true;
    }

    const user = await User.findOne(query).select('+passwordHash');
    if (!user) {
      return res.status(404).json({
        error: isPhoneLogin
          ? 'No account found with this mobile number. Please register first.'
          : 'No account found with this email address. Please register first.',
      });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }
    if (!expectedRole && user.role === 'photographer') {
      return res.status(403).json({
        error: 'Photographers must sign in through the Photographer Login portal using their Photographer ID.',
      });
    }
    if (expectedRole && user.role !== expectedRole) {
      return res.status(403).json({
        error:
          expectedRole === 'admin'
            ? 'Administrator privileges are required for Admin login.'
            : 'This login is for registered Photographer accounts only.',
      });
    }
    if (!user.passwordHash) {
      return res.status(401).json({
        error: 'This account uses passwordless OTP sign-in. Sign in with Email OTP or Mobile SMS OTP.',
      });
    }
    const valid = await user.comparePassword(password);
    if (!valid) {
      return res.status(401).json({
        error: 'Incorrect password. Please check your password or use Email/SMS OTP or Forgot Password.',
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signJwt(user);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Login failed' });
  }
}

export async function login(req, res) {
  return performPasswordLogin(req, res, null);
}

export async function photographerLogin(req, res) {
  try {
    const rawId = String(req.body?.photographerId || '').trim().toUpperCase();
    const password = String(req.body?.password || '');

    if (!rawId || !/^[A-Z0-9_-]{4,24}$/.test(rawId) || rawId.includes('@')) {
      return res.status(400).json({
        error:
          'Enter your valid Admin-issued Photographer ID (e.g. AS-PH-123456) and password.',
      });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password is required.' });
    }

    const user = await User.findOne({ photographerId: rawId, role: 'photographer' }).select(
      '+passwordHash'
    );
    if (!user) {
      return res.status(404).json({
        error: 'No photographer account found for this Photographer ID.',
      });
    }
    if (!user.isActive) {
      return res.status(403).json({
        error: 'Your photographer account has been deactivated by an administrator.',
      });
    }
    if (!user.passwordHash) {
      return res.status(403).json({
        error: 'Password not configured. Contact your administrator to issue a temporary password.',
      });
    }

    const valid = await user.comparePassword(password);
    if (!valid) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }

    // Enforce single-use temporary password policy
    if (user.mustChangePassword) {
      if (user.tempPasswordUsedAt) {
        return res.status(403).json({
          error:
            'This single-use temporary password has already been used. Contact your administrator to issue a new temporary password.',
        });
      }
      user.tempPasswordUsedAt = new Date();
      user.lastLoginAt = new Date();
      await user.save();

      const tempToken = signJwt(user, { scope: 'password_change_required', expiresIn: '20m' });
      return res.json({
        message: 'Temporary password verified. You must set a new permanent password to continue.',
        mustChangePassword: true,
        token: tempToken,
        user: sanitizeUser(user),
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signJwt(user);
    return res.json({
      mustChangePassword: false,
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Photographer sign-in failed' });
  }
}

export async function rejectPublicPhotographerRegistration(_req, res) {
  return res.status(403).json({
    error:
      'Public photographer registration is disabled. Photographer accounts are created exclusively by administrators.',
  });
}

export async function adminLogin(req, res) {
  return performPasswordLogin(req, res, 'admin');
}

export async function requestPhotographerRegistrationOtp(req, res) {
  try {
    const parsed = photographerRequestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please complete all required photographer details',
      });
    }

    const {
      name,
      email,
      phone,
      countryCode,
      password,
      studioName,
      location,
      experience,
      portfolioUrl,
      channel,
    } = parsed.data;
    const cleanEmail = email.toLowerCase();

    const normalizedPhone = normalizeMobileNumber(phone, countryCode);
    if (!normalizedPhone) {
      return res.status(400).json({
        error:
          'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671, +44 7911123456).',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: 'Please upload a valid JPEG, PNG, or WEBP profile photo.',
      });
    }
    let resizedAvatar;
    try {
      assertValidImageBuffers([req.file]);
      resizedAvatar = await sharp(req.file.buffer)
        .rotate()
        .resize(400, 400, { fit: 'cover' })
        .jpeg({ quality: 84 })
        .toBuffer();
    } catch (imgErr) {
      return res.status(400).json({
        error: imgErr.message || 'Uploaded profile photo is not a valid JPEG, PNG, or WEBP image.',
      });
    }

    const [dupEmail, dupPhone] = await Promise.all([
      User.findOne({ email: cleanEmail }).select('_id'),
      User.findOne({ phone: normalizedPhone }).select('_id'),
    ]);
    if (dupEmail) {
      return res.status(409).json({
        error: 'An account with this email address already exists. Please sign in instead.',
      });
    }
    if (dupPhone) {
      return res.status(409).json({
        error: 'An account with this mobile number already exists. Please sign in instead.',
      });
    }

    const target = channel === 'email' ? cleanEmail : normalizedPhone;
    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'register',
      channel,
      target,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const passwordHash = await User.hashPassword(password);
    const challengeId = generateRandomToken('otp_', 16);

    const deliveryResult = await dispatchOtp({
      channel,
      email: cleanEmail,
      phone: normalizedPhone,
      otp,
      name,
      purpose: 'register',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'register', channel, target });

    await OtpChallenge.create({
      challengeId,
      purpose: 'register',
      channel,
      target,
      name,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: 'photographer',
      studioName,
      location,
      experience,
      portfolioUrl,
      profilePhotoData: resizedAvatar.toString('base64'),
      profilePhotoMime: 'image/jpeg',
      otpHash,
      otpSalt,
      attempts: 0,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
      locked: false,
    });

    const maskedTarget = formatMaskedTarget(channel, cleanEmail, normalizedPhone);

    return res.status(201).json({
      message: buildDeliveryNotice(channel, maskedTarget, deliveryResult),
      challengeId,
      purpose: 'register',
      channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || channel,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[PhotographerAuth] Registration OTP failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send verification OTP' });
  }
}

export async function resendPhotographerRegistrationOtp(req, res) {
  return handleResendChallenge(req, res, 'register');
}

export async function verifyPhotographerRegistrationOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const { challengeId, otp } = parsed.data;
    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'register',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    if (challenge.role !== 'photographer') {
      return res.status(400).json({ error: 'Invalid photographer registration session.' });
    }

    if (challenge.email) {
      const dupEmail = await User.findOne({ email: challenge.email }).select('_id');
      if (dupEmail) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
    }
    if (challenge.phone) {
      const dupPhone = await User.findOne({ phone: challenge.phone }).select('_id');
      if (dupPhone) {
        await OtpChallenge.deleteOne({ _id: challenge._id });
        return res.status(409).json({ error: 'An account with this mobile number already exists.' });
      }
    }

    let profilePhotoKey = '';
    let profilePhotoProvider = env.storageProvider || 'local';
    if (challenge.profilePhotoData) {
      const storage = getStorageProvider();
      const buffer = Buffer.from(challenge.profilePhotoData, 'base64');
      const key = `profiles/${generateRandomToken('avatar_', 12)}.jpg`;
      const saved = await storage.putObject(key, buffer, challenge.profilePhotoMime || 'image/jpeg');
      profilePhotoKey = saved.key;
      profilePhotoProvider = saved.provider || storage.name || 'local';
    }

    const user = await User.create({
      name: challenge.name,
      email: challenge.email || '',
      phone: challenge.phone || '',
      passwordHash: challenge.passwordHash || '',
      role: 'photographer',
      studioName: challenge.studioName || `${challenge.name} Studio`,
      location: challenge.location || '',
      experience: challenge.experience || '',
      portfolioUrl: challenge.portfolioUrl || '',
      profilePhotoKey,
      profilePhotoProvider,
      approvalStatus: 'pending',
      appliedAt: new Date(),
      emailVerified: challenge.channel === 'email',
      phoneVerified: challenge.channel === 'sms',
      verificationMethod: challenge.channel === 'email' ? 'email_otp' : 'sms_otp',
      lastLoginAt: new Date(),
    });

    await OtpChallenge.deleteOne({ _id: challenge._id });

    await logActivity({
      actor: user,
      action: 'photographer.registered',
      summary: `${user.name} (${user.studioName}) applied as Photographer (${challenge.channel.toUpperCase()} OTP verified) — awaiting admin approval`,
    });

    const token = signJwt(user);
    return res.status(201).json({
      message: 'Photographer registration verified and submitted for admin approval.',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'An account with this email or mobile number already exists.',
      });
    }
    return res.status(500).json({ error: err.message || 'Photographer verification failed' });
  }
}

export async function getAdminSetupStatus(_req, res) {
  try {
    const adminCount = await User.countDocuments({ role: 'admin' });
    if (adminCount === 0 && !isOwnerSetupConfigured()) {
      ensureRuntimeOwnerToken(false);
    }
    const statusInfo = getOtpDeliveryStatus();
    return res.json({
      hasAdmin: adminCount > 0,
      setupAvailable: adminCount === 0 && isOwnerSetupConfigured(),
      verificationRequired: 'email_otp',
      emailOtpConfigured: statusInfo.emailConfigured,
      ownerEmailRestricted: Boolean(env.adminOwnerEmail),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to check admin setup status' });
  }
}

export async function requestAdminSetupOtp(req, res) {
  try {
    const parsed = adminSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please complete all required admin setup fields',
      });
    }

    const existingAdmins = await User.countDocuments({ role: 'admin' });
    if (existingAdmins > 0) {
      return res.status(403).json({
        error:
          'Initial admin setup has already been completed. Public admin registration is permanently disabled.',
      });
    }

    const { name, email, phone, countryCode, password, setupKey } = parsed.data;
    const cleanEmail = email.toLowerCase();

    const ownerAuth = verifyOwnerSetupAuthorization({ setupKey, email: cleanEmail });
    if (!ownerAuth.ok) {
      return res.status(ownerAuth.status).json({ error: ownerAuth.error });
    }

    const normalizedPhone = normalizeMobileNumber(phone, countryCode);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Enter a valid admin mobile number with country code (e.g. +91 9876543210).',
      });
    }

    const [dupEmail, dupPhone] = await Promise.all([
      User.findOne({ email: cleanEmail }).select('_id'),
      User.findOne({ phone: normalizedPhone }).select('_id'),
    ]);
    if (dupEmail) {
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }
    if (dupPhone) {
      return res.status(409).json({ error: 'An account with this mobile number already exists.' });
    }

    const statusInfo = getOtpDeliveryStatus();
    if (!statusInfo.emailConfigured) {
      return res.status(503).json({
        error:
          'Email OTP delivery is not configured. Configure SMTP credentials or enable self-managed dev mode before completing Admin setup.',
      });
    }

    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'admin_setup',
      channel: 'email',
      target: cleanEmail,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new Email OTP.`,
        retryAfterSeconds,
      });
    }

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);
    const passwordHash = await User.hashPassword(password);

    const deliveryResult = await dispatchOtp({
      channel: 'email',
      email: cleanEmail,
      otp,
      name,
      purpose: 'admin_setup',
      expiryMinutes,
    });

    await OtpChallenge.deleteMany({ purpose: 'admin_setup', channel: 'email', target: cleanEmail });

    const challengeId = generateRandomToken('otp_', 16);
    await OtpChallenge.create({
      challengeId,
      purpose: 'admin_setup',
      channel: 'email',
      target: cleanEmail,
      name,
      email: cleanEmail,
      phone: normalizedPhone,
      passwordHash,
      role: 'admin',
      otpHash,
      otpSalt,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
    });

    const maskedTarget = maskEmail(cleanEmail);
    return res.status(201).json({
      message: buildDeliveryNotice('email', maskedTarget, deliveryResult),
      challengeId,
      purpose: 'admin_setup',
      channel: 'email',
      maskedTarget,
      deliveryMode: deliveryResult.deliveryMode,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[AdminSetup] Request Email OTP failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send Admin Email OTP' });
  }
}

export async function resendAdminSetupOtp(req, res) {
  const existingAdmins = await User.countDocuments({ role: 'admin' });
  if (existingAdmins > 0) {
    return res.status(403).json({
      error:
        'Initial admin setup has already been completed. Public admin registration is permanently disabled.',
    });
  }
  return handleResendChallenge(req, res, 'admin_setup');
}

export async function verifyAdminSetupOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit Email OTP',
      });
    }

    const existingAdmins = await User.countDocuments({ role: 'admin' });
    if (existingAdmins > 0) {
      return res.status(403).json({
        error:
          'Initial admin setup has already been completed. Sign in as an administrator to manage admin accounts.',
      });
    }

    const { challengeId, otp } = parsed.data;
    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'admin_setup',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    if ((await User.countDocuments({ role: 'admin' })) > 0) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(403).json({
        error: 'Initial admin setup has already been completed.',
      });
    }

    const [dupEmail, dupPhone] = await Promise.all([
      User.findOne({ email: challenge.email }).select('_id'),
      User.findOne({ phone: challenge.phone }).select('_id'),
    ]);
    if (dupEmail || dupPhone) {
      await OtpChallenge.deleteOne({ _id: challenge._id });
      return res.status(409).json({
        error: 'An account with this email or mobile number already exists.',
      });
    }

    const adminUser = await User.create({
      name: challenge.name,
      email: challenge.email,
      phone: challenge.phone,
      passwordHash: challenge.passwordHash,
      role: 'admin',
      studioName: 'AuraShot Administration',
      approvalStatus: 'approved',
      emailVerified: true,
      phoneVerified: false,
      verificationMethod: 'email_otp',
      lastLoginAt: new Date(),
    });

    await OtpChallenge.deleteOne({ _id: challenge._id });
    clearRuntimeOwnerToken();

    await logActivity({
      actor: adminUser,
      action: 'admin.initial_setup',
      summary: `${adminUser.name} verified Email OTP and initialized the primary Administrator account`,
    });

    const token = signJwt(adminUser);
    return res.status(201).json({
      message: 'Admin email verified! Primary administrator account created and secured.',
      token,
      user: sanitizeUser(adminUser),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'An account with this email or mobile number already exists.',
      });
    }
    return res.status(500).json({ error: err.message || 'Admin Email OTP verification failed' });
  }
}

export async function setupFirstAdmin(_req, res) {
  return res.status(400).json({
    error:
      'Admin email OTP verification is required. Start First-Time Admin Setup via Email OTP verification.',
  });
}

export async function getMe(req, res) {
  return res.json({ user: sanitizeUser(req.user) });
}

export async function updateProfile(req, res) {
  try {
    if (
      req.authScope === 'password_change_required' ||
      (req.user.role === 'photographer' && req.user.mustChangePassword)
    ) {
      return res.status(403).json({
        error: 'You must change your temporary password before updating your profile.',
        mustChangePassword: true,
      });
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      email: z.union([z.literal(''), z.string().trim().email()]).optional(),
      phone: z.string().trim().max(30).optional(),
      countryCode: z.string().trim().max(8).optional(),
      studioName: z.string().trim().max(120).optional(),
      location: z.string().trim().max(160).optional(),
      experience: z.string().trim().max(120).optional(),
      portfolioUrl: z.string().trim().max(300).optional(),
      bio: z.string().trim().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    }

    const updates = { ...parsed.data };
    delete updates.countryCode;

    if (updates.portfolioUrl !== undefined && updates.portfolioUrl !== '') {
      try {
        const u = new URL(updates.portfolioUrl);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          return res.status(400).json({ error: 'Portfolio URL must start with http:// or https://' });
        }
      } catch {
        return res.status(400).json({ error: 'Enter a valid Portfolio URL (e.g. https://...)' });
      }
    }

    if (updates.email !== undefined) {
      const cleanEmail = updates.email.toLowerCase();
      if (cleanEmail) {
        const dup = await User.findOne({ email: cleanEmail, _id: { $ne: req.user._id } }).select(
          '_id'
        );
        if (dup) {
          return res.status(409).json({ error: 'This email address is already linked to another account.' });
        }
      }
      if (cleanEmail !== req.user.email) updates.emailVerified = false;
      updates.email = cleanEmail;
    }

    if (updates.phone !== undefined) {
      if (updates.phone.trim() === '') {
        updates.phone = '';
        updates.phoneVerified = false;
      } else {
        const normalized = normalizeMobileNumber(updates.phone, parsed.data.countryCode || '+91');
        if (!normalized) {
          return res.status(400).json({
            error:
              'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671).',
          });
        }
        const dup = await User.findOne({ phone: normalized, _id: { $ne: req.user._id } }).select(
          '_id'
        );
        if (dup) {
          return res.status(409).json({
            error: 'This mobile number is already registered with another account.',
          });
        }
        if (normalized !== req.user.phone) {
          updates.phoneVerified = false;
        }
        updates.phone = normalized;
      }
    }

    const user = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { new: true });
    return res.json({ user: sanitizeUser(user) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'Email or mobile number is already in use.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to update profile' });
  }
}

export async function updateProfilePhoto(req, res) {
  try {
    if (
      req.authScope === 'password_change_required' ||
      (req.user.role === 'photographer' && req.user.mustChangePassword)
    ) {
      return res.status(403).json({
        error: 'You must change your temporary password before updating your profile photo.',
        mustChangePassword: true,
      });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a JPEG, PNG, or WEBP image.' });
    }
    let resizedAvatar;
    try {
      assertValidImageBuffers([req.file]);
      resizedAvatar = await sharp(req.file.buffer)
        .rotate()
        .resize(400, 400, { fit: 'cover' })
        .jpeg({ quality: 84 })
        .toBuffer();
    } catch (imgErr) {
      return res.status(400).json({ error: imgErr.message || 'Invalid image file' });
    }

    const storage = getStorageProvider();
    const key = `profiles/${generateRandomToken('avatar_', 12)}.jpg`;
    const saved = await storage.putObject(key, resizedAvatar, 'image/jpeg');

    const user = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          profilePhotoKey: saved.key,
          profilePhotoProvider: saved.provider || storage.name || 'local',
        },
      },
      { new: true }
    );
    return res.json({ message: 'Profile photo updated', user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to update profile photo' });
  }
}

export async function changePassword(req, res) {
  try {
    const schema = z.object({
      currentPassword: z.string().optional().default(''),
      newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
      confirmPassword: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    if (
      parsed.data.confirmPassword !== undefined &&
      parsed.data.confirmPassword !== parsed.data.newPassword
    ) {
      return res.status(400).json({ error: 'New password and confirmation do not match' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (user.passwordHash) {
      const valid = await user.comparePassword(parsed.data.currentPassword);
      if (!valid) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      if (user.mustChangePassword && (await user.comparePassword(parsed.data.newPassword))) {
        return res.status(400).json({
          error: 'New permanent password must be different from your temporary password.',
        });
      }
    }

    user.passwordHash = await User.hashPassword(parsed.data.newPassword);
    user.mustChangePassword = false;
    if (!user.tempPasswordUsedAt) {
      user.tempPasswordUsedAt = new Date();
    }
    await user.save();

    await logActivity({
      actor: user,
      action: 'user.password_changed',
      summary: `${user.name} updated their account password`,
    });

    const token = signJwt(user);
    return res.json({
      message: 'Password updated successfully',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to change password' });
  }
}

const PASSWORD_RESET_EXPIRY_MINUTES = 15;

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid or missing password reset token'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password must be 128 characters or fewer'),
  confirmPassword: z.string().optional(),
});

async function verifyResetTokenRecord(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token || token.length < 16) {
    return {
      errorStatus: 400,
      errorMessage: 'Invalid password reset link. Please request a new reset link.',
    };
  }

  const record = await PasswordResetToken.findOne({ tokenHash: sha256Hex(token) });
  if (!record) {
    return {
      errorStatus: 404,
      errorMessage: 'This password reset link is invalid or has expired. Please request a new reset link.',
    };
  }
  if (record.usedAt) {
    return {
      errorStatus: 410,
      errorMessage: 'This password reset link has already been used. Please request a new reset link.',
    };
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    await PasswordResetToken.deleteOne({ _id: record._id });
    return {
      errorStatus: 410,
      errorMessage: 'This password reset link has expired. Please request a new reset link.',
    };
  }

  const user = await User.findById(record.userId).select('+passwordHash');
  if (!user) {
    await PasswordResetToken.deleteOne({ _id: record._id });
    return {
      errorStatus: 404,
      errorMessage: 'Account no longer exists.',
    };
  }
  if (!user.isActive) {
    return {
      errorStatus: 403,
      errorMessage: 'Account has been suspended by an administrator',
    };
  }

  return { record, user };
}

export async function forgotPassword(req, res) {
  let createdTokenId = null;
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please enter a valid email address',
      });
    }

    const cleanEmail = parsed.data.email.toLowerCase();
    const statusInfo = getOtpDeliveryStatus();
    if (!statusInfo.emailConfigured) {
      return res.status(503).json({
        error:
          'Email delivery provider is not configured. Configure SMTP credentials in backend/.env or enable self-managed dev mode.',
      });
    }

    const maskedTarget = maskEmail(cleanEmail);
    const defaultMode = statusInfo.emailLiveConfigured ? 'smtp' : 'self_managed_dev';
    const user = await User.findOne({ email: cleanEmail });

    if (!user || !user.isActive) {
      return res.json({
        message:
          defaultMode === 'self_managed_dev'
            ? `Dev mode: If an account is registered with ${maskedTarget}, a password reset link has been generated (view link in backend terminal).`
            : `If an account is registered with ${maskedTarget}, a password reset link has been sent.`,
        maskedEmail: maskedTarget,
        deliveryMode: defaultMode,
        expiresInMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
      });
    }

    const rawToken = generateRandomToken('rst_', 32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000);

    const tokenDoc = await PasswordResetToken.create({
      userId: user._id,
      tokenHash,
      email: user.email,
      expiresAt,
    });
    createdTokenId = tokenDoc._id;

    const clientOrigin = resolveBrowserClientOrigin(req);
    const resetUrl = `${clientOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const deliveryResult = await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetUrl,
      expiryMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
    });

    await PasswordResetToken.deleteMany({
      userId: user._id,
      _id: { $ne: tokenDoc._id },
    });

    const isDevConsole =
      deliveryResult?.deliveryMode === 'self_managed_dev' ||
      deliveryResult?.deliveryMode === 'console';

    return res.json({
      message: isDevConsole
        ? `Dev mode: If an account is registered with ${maskedTarget}, a password reset link has been generated (view link in backend terminal).`
        : `If an account is registered with ${maskedTarget}, a password reset link has been sent.`,
      maskedEmail: maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || 'smtp',
      expiresInMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
    });
  } catch (err) {
    if (createdTokenId) {
      await PasswordResetToken.deleteOne({ _id: createdTokenId }).catch(() => {});
    }
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[PasswordReset] Request failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send password reset link' });
  }
}

const passwordResetRequestOtpSchema = z.object({
  channel: z.enum(['email', 'sms']),
  email: optionalEmailSchema,
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
});

export async function requestPasswordResetOtp(req, res) {
  try {
    const parsed = passwordResetRequestOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid password recovery details',
      });
    }

    const { channel, email, phone, countryCode } = parsed.data;
    const cleanEmail = email ? email.toLowerCase() : '';
    let normalizedPhone = '';

    if (channel === 'email') {
      if (!cleanEmail) {
        return res.status(400).json({ error: 'Please enter a valid registered email address.' });
      }
    } else {
      const normalized = normalizeMobileNumber(phone, countryCode);
      if (!normalized) {
        return res.status(400).json({
          error:
            'Enter a valid mobile number with country code (e.g. +91 9876543210, +1 4155552671, +44 7911123456).',
        });
      }
      normalizedPhone = normalized;
    }

    const statusInfo = getOtpDeliveryStatus();
    if (channel === 'email' && !statusInfo.emailConfigured) {
      return res.status(503).json({
        error:
          'Email delivery provider is not configured. Configure SMTP credentials in backend/.env or enable self-managed dev mode.',
      });
    }
    if (channel === 'sms' && !statusInfo.smsConfigured) {
      return res.status(503).json({
        error:
          'SMS delivery provider is not configured. Configure an SMS gateway in backend/.env or enable self-managed dev mode.',
      });
    }

    const target = channel === 'email' ? cleanEmail : normalizedPhone;
    const now = Date.now();
    const retryAfterSeconds = await ensureNoCooldown({
      purpose: 'password_reset',
      channel,
      target,
      now,
    });
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      });
    }

    const user =
      channel === 'email'
        ? await User.findOne({ email: cleanEmail })
        : await User.findOne({ phone: normalizedPhone });

    const expiryMinutes = env.otp.expiryMinutes;
    const cooldownSeconds = env.otp.resendCooldownSeconds;
    const maxAttempts = env.otp.maxAttempts;
    const challengeId = generateRandomToken('otp_', 16);

    const expectedMode =
      channel === 'email'
        ? statusInfo.emailLiveConfigured
          ? 'smtp'
          : 'self_managed_dev'
        : statusInfo.smsLiveConfigured
        ? statusInfo.smsProvider
        : 'self_managed_dev';

    let otpSalt;
    let otpHash;
    let deliveryResult = { deliveryMode: expectedMode };

    const canReset = Boolean(user && user.isActive);
    if (canReset) {
      const otp = generateSixDigitOtp();
      ({ otpSalt, otpHash } = hashOtp(otp));
      deliveryResult = await dispatchOtp({
        channel,
        email: cleanEmail || user.email,
        phone: normalizedPhone || user.phone,
        otp,
        name: user.name,
        purpose: 'password_reset',
        expiryMinutes,
      });
    } else {
      ({ otpSalt, otpHash } = hashOtp(generateRandomToken('dummy_', 16)));
    }

    await OtpChallenge.deleteMany({ purpose: 'password_reset', channel, target });

    await OtpChallenge.create({
      challengeId,
      purpose: 'password_reset',
      userId: canReset ? user._id : null,
      channel,
      target,
      name: user && user.isActive ? user.name : '',
      email: cleanEmail,
      phone: normalizedPhone,
      otpHash,
      otpSalt,
      attempts: 0,
      maxAttempts,
      resendCount: 0,
      resendAvailableAt: new Date(now + cooldownSeconds * 1000),
      expiresAt: new Date(now + expiryMinutes * 60 * 1000),
      locked: false,
    });

    const maskedTarget = formatMaskedTarget(channel, cleanEmail, normalizedPhone);
    const isDevConsole =
      deliveryResult?.deliveryMode === 'self_managed_dev' ||
      deliveryResult?.deliveryMode === 'console';

    return res.status(201).json({
      message: isDevConsole
        ? `Dev mode: If an account is registered with ${maskedTarget}, a 6-digit OTP has been generated (view OTP in backend terminal).`
        : `If an account is registered with ${maskedTarget}, a 6-digit verification OTP has been sent.`,
      challengeId,
      purpose: 'password_reset',
      channel,
      maskedTarget,
      deliveryMode: deliveryResult?.deliveryMode || expectedMode,
      expiresInSeconds: expiryMinutes * 60,
      resendAfterSeconds: cooldownSeconds,
      maxAttempts,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) {
      console.error(`[PasswordReset] OTP request failed: ${err.message}`);
    }
    return res.status(status).json({ error: err.message || 'Failed to send password reset OTP' });
  }
}

export async function resendPasswordResetOtp(req, res) {
  return handleResendChallenge(req, res, 'password_reset');
}

export async function verifyPasswordResetOtp(req, res) {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP',
      });
    }

    const { challengeId, otp } = parsed.data;
    const result = await validateAndConsumeChallenge({
      challengeId,
      otp,
      expectedPurpose: 'password_reset',
    });
    if (result.errorStatus) {
      return res.status(result.errorStatus).json(result.errorBody);
    }

    const { challenge } = result;
    const user = challenge.userId ? await User.findById(challenge.userId) : null;
    await OtpChallenge.deleteOne({ _id: challenge._id });

    if (!user || !user.isActive) {
      return res.status(400).json({ error: 'Unable to verify password reset session.' });
    }

    if (challenge.channel === 'email' && user.email) user.emailVerified = true;
    if (challenge.channel === 'sms' && user.phone) user.phoneVerified = true;
    await user.save();

    const rawToken = generateRandomToken('rst_', 32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000);

    await PasswordResetToken.deleteMany({ userId: user._id });
    await PasswordResetToken.create({
      userId: user._id,
      tokenHash,
      email: user.email || '',
      phone: user.phone || '',
      expiresAt,
    });

    const maskedTarget = formatMaskedTarget(challenge.channel, challenge.email, challenge.phone);
    return res.json({
      message: 'OTP verified! You can now set your new password.',
      resetToken: rawToken,
      maskedTarget,
      expiresInMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'OTP verification failed' });
  }
}

export async function validateResetToken(req, res) {
  try {
    const check = await verifyResetTokenRecord(req.query.token);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({
        valid: false,
        error: check.errorMessage,
      });
    }

    const maskedEmail = check.record.email ? maskEmail(check.record.email) : '';
    const maskedTarget =
      maskedEmail || (check.record.phone ? maskMobileNumber(check.record.phone) : '');

    return res.json({
      valid: true,
      maskedEmail,
      maskedTarget,
    });
  } catch (err) {
    return res.status(500).json({ valid: false, error: err.message || 'Failed to validate reset link' });
  }
}

export async function resetPassword(req, res) {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid password reset request',
      });
    }

    const { token, password, confirmPassword } = parsed.data;
    if (confirmPassword !== undefined && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const check = await verifyResetTokenRecord(token);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ error: check.errorMessage });
    }

    const { record, user } = check;
    user.passwordHash = await User.hashPassword(password);
    if (user.role === 'photographer' && user.mustChangePassword) {
      user.mustChangePassword = false;
      user.tempPasswordUsedAt = user.tempPasswordUsedAt || new Date();
    }
    if (record.email) user.emailVerified = true;
    if (record.phone) user.phoneVerified = true;
    await user.save();

    record.usedAt = new Date();
    await record.save();
    await PasswordResetToken.deleteMany({
      userId: user._id,
      _id: { $ne: record._id },
    });

    await logActivity({
      actor: user,
      action: 'user.password_reset',
      summary: `${user.name} reset their account password via verified recovery`,
    });

    return res.json({
      message: 'Your password has been reset successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to reset password' });
  }
}
