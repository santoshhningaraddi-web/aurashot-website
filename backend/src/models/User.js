import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, lowercase: true, trim: true, default: '' },
    passwordHash: { type: String, select: false, default: '' },
    role: {
      type: String,
      enum: ['admin', 'photographer', 'guest'],
      default: 'guest',
      index: true,
    },
    phone: { type: String, trim: true, default: '' },
    photographerId: { type: String, trim: true, uppercase: true, default: '' },
    mustChangePassword: { type: Boolean, default: false },
    tempPasswordUsedAt: { type: Date, default: null },
    studioName: { type: String, trim: true, default: '' },
    location: { type: String, trim: true, maxlength: 160, default: '' },
    experience: { type: String, trim: true, maxlength: 120, default: '' },
    portfolioUrl: { type: String, trim: true, maxlength: 300, default: '' },
    profilePhotoKey: { type: String, trim: true, default: '' },
    profilePhotoProvider: { type: String, trim: true, default: 'local' },
    approvalStatus: {
      type: String,
      enum: ['approved', 'pending', 'rejected'],
      default: 'approved',
      index: true,
    },
    rejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    appliedAt: { type: Date, default: null },
    bio: { type: String, trim: true, maxlength: 500, default: '' },
    emailVerified: { type: Boolean, default: false },
    phoneVerified: { type: Boolean, default: false },
    verificationMethod: {
      type: String,
      enum: ['legacy', 'email_otp', 'sms_otp'],
      default: 'legacy',
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, writeConcern: { w: 1, j: true } }
);

userSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: { email: { $type: 'string', $gt: '' } },
  }
);

userSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: { phone: { $type: 'string', $gt: '' } },
  }
);

userSchema.index(
  { photographerId: 1 },
  {
    unique: true,
    partialFilterExpression: { photographerId: { $type: 'string', $gt: '' } },
  }
);

userSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  if (!this.passwordHash) return false;
  return bcrypt.compare(plainPassword, this.passwordHash);
};

userSchema.statics.hashPassword = async function hashPassword(plainPassword) {
  const salt = await bcrypt.genSalt(12);
  return bcrypt.hash(plainPassword, salt);
};

export const User = mongoose.model('User', userSchema);
