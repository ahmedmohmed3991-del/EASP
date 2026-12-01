const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  username: String,
  requestId: String,
  policyName: String,
  policyFingerprint: String,
  destination: { type: String, enum: ['local', 'external'], required: true },
  model: String,
  contentDigest: String,
  protectedPreview: { type: String, select: false },
  sealedPrompt: { type: String, select: false },
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'USED'], default: 'PENDING' },
  reviewerId: mongoose.Schema.Types.ObjectId,
  reviewer: String,
  reviewedAt: Date,
  validUntil: Date,
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
}, { optimisticConcurrency: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('ApprovalRequest', schema);
