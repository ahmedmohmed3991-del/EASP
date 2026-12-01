const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  key: { type: String, default: 'platform', unique: true },
  criticalMinutes: { type: Number, default: 30 }, highMinutes: { type: Number, default: 240 },
  mediumMinutes: { type: Number, default: 1440 }, lowMinutes: { type: Number, default: 4320 },
  webhookEnabled: { type: Boolean, default: false }
});
module.exports = mongoose.model('IncidentOperations', schema);
