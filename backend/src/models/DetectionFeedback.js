const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  requestId: { type: String, required: true },
  reason: { type: String, enum: ['FALSE_ALARM', 'MISSED_DATA'], required: true },
  status: { type: String, enum: ['OPEN', 'REVIEWED'], default: 'OPEN' },
  entityTypes: [String], policyName: String,
  expiresAt: { type: Date, default: () => new Date(Date.now() + 90 * 86400000) }
}, { timestamps: true });
schema.index({ userId: 1, requestId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('DetectionFeedback', schema);
