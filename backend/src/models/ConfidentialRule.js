const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 80 },
  kind: { type: String, enum: ['PHRASE', 'DOCUMENT'], required: true },
  windowSize: { type: Number, required: true },
  hashes: { type: [String], required: true, select: false },
  fingerprintCount: { type: Number, required: true },
  sealedVectors: { type: String, select: false },
  similarityRevision: String,
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});
module.exports = mongoose.model('ConfidentialRule', schema);
