const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'platform' },
  browserEnabled: { type: Boolean, default: false },
  approvedDomains: { type: [String], default: ['chatgpt.com', 'claude.ai', 'gemini.google.com', 'copilot.microsoft.com'] },
  blockedDomains: { type: [String], default: [] },
  activityRetentionDays: { type: Number, default: 90, min: 1, max: 365 },
  tokenRetentionHours: { type: Number, default: 24, min: 1, max: 168 },
  updatedAt: { type: Date, default: Date.now }
});
module.exports = mongoose.model('Governance', schema);
