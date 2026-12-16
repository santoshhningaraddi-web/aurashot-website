import crypto from 'crypto';
import axios from 'axios';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { isIndianMobile } from '../utils/phone.js';

function createServiceError(message, status = 503) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function cleanEnvValue(value) {
  const trimmed = String(value ?? '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isPlaceholderCredential(value) {
  const clean = cleanEnvValue(value);
  if (!clean) return true;
  return (
    /^(your_|replace_|change_me|changeme|placeholder|example|<[^>]+>)/i.test(clean) ||
    /your_(brevo|smtp|gmail|sendgrid|twilio|fast2sms|api)_/i.test(clean)
  );
}

function getRuntimeOtpPolicy() {
  const nodeEnv = cleanEnvValue(process.env.NODE_ENV ?? env.nodeEnv).toLowerCase() || 'development';
  const mode = cleanEnvValue(process.env.OTP_MODE ?? env.otp.mode).toLowerCase() || 'self_managed';
  const rawDevConsole =
    process.env.OTP_DEV_CONSOLE !== undefined
      ? process.env.OTP_DEV_CONSOLE === 'true'
      : process.env.OTP_DEV_FALLBACK !== undefined
      ? process.env.OTP_DEV_FALLBACK === 'true'
      : env.otp.devConsole;

  // Never allow OTP logging or dev fallback in production
  const isProduction = nodeEnv === 'production';
  const devConsoleAllowed = !isProduction && rawDevConsole;

  return { nodeEnv, isProduction, mode, devConsoleAllowed };
}

function logSelfManagedDevOtp({ purpose = 'auth', channel, target, otp, expiryMinutes }) {
  const policy = getRuntimeOtpPolicy();
  if (policy.isProduction || !policy.devConsoleAllowed) {
    throw createServiceError(
      `No live ${channel === 'email' ? 'email' : 'SMS'} delivery provider is configured. Set up a delivery provider before enabling OTPs in production.`,
      503
    );
  }

  console.log('');
  console.log('============================================================');
  console.log(`[DEV ONLY][SELF-MANAGED OTP]`);
  console.log(`  Purpose : ${purpose}`);
  console.log(`  Channel : ${channel.toUpperCase()}`);
  console.log(`  Target  : ${target}`);
  console.log(`  OTP     : ${otp}`);
  console.log(`  Expires : ${expiryMinutes} minutes`);
  console.log('============================================================');
  console.log('');

  return { deliveryMode: 'self_managed_dev' };
}

function getEmailSettings() {
  const provider =
    cleanEnvValue(process.env.EMAIL_PROVIDER ?? env.email.provider).toLowerCase() || 'self_managed';
  const host = cleanEnvValue(process.env.SMTP_HOST ?? env.email.host);
  const port = Number(process.env.SMTP_PORT || env.email.port) || 587;
  const rawSecure =
    process.env.SMTP_SECURE !== undefined
      ? cleanEnvValue(process.env.SMTP_SECURE) === 'true'
      : env.email.secure;
  const secure = port === 465 ? true : port === 587 ? false : rawSecure;
  const user = cleanEnvValue(process.env.SMTP_USER ?? env.email.user);
  const rawPass = cleanEnvValue(process.env.SMTP_PASS ?? env.email.pass);
  const isGmail = /gmail\.com$/i.test(host);
  const pass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass;
  const rawFrom = cleanEnvValue(process.env.SMTP_FROM ?? env.email.from);
  const isLoopback = ['127.0.0.1', 'localhost'].includes(host);

  const hasRealAuth = !isPlaceholderCredential(user) && !isPlaceholderCredential(pass);
  const smtpConfigured = Boolean(host && (isLoopback || hasRealAuth));

  const isStrictSenderProvider = /(gmail\.com|outlook\.|office365\.|yahoo\.|zoho\.)/i.test(host);
  const isDefaultFrom = !rawFrom || /noreply@aurashot\.in/i.test(rawFrom);
  const from =
    isStrictSenderProvider && isDefaultFrom && user.includes('@')
      ? `AuraShot <${user}>`
      : rawFrom || (user.includes('@') ? `AuraShot <${user}>` : 'AuraShot <noreply@aurashot.in>');

  return {
    provider,
    host,
    port,
    secure,
    user: isPlaceholderCredential(user) ? '' : user,
    pass: isPlaceholderCredential(rawPass) ? '' : pass,
    from,
    isLoopback,
    isGmail,
    smtpConfigured,
  };
}

function getSmsSettings() {
  const provider =
    cleanEnvValue(process.env.SMS_PROVIDER ?? env.sms.provider).toLowerCase() || 'self_managed';

  const rawMsg91AuthKey = cleanEnvValue(process.env.MSG91_AUTH_KEY ?? env.sms.msg91AuthKey);
  const rawMsg91TemplateId = cleanEnvValue(process.env.MSG91_TEMPLATE_ID ?? env.sms.msg91TemplateId);
  const rawMsg91SenderId = cleanEnvValue(process.env.MSG91_SENDER_ID ?? env.sms.msg91SenderId);
  const msg91AuthKey = isPlaceholderCredential(rawMsg91AuthKey) ? '' : rawMsg91AuthKey;
  const msg91TemplateId = isPlaceholderCredential(rawMsg91TemplateId) ? '' : rawMsg91TemplateId;
  const msg91SenderId = isPlaceholderCredential(rawMsg91SenderId) ? '' : rawMsg91SenderId;
  const msg91ApiUrl =
    cleanEnvValue(process.env.MSG91_API_URL ?? env.sms.msg91ApiUrl) ||
    'https://control.msg91.com/api/v5/otp';
  const msg91Configured = Boolean(msg91AuthKey && msg91TemplateId);

  const rawFast2SmsKey = cleanEnvValue(process.env.FAST2SMS_API_KEY ?? env.sms.fast2smsApiKey);
  const fast2smsApiKey = isPlaceholderCredential(rawFast2SmsKey) ? '' : rawFast2SmsKey;
  const fast2smsRoute = cleanEnvValue(process.env.FAST2SMS_ROUTE ?? env.sms.fast2smsRoute) || 'otp';
  const fast2smsSenderId = cleanEnvValue(process.env.FAST2SMS_SENDER_ID ?? env.sms.fast2smsSenderId);
  const fast2smsTemplateId = cleanEnvValue(
    process.env.FAST2SMS_TEMPLATE_ID ?? env.sms.fast2smsTemplateId
  );
  const fast2smsEndpoint =
    cleanEnvValue(process.env.FAST2SMS_API_URL ?? env.sms.fast2smsEndpoint) ||
    'https://www.fast2sms.com/dev/bulkV2';

  const rawTwilioSid = cleanEnvValue(process.env.TWILIO_ACCOUNT_SID ?? env.sms.twilioAccountSid);
  const rawTwilioToken = cleanEnvValue(process.env.TWILIO_AUTH_TOKEN ?? env.sms.twilioAuthToken);
  const rawTwilioFrom = cleanEnvValue(process.env.TWILIO_FROM_NUMBER ?? env.sms.twilioFromNumber);
  const rawTwilioMsgSid = cleanEnvValue(
    process.env.TWILIO_MESSAGING_SERVICE_SID ?? env.sms.twilioMessagingServiceSid
  );
  const twilioAccountSid = isPlaceholderCredential(rawTwilioSid) ? '' : rawTwilioSid;
  const twilioAuthToken = isPlaceholderCredential(rawTwilioToken) ? '' : rawTwilioToken;
  const twilioFromNumber = isPlaceholderCredential(rawTwilioFrom) ? '' : rawTwilioFrom;
  const twilioMessagingServiceSid = isPlaceholderCredential(rawTwilioMsgSid) ? '' : rawTwilioMsgSid;
  const twilioApiBase = (
    cleanEnvValue(process.env.TWILIO_API_BASE ?? env.sms.twilioApiBase) ||
    'https://api.twilio.com/2010-04-01'
  ).replace(/\/+$/, '');

  const twilioConfigured = Boolean(
    twilioAccountSid && twilioAuthToken && (twilioFromNumber || twilioMessagingServiceSid)
  );
  const fast2smsConfigured = Boolean(fast2smsApiKey);

  return {
    provider,
    msg91AuthKey,
    msg91TemplateId,
    msg91SenderId,
    msg91ApiUrl,
    msg91Configured,
    fast2smsApiKey,
    fast2smsRoute,
    fast2smsSenderId,
    fast2smsTemplateId,
    fast2smsEndpoint,
    fast2smsConfigured,
    twilioAccountSid,
    twilioAuthToken,
    twilioFromNumber,
    twilioMessagingServiceSid,
    twilioApiBase,
    twilioConfigured,
  };
}

function mapSmtpError(err, settings) {
  const message = String(err?.message || '');
  const isAuthFailure =
    err?.responseCode === 535 ||
    err?.code === 'EAUTH' ||
    /535[\s-]*5\.7\.8|authentication failed|username and password not accepted|invalid login/i.test(
      message
    );

  if (isAuthFailure) {
    return createServiceError(
      'SMTP authentication failed (535 5.7.8). Verify SMTP_USER, SMTP_PASS, SMTP_PORT, and SMTP_FROM in backend/.env.',
      502
    );
  }

  return createServiceError(
    err?.message ? `Email delivery failed: ${err.message}` : 'Email delivery failed',
    502
  );
}

/**
 * Generates a cryptographically secure 6-digit OTP code.
 */
export function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Hashes an OTP with a per-challenge salt using HMAC-SHA256.
 * Plain OTPs are never stored in MongoDB.
 */
export function hashOtp(otp, otpSalt = crypto.randomBytes(16).toString('hex')) {
  const secret = process.env.OTP_HMAC_SECRET || env.otp.hmacSecret;
  const otpHash = crypto
    .createHmac('sha256', secret)
    .update(`${otpSalt}:${String(otp).trim()}`)
    .digest('hex');
  return { otpSalt, otpHash };
}

/**
 * Constant-time verification of a submitted OTP against its stored salted HMAC hash.
 */
export function verifyOtpHash(candidateOtp, otpSalt, storedOtpHash) {
  if (!candidateOtp || !otpSalt || !storedOtpHash) return false;
  const { otpHash } = hashOtp(candidateOtp, otpSalt);
  const a = Buffer.from(otpHash, 'utf8');
  const b = Buffer.from(String(storedOtpHash), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getOtpDeliveryStatus() {
  const policy = getRuntimeOtpPolicy();
  const email = getEmailSettings();
  const sms = getSmsSettings();

  const selfManagedDev =
    !policy.isProduction && policy.devConsoleAllowed && policy.mode === 'self_managed';

  const emailLiveConfigured =
    email.provider === 'smtp' ? email.smtpConfigured : email.isLoopback && email.smtpConfigured;
  const smsLiveConfigured =
    sms.provider === 'msg91'
      ? sms.msg91Configured
      : sms.provider === 'twilio'
      ? sms.twilioConfigured
      : sms.provider === 'fast2sms'
      ? sms.fast2smsConfigured || sms.twilioConfigured
      : false;

  const smsUsesSelfManaged = sms.provider === 'self_managed' && selfManagedDev;

  return {
    otpMode: policy.mode,
    emailConfigured: emailLiveConfigured || selfManagedDev,
    emailLiveConfigured,
    emailSelfManagedActive: selfManagedDev && !emailLiveConfigured,
    smsConfigured: smsLiveConfigured || smsUsesSelfManaged,
    smsLiveConfigured,
    smsSelfManagedActive: smsUsesSelfManaged,
    smsProvider: sms.provider,
    msg91Configured: sms.msg91Configured,
    twilioConfigured: sms.twilioConfigured,
    fast2smsConfigured: sms.fast2smsConfigured,
    supportsInternationalSms: sms.msg91Configured || sms.twilioConfigured || smsUsesSelfManaged,
    selfManagedDevActive:
      selfManagedDev && (!emailLiveConfigured || smsUsesSelfManaged),
  };
}

function createSmtpTransporter(settings) {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    ...(settings.user && settings.pass
      ? {
          auth: {
            user: settings.user,
            pass: settings.pass,
          },
        }
      : {}),
    ...(!settings.secure && !settings.isLoopback ? { requireTLS: true } : {}),
    ...(settings.isLoopback ? { tls: { rejectUnauthorized: false } } : {}),
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
}

export async function sendEmailOtp({
  to,
  otp,
  name,
  purpose = 'auth',
  expiryMinutes = env.otp.expiryMinutes,
}) {
  const policy = getRuntimeOtpPolicy();
  const settings = getEmailSettings();

  // Always allow explicit SMTP (or loopback test SMTP) when configured
  const shouldUseSmtp =
    settings.smtpConfigured && (settings.provider === 'smtp' || settings.isLoopback);

  if (!shouldUseSmtp) {
    if (policy.mode === 'self_managed' || settings.provider === 'self_managed') {
      return logSelfManagedDevOtp({
        purpose,
        channel: 'email',
        target: to,
        otp,
        expiryMinutes,
      });
    }
    throw createServiceError(
      'Email delivery provider is not configured. Enable self-managed dev mode in development or configure SMTP credentials.',
      503
    );
  }

  const transporter = createSmtpTransporter(settings);

  const safeName = String(name || 'Guest').trim();
  const textBody = [
    `Hello ${safeName},`,
    '',
    `Your AuraShot verification code is: ${otp}`,
    `This OTP is valid for ${expiryMinutes} minutes. Never share it with anyone.`,
    '',
    '— AuraShot Smart Event Photo Delivery',
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;background:#FAF8F5;border:1px solid #E5DFD3;border-radius:16px;color:#141413;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#A37F33;">AuraShot Verification</p>
      <h2 style="margin:0 0 14px;font-size:22px;">Verify your AuraShot account</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;">Hello ${safeName}, use the 6-digit code below to continue:</p>
      <div style="margin:18px 0;padding:16px;text-align:center;background:#141413;color:#E6CC8F;border-radius:12px;font-size:30px;font-weight:700;letter-spacing:8px;">
        ${otp}
      </div>
      <p style="margin:0;font-size:12px;color:#6D6A64;">This OTP expires in <strong>${expiryMinutes} minutes</strong>. If you did not request this code, please ignore this email.</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: settings.from,
      to,
      subject: `${otp} is your AuraShot verification code`,
      text: textBody,
      html: htmlBody,
    });
    return { deliveryMode: 'smtp' };
  } catch (err) {
    throw mapSmtpError(err, settings);
  }
}

async function sendViaTwilio(sms, toMobile, otp, expiryMinutes) {
  const params = {
    To: toMobile,
    Body: `Your AuraShot verification OTP is ${otp}. Valid for ${expiryMinutes} minutes.`,
  };
  if (sms.twilioMessagingServiceSid) {
    params.MessagingServiceSid = sms.twilioMessagingServiceSid;
  } else {
    params.From = sms.twilioFromNumber;
  }
  const body = new URLSearchParams(params);

  const auth = Buffer.from(`${sms.twilioAccountSid}:${sms.twilioAuthToken}`).toString('base64');
  try {
    await axios.post(
      `${sms.twilioApiBase}/Accounts/${encodeURIComponent(sms.twilioAccountSid)}/Messages.json`,
      body.toString(),
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 15000,
      }
    );
  } catch (err) {
    const providerMsg = err?.response?.data?.message;
    const netReason = !err?.response ? (err?.code || err?.message || '') : '';
    throw createServiceError(
      providerMsg
        ? `SMS delivery failed (Twilio): ${providerMsg}`
        : netReason
        ? `SMS delivery failed via Twilio (${netReason}). Verify network connectivity and Twilio configuration.`
        : 'SMS delivery failed via Twilio. Verify Twilio credentials and destination number.',
      502
    );
  }
}

function formatProviderMessage(msg, fallback) {
  if (!msg) return fallback;
  return Array.isArray(msg) ? msg.join(', ') : String(msg);
}

async function sendViaMsg91(sms, toMobile, otp, expiryMinutes) {
  // MSG91 OTP v5 API expects E.164 digits without the leading "+" (e.g. "919876543210")
  const mobileDigits = String(toMobile).replace(/^\+/, '').replace(/\D/g, '');
  const payload = {
    template_id: sms.msg91TemplateId,
    mobile: mobileDigits,
    otp: String(otp),
    otp_expiry: Number(expiryMinutes),
    realTimeResponse: 1,
    ...(sms.msg91SenderId ? { sender: sms.msg91SenderId } : {}),
  };

  try {
    const response = await axios.post(sms.msg91ApiUrl, payload, {
      headers: {
        authkey: sms.msg91AuthKey,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    });

    if (response.data && (response.data.type === 'error' || (response.data.type && response.data.type !== 'success'))) {
      throw createServiceError(
        `SMS delivery failed (MSG91): ${formatProviderMessage(response.data.message, 'Provider rejected request')}`,
        502
      );
    }
  } catch (err) {
    if (!err.isAxiosError && err.status) throw err;
    const providerMsg = err?.response?.data?.message || err?.response?.data?.error;
    const netReason = !err?.response ? (err?.code || err?.message || '') : '';
    throw createServiceError(
      providerMsg
        ? `SMS delivery failed (MSG91): ${formatProviderMessage(providerMsg, 'Request failed')}`
        : netReason
        ? `SMS delivery failed via MSG91 (${netReason}). Verify network connectivity and MSG91 configuration.`
        : 'SMS delivery failed via MSG91. Verify MSG91_AUTH_KEY, MSG91_TEMPLATE_ID, and destination number.',
      502
    );
  }
}

async function sendViaFast2Sms(sms, toIndianMobile, otp, expiryMinutes) {
  const subscriberDigits = String(toIndianMobile).replace(/^\+91/, '');
  let payload;
  if (sms.fast2smsRoute === 'dlt') {
    if (!sms.fast2smsSenderId || !sms.fast2smsTemplateId) {
      throw createServiceError(
        'Fast2SMS DLT route requires FAST2SMS_SENDER_ID and FAST2SMS_TEMPLATE_ID in backend/.env.',
        503
      );
    }
    payload = {
      route: 'dlt',
      sender_id: sms.fast2smsSenderId,
      message: sms.fast2smsTemplateId,
      variables_values: otp,
      numbers: subscriberDigits,
    };
  } else if (sms.fast2smsRoute === 'otp') {
    payload = {
      route: 'otp',
      variables_values: otp,
      numbers: subscriberDigits,
    };
  } else {
    payload = {
      route: sms.fast2smsRoute,
      message: `Your AuraShot verification OTP is ${otp}. Valid for ${expiryMinutes} minutes.`,
      language: 'english',
      numbers: subscriberDigits,
    };
  }

  try {
    const response = await axios.post(sms.fast2smsEndpoint, payload, {
      headers: {
        authorization: sms.fast2smsApiKey,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    });

    if (response.data && response.data.return === false) {
      throw createServiceError(
        formatProviderMessage(response.data.message, 'SMS provider rejected the OTP request'),
        502
      );
    }
  } catch (err) {
    if (!err.isAxiosError && err.status) throw err;
    const providerMsg = err?.response?.data?.message;
    const netReason = !err?.response ? (err?.code || err?.message || '') : '';
    throw createServiceError(
      providerMsg
        ? `SMS delivery failed (Fast2SMS): ${formatProviderMessage(providerMsg, 'Request failed')}`
        : netReason
        ? `SMS delivery failed via Fast2SMS (${netReason}). Verify network connectivity and Fast2SMS configuration.`
        : 'SMS delivery failed via Fast2SMS',
      502
    );
  }
}

export async function sendSmsOtp({
  toMobile,
  toIndianMobile,
  otp,
  purpose = 'auth',
  expiryMinutes = env.otp.expiryMinutes,
}) {
  const destination = toMobile || toIndianMobile;
  const policy = getRuntimeOtpPolicy();
  const sms = getSmsSettings();
  const indian = isIndianMobile(destination);

  // Development-only self-managed terminal OTP mode (never permitted in production)
  if (sms.provider === 'self_managed') {
    if (policy.mode !== 'self_managed' || policy.isProduction) {
      throw createServiceError(
        policy.isProduction
          ? 'Production SMS delivery requires a live SMS gateway (MSG91, Twilio, or Fast2SMS).'
          : 'SMS delivery provider is not configured. Set SMS_PROVIDER=msg91 (or twilio / fast2sms) with valid credentials in backend/.env, or set OTP_MODE=self_managed in development.',
        503
      );
    }
    return logSelfManagedDevOtp({
      purpose,
      channel: 'sms',
      target: destination,
      otp,
      expiryMinutes,
    });
  }

  // Explicit MSG91 gateway
  if (sms.provider === 'msg91') {
    if (!sms.msg91Configured) {
      throw createServiceError(
        'MSG91 SMS gateway is not configured. Set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID in backend/.env.',
        503
      );
    }
    await sendViaMsg91(sms, destination, otp, expiryMinutes);
    return { deliveryMode: 'msg91' };
  }

  // Explicit Twilio gateway
  if (sms.provider === 'twilio') {
    if (!sms.twilioConfigured) {
      throw createServiceError(
        'Twilio SMS gateway is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER (or TWILIO_MESSAGING_SERVICE_SID) in backend/.env.',
        503
      );
    }
    await sendViaTwilio(sms, destination, otp, expiryMinutes);
    return { deliveryMode: 'twilio' };
  }

  // Explicit Fast2SMS gateway (+91 India, with optional Twilio fallback for international numbers)
  if (sms.provider === 'fast2sms') {
    if (!indian) {
      if (sms.twilioConfigured) {
        await sendViaTwilio(sms, destination, otp, expiryMinutes);
        return { deliveryMode: 'twilio' };
      }
      if (sms.msg91Configured) {
        await sendViaMsg91(sms, destination, otp, expiryMinutes);
        return { deliveryMode: 'msg91' };
      }
      throw createServiceError(
        'International SMS delivery requires MSG91 or Twilio credentials in backend/.env.',
        503
      );
    }
    if (!sms.fast2smsConfigured) {
      throw createServiceError(
        'Fast2SMS gateway is not configured. Set FAST2SMS_API_KEY in backend/.env.',
        503
      );
    }
    await sendViaFast2Sms(sms, destination, otp, expiryMinutes);
    return { deliveryMode: 'fast2sms' };
  }

  throw createServiceError(
    `Unsupported SMS_PROVIDER "${sms.provider}". Use msg91, twilio, fast2sms, or self_managed (development only).`,
    503
  );
}

export async function dispatchOtp({
  channel,
  email,
  phone,
  otp,
  name,
  purpose = 'auth',
  expiryMinutes,
}) {
  if (channel === 'email') {
    return sendEmailOtp({ to: email, otp, name, purpose, expiryMinutes });
  }
  if (channel === 'sms') {
    return sendSmsOtp({ toMobile: phone, otp, purpose, expiryMinutes });
  }
  throw new Error('Unsupported OTP channel');
}

export async function sendPasswordResetEmail({
  to,
  name,
  resetUrl,
  expiryMinutes = 15,
}) {
  const policy = getRuntimeOtpPolicy();
  const settings = getEmailSettings();
  const shouldUseSmtp =
    settings.smtpConfigured && (settings.provider === 'smtp' || settings.isLoopback);

  if (!shouldUseSmtp) {
    if (policy.mode === 'self_managed' || settings.provider === 'self_managed') {
      if (policy.isProduction || !policy.devConsoleAllowed) {
        throw createServiceError(
          'No live email delivery provider is configured. Configure SMTP credentials before sending password reset emails in production.',
          503
        );
      }

      console.log('');
      console.log('============================================================');
      console.log('[DEV ONLY][SELF-MANAGED PASSWORD RESET]');
      console.log(`  Email   : ${to}`);
      console.log(`  Link    : ${resetUrl}`);
      console.log(`  Expires : ${expiryMinutes} minutes`);
      console.log('============================================================');
      console.log('');

      return { deliveryMode: 'self_managed_dev' };
    }
    throw createServiceError(
      'Email delivery provider is not configured. Enable self-managed dev mode in development or configure SMTP credentials.',
      503
    );
  }

  const transporter = createSmtpTransporter(settings);
  const safeName = String(name || 'Guest').trim();
  const textBody = [
    `Hello ${safeName},`,
    '',
    'We received a request to reset your AuraShot account password.',
    `Open the secure link below within ${expiryMinutes} minutes to set a new password:`,
    resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
    '',
    '— AuraShot Smart Event Photo Delivery',
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;background:#FAF8F5;border:1px solid #E5DFD3;border-radius:16px;color:#141413;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#A37F33;">AuraShot Account Security</p>
      <h2 style="margin:0 0 14px;font-size:22px;">Reset Your Password</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;">Hello ${safeName}, click the button below to choose a new password for your AuraShot account:</p>
      <div style="margin:22px 0;text-align:center;">
        <a href="${resetUrl}" style="display:inline-block;padding:13px 26px;background:#141413;color:#E6CC8F;text-decoration:none;border-radius:12px;font-size:14px;font-weight:700;">Reset Password</a>
      </div>
      <p style="margin:0 0 10px;font-size:12px;color:#6D6A64;word-break:break-all;">Or copy and paste this link: <a href="${resetUrl}" style="color:#A37F33;">${resetUrl}</a></p>
      <p style="margin:0;font-size:12px;color:#6D6A64;">This link expires in <strong>${expiryMinutes} minutes</strong> and can only be used once. If you did not request this, please ignore this email.</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: settings.from,
      to,
      subject: 'Reset your AuraShot password',
      text: textBody,
      html: htmlBody,
    });
    return { deliveryMode: 'smtp' };
  } catch (err) {
    throw mapSmtpError(err, settings);
  }
}
