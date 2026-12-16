import mongoose from 'mongoose';

const otpChallengeSchema = new mongoose.Schema(
  {
    challengeId: { type: String, required: true, unique: true, index: true },
    purpose: {
      type: String,
      enum: ['register', 'login', 'verify_contact', 'password_reset', 'admin_setup', 'admin_create'],
      default: 'register',
      index: true,
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    autoCreateGuest: { type: Boolean, default: false },
    channel: { type: String, enum: ['email', 'sms'], required: true },
    target: { type: String, required: true, index: true },
    name: { type: String, trim: true, maxlength: 120, default: '' },
    email: { type: String, lowercase: true, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    passwordHash: { type: String, default: '' },
    role: { type: String, enum: ['guest', 'photographer', 'admin'], default: 'guest' },
    studioName: { type: String, trim: true, default: '' },
    location: { type: String, trim: true, default: '' },
    experience: { type: String, trim: true, default: '' },
    portfolioUrl: { type: String, trim: true, default: '' },
    profilePhotoData: { type: String, default: '' },
    profilePhotoMime: { type: String, default: '' },
    otpHash: { type: String, required: true },
    otpSalt: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    resendCount: { type: Number, default: 0 },
    resendAvailableAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    locked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpChallengeSchema.index({ purpose: 1, channel: 1, target: 1 });

export const OtpChallenge = mongoose.model('OtpChallenge', otpChallengeSchema);
