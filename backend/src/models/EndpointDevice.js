const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 80 },
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  credentialHash: { type: String, select: false },
  enrollmentHash: { type: String, select: false },
  enrollmentExpiresAt: Date,
  enrolledAt: Date,
  revokedAt: Date,
  lastSeenAt: Date,
  health: { type: String, enum: ['READY', 'GATEWAY_UNAVAILABLE', 'INSPECTION_UNAVAILABLE', 'FOLDER_UNAVAILABLE'], default: 'READY' },
  monitoredFiles: { type: Number, default: 0 },
  queuedFiles: { type: Number, default: 0 },
  scanCount: { type: Number, default: 0 },
  flaggedCount: { type: Number, default: 0 },
  failureCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});
module.exports = mongoose.model('EndpointDevice', schema);
