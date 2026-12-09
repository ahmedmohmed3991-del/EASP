// A receipt for one outbound email submitted to the local gateway.
// The message itself is not stored: only hashes, counts and the decision, so the gateway can prove
// what it decided without keeping a copy of the sender's mail.
const mongoose = require('mongoose');

const outboundSubmissionSchema = new mongoose.Schema({
  submissionId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  username: { type: String, required: true },
  mode: { type: String, default: 'LOCAL_SUBMISSION' },
  interception: { type: String, default: 'NONE' },
  decision: { type: String, enum: ['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK'], required: true },
  reasons: { type: [String], default: [] },
  recipientDomains: { type: [String], default: [] },
  recipientCount: { type: Number, default: 0 },
  entityCount: { type: Number, default: 0 },
  entityTypes: { type: [String], default: [] },
  confidentialSources: { type: [{ name: String, coverage: Number, _id: false }], default: [] },
  sensitivityScore: { type: Number, default: 0 },
  policyName: { type: String, default: null },
  subjectHash: { type: String, required: true },
  bodyHash: { type: String, required: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 180 * 24 * 3600000) }
}, { timestamps: true });

outboundSubmissionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('OutboundSubmission', outboundSubmissionSchema);
