const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  incidentId: { type: mongoose.Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ['CRITICAL', 'OVERDUE'], required: true },
  status: { type: String, enum: ['PENDING', 'SENT', 'FAILED', 'CANCELLED'], default: 'PENDING' },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now }, leaseUntil: Date,
  sentAt: Date, createdAt: { type: Date, default: Date.now }
});
schema.index({ incidentId: 1, kind: 1 }, { unique: true });
module.exports = mongoose.model('IncidentNotification', schema);
