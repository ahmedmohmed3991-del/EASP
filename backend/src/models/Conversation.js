const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  sealedEntries: { type: String, required: true, select: false },
  sealedTitle: { type: String, select: false },
  retentionDays: { type: Number, default: 30, min: 1, max: 90 },
  expiresAt: { type: Date, required: true },
  lease: String,
  leaseUntil: Date,
  attempts: [{ key: String, digest: String, forwarded: { type: Boolean, default: false }, _id: false }],
  revision: { type: Number, default: 0 }
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('Conversation', schema);
