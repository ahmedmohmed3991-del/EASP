const mongoose = require('mongoose');
module.exports = mongoose.model('SensitiveAction', new mongoose.Schema({
  requesterId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  requester: String,
  action: { type: String, required: true },
  reference: { type: String, default: '' },
  voiceVerdict: { type: String, default: 'NOT_ANALYSED' },
  voiceScore: { type: Number, default: null },
  status: { type: String, enum: ['LOCKED', 'AUTHORIZED', 'REJECTED', 'EXECUTED'], default: 'LOCKED' },
  authorizerId: mongoose.Schema.Types.ObjectId,
  authorizer: String,
  authorizedAt: Date,
  validUntil: Date,
  executedAt: Date,
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
}, { optimisticConcurrency: true }).index({ expiresAt: 1 }, { expireAfterSeconds: 0 }));
