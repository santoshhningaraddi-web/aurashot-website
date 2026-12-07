import mongoose from 'mongoose';

const agentDeviceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    photographerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, select: false },
    tokenPrefix: { type: String, required: true },
    deviceType: {
      type: String,
      enum: ['dslr', 'mobile'],
      default: 'dslr',
      index: true,
    },
    adapterType: {
      type: String,
      enum: ['tether-folder', 'digicamcontrol', 'gphoto2', 'simulator', 'mobile-web'],
      default: 'tether-folder',
    },
    cameraModel: { type: String, default: 'Not connected' },
    status: {
      type: String,
      enum: ['offline', 'connected', 'uploading', 'upload_success', 'upload_failed', 'paused', 'error'],
      default: 'offline',
    },
    lastHeartbeatAt: { type: Date, default: null },
    stats: {
      uploadedCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      bytesTransferred: { type: Number, default: 0 },
      lastFileName: { type: String, default: '' },
      lastError: { type: String, default: '' },
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const AgentDevice = mongoose.model('AgentDevice', agentDeviceSchema);
