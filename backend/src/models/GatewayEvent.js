const mongoose = require('mongoose');

// Metadata only: prompts, replies, token mappings and provider errors never belong here.
const schema = new mongoose.Schema({
  requestId: { type: String, required: true, index: true },
  applicationId: { type: String, default: null },
  source: { type: String, enum: ['CHAT', 'SUPPORT_DESK', 'DOCUMENT', 'BROWSER_EXTENSION', 'ENDPOINT_AGENT'], default: 'CHAT' },
  deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'EndpointDevice' },
  classification: String,
  policyName: String,
  incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
  timestamp: { type: Date, default: Date.now, index: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + Math.max(1, Math.min(365, Number(process.env.GATEWAY_EVENT_RETENTION_DAYS) || 90)) * 86400000) },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User' },
  username: { type: String, required: true },
  stage: { type: String, required: true, enum: ['RECEIVED', 'INPUT_BLOCKED', 'INPUT_REDACTED', 'FORWARDED', 'COMPLETED', 'OUTPUT_REDACTED', 'OUTPUT_BLOCKED', 'ERROR'] },
  action: { type: String, enum: ['ALLOW', 'REDACT', 'BLOCK', 'ESCALATE', 'INFO'], required: true },
  reason: { type: String, required: true },
  entityTypes: [String],
  entityCount: { type: Number, default: 0 },
  durationMs: { type: Number, default: 0 },
  model: String,
  destination: { type: String, enum: ['local', 'external'], required: true }
}, { versionKey: false });
schema.index({ timestamp: -1, _id: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('GatewayEvent', schema);
