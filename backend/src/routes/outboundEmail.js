// Outbound email DLP through a controlled local submission gateway.
//
// The platform does not connect to Outlook, Gmail or any other mailbox and does not intercept mail.
// A sender submits a message they are about to send; this gateway inspects it, answers with a decision
// and stores a receipt. The message body is not kept, only its hash and the counts behind the decision.
const express = require('express');
const { createHash, randomUUID } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const ai = require('../services/aiServiceClient');
const confidential = require('../services/confidentialDetection');
const documentClassification = require('../services/documentClassification');
const destinationPolicy = require('../services/destinationPolicy');
const riskEngine = require('../services/riskEngine');
const policyEngine = require('../services/policyEngine');
const outbound = require('../services/outboundEmail');
const coaching = require('../services/coaching');
const exposure = require('../services/exposure');
const Submission = require('../models/OutboundSubmission');
const Audit = require('../models/AuditLog');

const router = express.Router();
const digest = value => createHash('sha256').update(value).digest('hex');
const view = row => ({ submissionId: row.submissionId, mode: row.mode, interception: row.interception,
  decision: row.decision, reasons: row.reasons, recipientDomains: row.recipientDomains,
  recipientCount: row.recipientCount, entityCount: row.entityCount, entityTypes: row.entityTypes,
  confidentialSources: row.confidentialSources, sensitivityScore: row.sensitivityScore,
  policyName: row.policyName, submittedBy: row.username, submittedAt: row.createdAt });

router.use(authenticateJWT, rateLimit({ windowMs: 15 * 60000, limit: 60, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/', (req, res) => {
  res.json({ data: { mode: outbound.MODE, interception: outbound.INTERCEPTION,
    statement: 'Outbound email is inspected only when the sender submits it here. No mailbox is connected and no mail is intercepted or sent by the platform.' } });
});

router.post('/submissions', async (req, res) => {
  let message;
  try { message = outbound.validate(req.body || {}); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  try {
    const text = `${message.subject}\n\n${message.body}`;
    const scan = await ai.scanDlp(text, req.user.id);
    if (!scan.success) return res.status(503).json({ error: 'Inspection is unavailable, so nothing was submitted.' });
    const confidentialHits = await confidential.inspect(text);
    const entities = scan.data.entities || [];
    const classification = documentClassification.classify(text, entities, confidentialHits);
    const floor = destinationPolicy.decide(classification, entities, 'external');
    const risk = riskEngine.calculateRisk({ voiceScore: 0, socialScore: 0, dlpScore: scan.data.sensitivity_score || 0 });
    const policy = await policyEngine.evaluatePolicy({ userId: req.user.id, username: req.user.username,
      userRole: req.user.role, ipAddress: req.ip, riskScore: risk.fusedRisk, riskLevel: risk.level,
      dlpFindings: entities, contributingFactors: risk.contributingFactors, source: 'OUTBOUND_EMAIL',
      destination: 'external', classification: { action: floor } });
    const decision = outbound.assess({ entities, confidentialHits, floor });
    if (message.justification !== undefined && decision.action === 'ALLOW') {
      return res.status(400).json({ error: 'A justification only applies to a message that was redacted, escalated or blocked' });
    }
    const submissionId = randomUUID();
    // The drip: this message was judged on its own above; the ledger says whether this one is part
    // of a run. A ledger that cannot be read never changes the per-message decision.
    let ledger;
    try {
      await exposure.record({ user: req.user, channel: 'OUTBOUND_EMAIL', entityCount: entities.length,
        entityTypes: [...new Set(entities.map(entity => entity.entity_type || entity.type).filter(Boolean))],
        sensitivityScore: scan.data.sensitivity_score || 0, reference: submissionId });
      ledger = await exposure.ledgerFor(req.user.id || req.user._id);
    } catch (error) {
      ledger = { available: false, exceeded: false, reason: 'The exposure ledger could not be read, so this message was judged on its own.' };
    }
    if (ledger.exceeded && decision.action === 'ALLOW') {
      decision.action = 'ESCALATE';
      decision.dripEscalated = true;
      decision.reasons = [...decision.reasons, `Cumulative exposure in the last ${ledger.windowMinutes} minutes: ${ledger.reasons.join('; ')}.`];
    }
    const receipt = outbound.receipt({ submissionId, user: req.user, recipients: message.to, cc: message.cc,
      decision: { ...decision, reasons: [...decision.reasons] }, entities, confidentialHits,
      sensitivityScore: scan.data.sensitivity_score || 0, policyName: policy.policyName,
      bodyHash: digest(message.body), subjectHash: digest(message.subject), exposure: ledger });
    await Submission.create({ submissionId, userId: req.user.id, username: req.user.username,
      mode: outbound.MODE, interception: outbound.INTERCEPTION, decision: decision.action,
      reasons: decision.reasons, recipientDomains: receipt.recipientDomains, recipientCount: receipt.recipientCount,
      entityCount: receipt.entityCount, entityTypes: receipt.entityTypes, confidentialSources: receipt.confidentialSources,
      sensitivityScore: receipt.sensitivityScore, policyName: receipt.policyName,
      subjectHash: receipt.subjectHash, bodyHash: receipt.bodyHash });
    await Audit.logEvent({ eventType: 'OUTBOUND_EMAIL', userId: req.user.id, username: req.user.username,
      userRole: req.user.role, ipAddress: req.ip, actionTaken: decision.action, riskScore: risk.fusedRisk,
      details: { step: 'SUBMITTED', submissionId, decision: decision.action, entityCount: receipt.entityCount,
        entityTypes: receipt.entityTypes, recipientDomains: receipt.recipientDomains } });
    const advice = coaching.plan({ decision: decision.action, reasons: decision.reasons,
      entityTypes: receipt.entityTypes, confidentialSources: receipt.confidentialSources, channel: 'email' });
    let justification = null;
    if (message.justification !== undefined) {
      try {
        justification = await coaching.record({ user: req.user, ipAddress: req.ip, submissionType: 'OUTBOUND_EMAIL',
          submissionId, decision: decision.action, justification: message.justification, riskScore: risk.fusedRisk });
      } catch (error) {
        if (/justification/i.test(error.message)) return res.status(400).json({ error: error.message });
        throw error;
      }
    }
    res.status(201).json({ status: 'success', data: { receipt, decision: decision.action, reasons: decision.reasons,
      policyName: policy.policyName, redactedBody: decision.action === 'BLOCK' ? null : scan.data.redacted_text,
      coaching: advice, justification, exposure: ledger } });
  } catch { res.status(503).json({ error: 'The submission could not be inspected. Nothing was submitted.' }); }
});

router.get('/submissions/:id', async (req, res) => {
  try {
    const row = await Submission.findOne({ submissionId: req.params.id });
    if (!row) return res.status(404).json({ error: 'Submission not found' });
    if (String(row.userId) !== String(req.user.id) && !['Analyst', 'Administrator'].includes(req.user.role)) return res.status(404).json({ error: 'Submission not found' });
    res.json({ status: 'success', data: view(row) });
  } catch { res.status(503).json({ error: 'Submission lookup unavailable' }); }
});

router.get('/submissions', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const rows = await Submission.find({}).sort({ createdAt: -1 }).limit(50);
    res.json({ status: 'success', data: rows.map(view) });
  } catch { res.status(503).json({ error: 'Submission list unavailable' }); }
});

module.exports = router;
