import { env } from '../config/env.js';
import { OtpChallenge } from '../models/OtpChallenge.js';
import { maskEmail, maskMobileNumber } from '../utils/phone.js';
import { generateRandomToken } from '../utils/tokens.js';
import {
  generateSixDigitOtp,
  hashOtp,
  verifyOtpHash,
  dispatchOtp,
  getOtpDeliveryStatus,
} from './otpService.js';

export function formatMaskedTarget(channel, email, phone) {
  return channel === 'email' ? maskEmail(email) : maskMobileNumber(phone);
}

export async function ensureNoChallengeCooldown({ purpose, channel, target, now = Date.now() }) {
  const existingChallenge = await OtpChallenge.findOne({
    purpose,
    channel,
    target,
    locked: false,
    expiresAt: { $gt: new Date(now) },
  }).sort({ createdAt: -1 });

  if (existingChallenge && existingChallenge.resendAvailableAt.getTime() > now) {
    return Math.max(1, Math.ceil((existingChallenge.resendAvailableAt.getTime() - now) / 1000));
  }
  return 0;
}

export async function validateChallengeOtp({ challengeId, otp, expectedPurpose }) {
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

export async function resendStoredChallenge({ challengeId, expectedPurpose, actorUserId }) {
  const challenge = await OtpChallenge.findOne({ challengeId });
  if (!challenge || (expectedPurpose && challenge.purpose !== expectedPurpose)) {
    return {
      errorStatus: 404,
      errorBody: { error: 'Verification session not found or expired. Please request a new OTP.' },
    };
  }

  if (actorUserId && (!challenge.userId || challenge.userId.toString() !== actorUserId.toString())) {
    return {
      errorStatus: 403,
      errorBody: { error: 'Unauthorized verification session' },
    };
  }

  const now = Date.now();
  if (challenge.expiresAt.getTime() <= now) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    return {
      errorStatus: 410,
      errorBody: { error: `OTP session expired (${env.otp.expiryMinutes}-minute limit). Please request a new OTP.` },
    };
  }

  if (challenge.resendAvailableAt.getTime() > now) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((challenge.resendAvailableAt.getTime() - now) / 1000)
    );
    return {
      errorStatus: 429,
      errorBody: { error: `Please wait ${retryAfterSeconds}s before resending OTP.`, retryAfterSeconds },
    };
  }

  if (challenge.resendCount >= 5) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    return {
      errorStatus: 429,
      errorBody: { error: 'Maximum resend attempts reached. Please start a new OTP request.' },
    };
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
    deliveryResult = {
      deliveryMode:
        challenge.channel === 'email'
          ? statusInfo.emailLiveConfigured
            ? 'smtp'
            : 'self_managed_dev'
          : statusInfo.smsLiveConfigured
          ? statusInfo.smsProvider
          : 'self_managed_dev',
    };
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

  return {
    payload: {
      message: isSelfManagedDev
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
    },
  };
}
