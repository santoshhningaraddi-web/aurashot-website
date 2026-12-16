import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    category: {
      type: String,
      enum: ['wedding', 'birthday', 'reception', 'family', 'portraits', 'college', 'corporate', 'other'],
      default: 'wedding',
      index: true,
    },
    date: { type: Date, required: true },
    location: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    coverImageKey: { type: String, default: '' },
    coverImageProvider: { type: String, enum: ['local', 'cloudinary'], default: 'local' },
    status: {
      type: String,
      enum: ['draft', 'live', 'archived'],
      default: 'live',
      index: true,
    },
    accessMode: {
      type: String,
      enum: ['public_link', 'pin_protected'],
      default: 'public_link',
    },
    accessPin: { type: String, select: false, default: '' },
    galleryVisibility: {
      type: String,
      enum: ['full_gallery', 'ai_matched_only'],
      default: 'full_gallery',
    },
    allowGuestDownloads: { type: Boolean, default: true },
    allowFaceMatching: { type: Boolean, default: true },
    qrToken: { type: String, required: true, index: true },
    albums: {
      type: [String],
      default: ['Highlights', 'Ceremony', 'Reception', 'Candid'],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    photographers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    photoCount: { type: Number, default: 0 },
    totalBytes: { type: Number, default: 0 },
    guestCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Event = mongoose.model('Event', eventSchema);
