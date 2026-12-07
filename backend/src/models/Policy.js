// EASP Policy Rule Schema - Phase 5 (T-P05-028 / T-P05-031)
// Defines policy enforcement rules that translate fused risk scores and DLP categories
// into enforcement actions: ALLOW, REDACT, ESCALATE, or BLOCK.

const mongoose = require('mongoose');

const PolicySchema = new mongoose.Schema({
  revision: {type:Number, default:0},
  revisions: [{_id:false, version:Number, operation:String, actor:String, actorId:String,
    at:Date, previousActive:Boolean, active:Boolean, restoredVersion:Number}],
  deskSimulation: {type:Boolean, default:false},
  applicationId: { type: String, default: null },
  source: { type: String, enum: ['All', 'CHAT', 'SUPPORT_DESK', 'DOCUMENT', 'BROWSER_EXTENSION', 'PROMPT_SCAN', 'CALL_ANALYSIS', 'AI_GATEWAY'], default: 'All' },
  destination: { type: String, enum: ['All', 'local', 'external'], default: 'All' },
  minOccurrences: { type: Number, default: 1, min: 1, max: 10000, validate: Number.isInteger },
  entityTypes: [String],
  name: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  description: {
    type: String,
    required: true
  },
  targetRole: {
    type: String,
    enum: ['All', 'Employee', 'Analyst', 'Administrator'],
    default: 'All'
  },
  minRiskScore: {
    type: Number,
    required: true,
    min: 0.0,
    max: 1.0,
    default: 0.0
  },
  maxRiskScore: {
    type: Number,
    required: true,
    min: 0.0,
    max: 1.0,
    default: 1.0
  },
  action: {
    type: String,
    required: true,
    enum: ['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK']
  },
  requireDlpRedaction: {
    type: Boolean,
    default: true
  },
  priority: {
    type: Number,
    default: 100 // Lower number = higher evaluation priority
  },
  isActive: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Policy', PolicySchema);
