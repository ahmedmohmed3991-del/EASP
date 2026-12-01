const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  requestId: { type: String, unique: true }, userId: mongoose.Schema.Types.ObjectId,
  matches: [{ referenceId: String, score: Number }],
  status: { type: String, enum: ['OPEN', 'REVIEWED'], default: 'OPEN' },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * 86400000) }
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('SimilarityAlert', schema);
