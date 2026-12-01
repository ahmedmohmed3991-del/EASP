const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  tokenHash: { type: String, unique: true, required: true, select: false },
  email: { type: String, required: true },
  role: { type: String, enum: ['Employee', 'Analyst'], required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }, expiresAt: { type: Date, required: true },
  claimedAt: Date, usedAt: Date, revokedAt: Date
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('TeamInvite', schema);
