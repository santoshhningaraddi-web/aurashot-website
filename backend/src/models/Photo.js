import mongoose from 'mongoose';

const faceEmbeddingSchema = new mongoose.Schema(
  {
    box: {
      x: Number,
      y: Number,
      width: Number,
      height: Number,
    },
    confidence: { type: Number, default: 0 },
    descriptor: { type: [Number], required: true },
  },
  { _id: false }
);

const photoSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    source: { type: String, enum: ['web', 'dslr_agent', 'mobile_camera'], default: 'web', index: true },
    agentDeviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'AgentDevice', default: null },
    originalName: { type: String, required: true },
    storageProvider: { type: String, enum: ['local', 'cloudinary'], default: 'local' },
    originalKey: { type: String, required: true },
    previewKey: { type: String, required: true },
    thumbKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    width: { type: Number, default: 0 },
    height: { type: Number, default: 0 },
    sha256: { type: String, index: true },
    album: { type: String, default: 'Highlights', index: true },
    tags: { type: [String], default: [] },
    exif: {
      cameraMake: { type: String, default: '' },
      cameraModel: { type: String, default: '' },
      lens: { type: String, default: '' },
      iso: { type: Number, default: null },
      aperture: { type: String, default: '' },
      shutterSpeed: { type: String, default: '' },
      focalLength: { type: String, default: '' },
      capturedAt: { type: Date, default: null },
    },
    faceCount: { type: Number, default: 0 },
    faceEmbeddings: { type: [faceEmbeddingSchema], select: false, default: [] },
    aiProcessed: { type: Boolean, default: false, index: true },
    aiError: { type: String, default: '' },
    isFeatured: { type: Boolean, default: false },
    downloadCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

photoSchema.index({ eventId: 1, sha256: 1 });
photoSchema.index({ eventId: 1, createdAt: -1 });

export const Photo = mongoose.model('Photo', photoSchema);
