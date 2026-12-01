const mongoose = require('mongoose');
module.exports = mongoose.model('ClassificationPolicy', new mongoose.Schema({
  key: { type: String, unique: true, default: 'endpoint' },
  PUBLIC: { type: String, enum: ['ALLOW', 'BLOCK', 'ESCALATE'], default: 'ALLOW' },
  INTERNAL: { type: String, enum: ['REDACT', 'BLOCK', 'ESCALATE'], default: 'REDACT' },
  CONFIDENTIAL: { type: String, enum: ['BLOCK', 'ESCALATE'], default: 'BLOCK' }
}));
