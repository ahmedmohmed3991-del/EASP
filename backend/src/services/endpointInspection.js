const ai = require('./aiServiceClient');
const { checkedDlp } = require('./gatewayService');
const confidential = require('./confidentialDetection');
const classification = require('./documentClassification');
const Policy = require('../models/ClassificationPolicy');
const Audit = require('../models/AuditLog');
const Incident = require('../models/Incident');
const Event = require('../models/GatewayEvent');

async function inspect({ device, scan, buffer, format }) {
  const started = Date.now();
  const extracted = await ai.extractDocument(buffer, format);
  if (!extracted.success) throw Error('Inspection unavailable');
  const text = extracted.data.text;
  const dlp = checkedDlp(await ai.scanDlp(text, String(device.ownerId)), text);
  const references = await confidential.inspect(text);
  const result = classification.classify(text, dlp.entities, references);
  const policy = await Policy.findOne({ key: 'endpoint' }).lean() || classification.defaults;
  const action = classification.decide(result, dlp.entities, policy);
  const entities = [...dlp.entities, ...references];
  const entityTypes = [...new Set(entities.map(e => e.entity_type))];
  const flagged = action !== 'ALLOW';
  const metadata = { deviceId: String(device._id), requestId: scan.requestId, scanId: scan.scanId, fileRef: scan.fileRef, classification: result.label, action, reason: result.reason, entityTypes, entityCount: entities.length };
  const audit = await Audit.logEvent({ eventType: 'AI_GATEWAY', userId: device.ownerId, username: 'Endpoint agent', userRole: 'Employee', actionTaken: action, details: metadata });
  let incident = null;
  if (flagged) {
    const credential = dlp.entities.some(e => e.category === 'CREDENTIAL');
    incident = await Incident.findOneAndUpdate({ gatewayRequestId: scan.requestId }, { $setOnInsert: {
      incidentId: 'EP-' + scan.requestId, gatewayRequestId: scan.requestId, gatewayStage: 'FILE_INSPECTED', deviceId: device._id, fileRef: scan.fileRef,
      title: 'Monitored file: ' + result.reason, source: 'ENDPOINT_AGENT', category: credential ? 'CREDENTIAL_EXPOSURE' : 'DOCUMENT_CLASSIFICATION',
      severity: result.label === 'CONFIDENTIAL' ? 'CRITICAL' : 'MEDIUM', riskLevel: result.label === 'CONFIDENTIAL' ? 'CRITICAL' : 'MEDIUM', riskScore: result.label === 'CONFIDENTIAL' ? 1 : .5,
      actionTaken: action, status: 'OPEN', userId: device.ownerId, username: 'Endpoint agent', entityTypes, entityCount: entities.length, auditLogId: audit._id,
      notes: [{ author: 'System (Endpoint agent)', text: 'Automatic folder inspection. The original file remains in place. Sharing decision only; no AI delivery and no quarantine.' }]
    } }, { upsert: true, new: true, runValidators: true });
  }
  await Event.create({ requestId: scan.requestId, userId: device.ownerId, username: 'Endpoint agent', source: 'ENDPOINT_AGENT', deviceId: device._id, classification: result.label,
    stage: ['BLOCK', 'ESCALATE'].includes(action) ? 'INPUT_BLOCKED' : 'COMPLETED', action, reason: 'Monitored file inspected; no AI delivery', entityTypes, entityCount: entities.length,
    destination: 'local', model: 'Inspection only', incidentId: incident?._id || null, durationMs: Date.now() - started });
  return { classification: result.label, action, reason: result.reason, entityTypes, entityCount: entities.length, incidentId: incident?._id || null, durationMs: Date.now() - started };
}
module.exports = { inspect };
