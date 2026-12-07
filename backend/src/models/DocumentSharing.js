const mongoose = require('mongoose');

const policySchema = new mongoose.Schema({
  id: { type: String, required: true },
  version: { type: Number, required: true },
  name: { type: String, required: true },
  recipient: { type: String, required: true },
  purpose: { type: String, required: true },
  fields: { type: [String], required: true },
  editedBy: { type: mongoose.Schema.Types.ObjectId, required: true }
}, { timestamps: true, id: false });
policySchema.index({ id: 1, version: -1 }, { unique: true });

const exceptionSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  requester: { type: String, required: true },
  sourceSha256: { type: String, required: true },
  exportSha256: { type: String, required: true },
  findingSha256: { type: String, required: true },
  decision: { type: mongoose.Schema.Types.Mixed, required: true },
  justification: { type: String, required: true },
  state: { type: String, enum: ['pending', 'approved', 'denied'], default: 'pending' },
  reviewer: String,
  reviewReason: String,
  reviewedAt: Date
}, { timestamps: true });
exceptionSchema.index({ owner: 1, sourceSha256: 1, exportSha256: 1, findingSha256: 1,
  'decision.policy.id': 1, 'decision.policy.version': 1 }, { unique: true, partialFilterExpression: { state: 'pending' } });

module.exports = {
  SharingPolicy: mongoose.model('DocumentSharingPolicy', policySchema),
  SharingException: mongoose.model('DocumentSharingException', exceptionSchema)
};

