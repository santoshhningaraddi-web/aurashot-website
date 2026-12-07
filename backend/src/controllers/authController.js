import { z } from 'zod';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { OtpChallenge } from '../models/OtpChallenge.js';
import { generateRandomToken, signJwt } from '../utils/tokens.js';
import { logActivity } from '../utils/activity.js';
import { normalizeMobileNumber, maskEmail, maskMobileNumber } from '../utils/phone.js';
import {
  generateSixDigitOtp,
  hashOtp,
  verifyOtpHash,
  dispatchOtp,
  getOtpDeliveryStatus,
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
  role: z.enum(['guest', 'photographer']).optional().default('guest'),
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
  studioName: z.string().trim().max(120).optional().default(''),
  channel: z.enum(['email', 'sms']),
});

const loginRequestOtpSchema = z.object({
  channel: z.enum(['email', 'sms']),
  email: optionalEmailSchema,
  phone: z.string().trim().max(30).optional().default(''),
  countryCode: z.string().trim().max(8).optional().default(''),
  autoCreateGuest: z.boolean().optional().default(false),
  name: z.string().trim().max(120).optional().default(''),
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

function sanitizeUser(user) {
  return {
    id: user._id.toString(),
    _id: user._id.toString(),
    name: user.name,
    email: user.email || '',
    role: user.role,
    phone: user.phone || '',
    studioName: user.studioName,
    bio: user.bio,
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    verificationMethod: user.verificationMethod || 'legacy',
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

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
    const otp = generateSixDigitOtp();
    const { otpSalt, otpHash } = hashOtp(otp);

    const deliveryResult = await dispatchOtp({
      channel: challenge.channel,
      email: challenge.email,
      phone: challenge.phone,
      otp,
      name: challenge.name,
      purpose: challenge.purpose,
      expiryMinutes,
    });

    challenge.otpSalt = otpSalt;
    challenge.otpHash = otpHash;
    challenge.attempts = 0;
    challenge.locked = false;
    challenge.resendCount += 1;
    challenge.resendAvailableAt = new Date(now + cooldownSeconds * 1000);
    challenge.expiresAt = new Date(now + expiryMinutes * 60 * 1000);
    await challenge.save();

    const maskedTarget = formatMaskedTarget(challenge.channel, challenge.email, challenge.phone);

    return res.json({
      message:
        deliveryResult?.deliveryMode === 'self_managed_dev' ||
        deliveryResult?.deliveryMode === 'console'
          ? `Dev mode: New self-managed 6-digit OTP generated for ${maskedTarget} (view OTP in backend terminal)`
          : `A new 6-digit OTP has been sent to ${maskedTarget}`,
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

    const { name, email, password, role, phone, countryCode, studioName, channel } = parsed.data;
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
      role,
      studioName: role === 'photographer' ? studioName || `${name} Studio` : '',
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
      role: challenge.role,
      studioName: challenge.studioName,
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

    const { channel, email, phone, countryCode, autoCreateGuest, name } = parsed.data;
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

    if (user && !user.isActive) {
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }

    if (!user && !autoCreateGuest) {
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

export async function login(req, res) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: 'Valid email or mobile number and password are required' });
    }
    const rawIdentifier = parsed.data.email.trim();
    const { password } = parsed.data;

    let query = { email: rawIdentifier.toLowerCase() };
    if (!rawIdentifier.includes('@')) {
      const normalizedMobile = normalizeMobileNumber(rawIdentifier);
      if (normalizedMobile) {
        query = { phone: normalizedMobile };
      }
    }

    const user = await User.findOne(query).select('+passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'Account has been suspended by an administrator' });
    }
    if (!user.passwordHash) {
      return res.status(401).json({
        error: 'This account uses passwordless OTP sign-in. Sign in with Email OTP or Mobile SMS OTP.',
      });
    }
    const valid = await user.comparePassword(password);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signJwt(user);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Login failed' });
  }
}

export async function getMe(req, res) {
  return res.json({ user: sanitizeUser(req.user) });
}

export async function updateProfile(req, res) {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(30).optional(),
      countryCode: z.string().trim().max(8).optional(),
      studioName: z.string().trim().max(120).optional(),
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
      return res.status(409).json({ error: 'Mobile number is already in use.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to update profile' });
  }
}

export async function changePassword(req, res) {
  try {
    const schema = z.object({
      currentPassword: z.string().optional().default(''),
      newPassword: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (user.passwordHash) {
      const valid = await user.comparePassword(parsed.data.currentPassword);
      if (!valid) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
    }

    user.passwordHash = await User.hashPassword(parsed.data.newPassword);
    await user.save();

    await logActivity({
      actor: user,
      action: 'user.password_changed',
      summary: `${user.name} updated their account password`,
    });

    return res.json({ message: 'Password updated successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to change password' });
  }
}
