import mongoose from 'mongoose';

const matchScoreSchema = new mongoose.Schema(
  {
    photoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Photo', required: true },
    distance: { type: Number, required: true },
    similarity: { type: Number, required: true },
  },
  { _id: false }
);

const guestFaceProfileSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    consentGiven: { type: Boolean, required: true },
    consentGivenAt: { type: Date, required: true },
    consentVersion: { type: String, default: '1.0' },
    selfieKey: { type: String, default: '' },
    storageProvider: { type: String, enum: ['local', 'cloudinary'], default: 'local' },
    descriptor: { type: [Number], select: false, default: [] },
    altDescriptor: { type: [Number], select: false, default: [] },
    matchedPhotoIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Photo' }],
    matchScores: { type: [matchScoreSchema], default: [] },
    lastMatchedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

guestFaceProfileSchema.index({ eventId: 1, userId: 1 }, { unique: true });

export const GuestFaceProfile = mongoose.model('GuestFaceProfile', guestFaceProfileSchema);
