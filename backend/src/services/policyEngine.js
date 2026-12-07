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
  applicationId = null,
  destination = 'local',
  deferIncident = false
}) {
  // Query all active policies sorted by priority (lowest number = highest priority)
  const shadowName = source === 'SUPPORT_DESK' && process.env.SUPPORT_SHADOW_POLICY;
  const statusFilter = source === 'SUPPORT_DESK'
    ? { $or: [{ isActive: true }, { isActive:false, source, applicationId, deskSimulation:true }, ...(shadowName ? [{ isActive:false, source, name:shadowName }] : [])] }
    : { isActive: true };
  const rows = await Policy.find({ ...statusFilter, targetRole: { $in: ['All', userRole] } }).sort({ priority: 1 });
  const policies = rows.filter(rule => rule.isActive !== false);
  const candidate = rows.find(rule => rule.deskSimulation && rule.applicationId === applicationId && rule.source === source && !rule.isActive) || shadowName && rows.find(rule => rule.isActive === false && rule.source === source && rule.name === shadowName);

  const decision = injectionFindings.length ? { action: 'BLOCK', policyName: 'Prompt injection protection',
    requireDlpRedaction: true, reason: 'Prompt injection signals are always blocked', policyId: null }
    : decide(policies, { applicationId, userRole, source, destination, riskScore, dlpFindings });
  const enforcedAction = decision.action, requireDlpRedaction = decision.requireDlpRedaction;
  const selectedPolicy = policies.find(p => p.name === decision.policyName);

  let simulation;
  if (candidate) {
    const draft = typeof candidate.toObject === 'function' ? candidate.toObject() : candidate;
    const predicted = injectionFindings.length ? decision : decide([...policies, { ...draft, isActive: true }],
      { applicationId, userRole, source, destination, riskScore, dlpFindings });
    const matches = dlpFindings.filter(item => draft.entityTypes?.includes(item.entity_type)).length;
    const reason = predicted.policyName === candidate.name ? 'The candidate rule matched.'
      : draft.deskSimulation && matches < 2 ? 'Fewer than two national ID occurrences.' : 'Another rule determined the decision.';
    simulation = { ruleId: candidate._id?.toString(), reason, candidate: candidate.name, predictedAction: predicted.action, changed: predicted.action !== decision.action };
  }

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
      source, applicationId,
      ...(simulation && { simulation }),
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
      source, applicationId,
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
    policyName: decision.policyName,
    riskScore,
    riskLevel,
    requireDlpRedaction,
    auditLogId: auditEntry._id,
    incidentId: incident ? incident._id : null
  };
}

module.exports = { evaluatePolicy };
