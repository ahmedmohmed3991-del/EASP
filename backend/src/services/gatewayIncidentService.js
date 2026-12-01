const Incident = require('../models/Incident');

// A single case per request. Store detector metadata; never copy prompt/reply values.
async function open({ user, metadata, auditLogId }) {
  const credential = metadata.credentialDetected === true;
  const riskScore = metadata.riskScore || 0;
  const severity = credential ? 'CRITICAL' : riskScore >= 0.85 ? 'CRITICAL' : riskScore >= 0.70 ? 'HIGH' : 'MEDIUM';
  const riskLevel = metadata.riskLevel || (riskScore >= 0.85 ? 'CRITICAL' : riskScore >= 0.70 ? 'HIGH' : riskScore >= 0.4 ? 'MEDIUM' : 'LOW');
  return Incident.findOneAndUpdate({ gatewayRequestId: metadata.requestId }, { $setOnInsert: {
    incidentId: `GW-${metadata.requestId}`, gatewayRequestId: metadata.requestId,
    gatewayStage: metadata.stage, title: metadata.reason, source: 'AI_GATEWAY',
    category: credential ? 'CREDENTIAL_EXPOSURE' : 'POLICY_VIOLATION', severity,
    status: 'OPEN', userId: user.id, username: user.username, riskScore,
    riskLevel, actionTaken: metadata.action, auditLogId,
    entityTypes: metadata.entityTypes, entityCount: metadata.entityCount,
    contributingFactors: { dlpSensitivity: metadata.dlpSensitivity || 0 },
    notes: [{ author: 'System (AI Gateway)', text: 'Security protection stopped this request or withheld its reply. Review detector types and policy; raw content is excluded.' }]
  } }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true });
}

module.exports = { open };
