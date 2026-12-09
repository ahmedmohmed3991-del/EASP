// EASP Policy Engine Service - Phase 5 (T-P05-028 / T-P05-031)
// Evaluates fused risk scores, roles, and DLP findings against active policies
// to determine the enforced action: ALLOW, REDACT, ESCALATE, or BLOCK.
// Enforces audit logging and automatic incident generation for security escalation.

const Policy = require('../models/Policy');
const AuditLog = require('../models/AuditLog');
const Incident = require('../models/Incident');
const { decide } = require('./policyRules');

async function evaluatePolicy({
  userId = null,
  username = 'anonymous',
  userRole = 'Employee',
  ipAddress = 'unknown',
  riskScore = 0.0,
  riskLevel = 'LOW',
  dlpFindings = [],
  injectionFindings = [],
  contributingFactors = {},
  source = 'PROMPT_SCAN',
  destination = 'local',
  classification = null,
  deferIncident = false
}) {
  // Query all active policies sorted by priority (lowest number = highest priority)
  const policies = await Policy.find({
    isActive: true,
    $or: [{ targetRole: 'All' }, { targetRole: userRole }]
  }).sort({ priority: 1 });

  const decision = injectionFindings.length ? { action: 'BLOCK', policyName: 'Prompt injection protection',
    requireDlpRedaction: true, reason: 'Prompt injection signals are always blocked', policyId: null }
    : decide(policies, { userRole, source, destination, riskScore, dlpFindings });
  // The destination matrix is a floor: a matched rule may tighten it, never weaken it.
  const classificationFloor = classification?.action || null;
  const enforcedAction = require('./destinationPolicy').raise(decision.action, classificationFloor);
  const requireDlpRedaction = decision.requireDlpRedaction;
  const selectedPolicy = policies.find(p => p.name === decision.policyName);

  // 1. Immutable Audit Logging with SHA-256 hash chaining
  const auditEntry = await AuditLog.logEvent({
    eventType: 'POLICY_DECISION',
    userId,
    username,
    userRole,
    ipAddress,
    actionTaken: enforcedAction,
    riskScore,
    riskLevel,
    details: {
      source,
      destination,
      classification: classification?.label || null,
      classificationReason: classification?.reason || null,
      classificationFloor,
      policyName: decision.policyName,
      injectionFindings,
      dlpCount: dlpFindings ? dlpFindings.length : 0,
      contributingFactors
    }
  });

  // 2. Incident Generation for ESCALATE, BLOCK, or HIGH risk events
  let incident = null;
  if (!deferIncident && (enforcedAction === 'BLOCK' || enforcedAction === 'ESCALATE' || riskLevel === 'HIGH')) {
    const severity = riskScore >= 0.85 ? 'CRITICAL' : riskScore >= 0.70 ? 'HIGH' : 'MEDIUM';
    incident = await Incident.create({
      title: `Security Policy Triggered: [${enforcedAction}] on ${source}`,
      severity,
      status: 'OPEN',
      source,
      userId,
      username,
      riskScore,
      riskLevel,
      contributingFactors: {
        voiceRisk: contributingFactors.voice_deepfake || 0.0,
        socialRisk: contributingFactors.social_engineering || 0.0,
        dlpSensitivity: contributingFactors.dlp_sensitivity || 0.0
      },
      actionTaken: enforcedAction,
      auditLogId: auditEntry._id,
      notes: [{
        author: 'System (Policy Engine)',
        text: `Automated incident generated due to ${enforcedAction} policy rule '${selectedPolicy ? selectedPolicy.name : 'High Risk Rule'}'.`
      }]
    });
  }

  return {
    policyFingerprint: require('crypto').createHash('sha256').update(JSON.stringify(policies.map(p => typeof p.toObject === 'function' ? p.toObject() : p))).digest('hex'),
    policyId: decision.policyId,
    reason: decision.reason,
    action: enforcedAction,
    classification: classification?.label || null,
    destination,
    classificationFloor,
    policyName: decision.policyName,
    riskScore,
    riskLevel,
    requireDlpRedaction,
    auditLogId: auditEntry._id,
    incidentId: incident ? incident._id : null
  };
}

module.exports = { evaluatePolicy };
