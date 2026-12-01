const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'EndpointDevice', required: true },
  scanId: { type: String, required: true },
  requestId: { type: String, default: () => require('node:crypto').randomUUID(), unique: true },
  fileRef: { type: String, required: true },
  contentFingerprint: { type: String, required: true, select: false },
  format: String,
  status: { type: String, enum: ['INSPECTING', 'COMPLETED', 'ERROR'], default: 'INSPECTING' },
  classification: { type: String, enum: ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'UNKNOWN'], default: 'UNKNOWN' },
  action: { type: String, enum: ['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK'], default: 'BLOCK' },
  reason: String,
  entityTypes: [String],
  entityCount: { type: Number, default: 0 },
  incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
  durationMs: Number,
  createdAt: { type: Date, default: Date.now },
  completedAt: Date,
  expiresAt: { type: Date, default: () => new Date(Date.now() + 90 * 86400000) }
});
schema.index({ deviceId: 1, scanId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('EndpointScan', schema);
