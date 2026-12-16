import { getSignedAssetUrl } from '../services/storage/index.js';

/**
 * Serializes a User mongoose document or plain object for API responses,
 * exposing safe profile fields and a signed URL for any stored profile photo.
 */
export function serializeUser(user) {
  if (!user) return null;
  const obj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  const id = (obj._id || obj.id || '').toString();
  const profilePhotoUrl = obj.profilePhotoKey
    ? getSignedAssetUrl(obj.profilePhotoKey, obj.profilePhotoProvider || 'local')
    : '';

  return {
    id,
    _id: id,
    name: obj.name,
    email: obj.email || '',
    role: obj.role,
    phone: obj.phone || '',
    photographerId: obj.photographerId || '',
    mustChangePassword: Boolean(obj.mustChangePassword),
    tempPasswordUsedAt: obj.tempPasswordUsedAt || null,
    studioName: obj.studioName || '',
    location: obj.location || '',
    experience: obj.experience || '',
    portfolioUrl: obj.portfolioUrl || '',
    profilePhotoUrl,
    approvalStatus: obj.approvalStatus || 'approved',
    rejectionReason: obj.rejectionReason || '',
    reviewedAt: obj.reviewedAt || null,
    appliedAt: obj.appliedAt || null,
    bio: obj.bio || '',
    emailVerified: Boolean(obj.emailVerified),
    phoneVerified: Boolean(obj.phoneVerified),
    verificationMethod: obj.verificationMethod || 'legacy',
    isActive: obj.isActive !== false,
    lastLoginAt: obj.lastLoginAt || null,
    createdAt: obj.createdAt || null,
  };
}
