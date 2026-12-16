import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function cleanEnv(value, fallback = '') {
  const raw = value === undefined || value === null ? String(fallback) : String(value);
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: cleanEnv(process.env.NODE_ENV, 'development'),
  clientUrl: cleanEnv(process.env.CLIENT_URL, 'http://localhost:5173'),
  mongodbUri: cleanEnv(process.env.MONGODB_URI, 'mongodb://127.0.0.1:27017/aurashot'),
  mongodbDataDir: cleanEnv(process.env.MONGODB_DATA_DIR),
  useMemoryDb: process.env.USE_MEMORY_DB === 'true',
  jwtSecret: cleanEnv(process.env.JWT_SECRET, 'aurashot_dev_jwt_secret_change_in_production_2026'),
  jwtExpiresIn: cleanEnv(process.env.JWT_EXPIRES_IN, '7d'),
  adminSetupKey: cleanEnv(process.env.ADMIN_SETUP_KEY),
  adminOwnerEmail: cleanEnv(process.env.ADMIN_OWNER_EMAIL).toLowerCase(),
  mediaSigningSecret: cleanEnv(
    process.env.MEDIA_SIGNING_SECRET,
    'aurashot_dev_media_hmac_secret_change_in_production'
  ),
  storageProvider: cleanEnv(process.env.STORAGE_PROVIDER, 'local'),
  cloudinary: {
    cloudName: cleanEnv(process.env.CLOUDINARY_CLOUD_NAME),
    apiKey: cleanEnv(process.env.CLOUDINARY_API_KEY),
    apiSecret: cleanEnv(process.env.CLOUDINARY_API_SECRET),
  },
  aiServiceUrl: cleanEnv(process.env.AI_SERVICE_URL, 'http://127.0.0.1:5001'),
  aiServiceSecret: cleanEnv(process.env.AI_SERVICE_SECRET, 'aurashot_ai_internal_secret'),
  aiMatchThreshold: Number(process.env.AI_MATCH_THRESHOLD) || 0.62,
  otp: {
    mode: cleanEnv(process.env.OTP_MODE, 'self_managed'),
    hmacSecret: cleanEnv(
      process.env.OTP_HMAC_SECRET,
      'aurashot_dev_otp_hmac_secret_change_in_production_2026'
    ),
    expiryMinutes: Math.max(1, Number(process.env.OTP_EXPIRY_MINUTES) || 5),
    resendCooldownSeconds: Math.max(10, Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60),
    maxAttempts: Math.max(3, Number(process.env.OTP_MAX_ATTEMPTS) || 5),
    devConsole:
      process.env.OTP_DEV_CONSOLE !== undefined
        ? process.env.OTP_DEV_CONSOLE === 'true'
        : process.env.OTP_DEV_FALLBACK === 'true',
  },
  email: {
    provider: cleanEnv(process.env.EMAIL_PROVIDER, 'self_managed'),
    host: cleanEnv(process.env.SMTP_HOST),
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: cleanEnv(process.env.SMTP_USER),
    pass: cleanEnv(process.env.SMTP_PASS),
    from: cleanEnv(process.env.SMTP_FROM, 'AuraShot <noreply@aurashot.in>'),
  },
  sms: {
    provider: cleanEnv(process.env.SMS_PROVIDER, 'self_managed'),
    msg91AuthKey: cleanEnv(process.env.MSG91_AUTH_KEY),
    msg91TemplateId: cleanEnv(process.env.MSG91_TEMPLATE_ID),
    msg91SenderId: cleanEnv(process.env.MSG91_SENDER_ID),
    msg91ApiUrl: cleanEnv(process.env.MSG91_API_URL, 'https://control.msg91.com/api/v5/otp'),
    fast2smsApiKey: cleanEnv(process.env.FAST2SMS_API_KEY),
    fast2smsRoute: cleanEnv(process.env.FAST2SMS_ROUTE, 'otp'),
    fast2smsSenderId: cleanEnv(process.env.FAST2SMS_SENDER_ID),
    fast2smsTemplateId: cleanEnv(process.env.FAST2SMS_TEMPLATE_ID),
    fast2smsEndpoint: cleanEnv(process.env.FAST2SMS_API_URL, 'https://www.fast2sms.com/dev/bulkV2'),
    twilioAccountSid: cleanEnv(process.env.TWILIO_ACCOUNT_SID),
    twilioAuthToken: cleanEnv(process.env.TWILIO_AUTH_TOKEN),
    twilioFromNumber: cleanEnv(process.env.TWILIO_FROM_NUMBER),
    twilioMessagingServiceSid: cleanEnv(process.env.TWILIO_MESSAGING_SERVICE_SID),
    twilioApiBase: cleanEnv(process.env.TWILIO_API_BASE, 'https://api.twilio.com/2010-04-01'),
  },
};
