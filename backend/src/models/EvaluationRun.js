const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: mongoose.Schema.Types.ObjectId,
  status: { type: String, enum: ['RUNNING', 'COMPLETED', 'FAILED', 'INTERRUPTED'], default: 'RUNNING' },
  datasetVersion: String,
  createdAt: { type: Date, default: Date.now },
  completedAt: Date,
  leaseUntil: { type: Date, default: () => new Date(Date.now() + 120000) },
  results: mongoose.Schema.Types.Mixed,
  error: String
});
schema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: 'RUNNING' } });
module.exports = mongoose.model('EvaluationRun', schema);
