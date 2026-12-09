// Protected high-risk actions. Creation always returns a locked action; only a different analyst or
// administrator can authorize it, and only the requester can execute it inside the validity window.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const SensitiveAction = require('../models/SensitiveAction');
const Audit = require('../models/AuditLog');
const rules = require('../services/sensitiveAction');
const adaptiveMfa = require('../services/adaptiveMfa');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');

const router = express.Router();
const view = row => ({ id: row._id, requester: row.requester, action: row.action, reference: row.reference,
  voiceVerdict: row.voiceVerdict, voiceScore: row.voiceScore, status: row.status, authorizer: row.authorizer,
  validUntil: row.validUntil, executedAt: row.executedAt, createdAt: row.createdAt });

router.use(authenticateJWT, rateLimit({ windowMs: 15 * 60000, limit: 100, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/', async (req, res) => {
  try {
    const filter = { expiresAt: { $gt: new Date() }, ...(req.user.role === 'Employee' ? { requesterId: req.user.id } : {}) };
    const rows = await SensitiveAction.find(filter).sort({ createdAt: -1 }).limit(100);
    res.json({ data: rows.map(view) });
  } catch { res.status(503).json({ error: 'Protected actions unavailable' }); }
});

router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    if (Object.keys(body).some(key => !['action', 'reference', 'voiceVerdict', 'voiceScore'].includes(key))) return res.status(400).json({ error: 'Unsupported field' });
    if (!rules.isProtected(body.action)) return res.status(400).json({ error: 'Choose a protected action' });
    if (body.reference !== undefined && (typeof body.reference !== 'string' || body.reference.length > 120)) return res.status(400).json({ error: 'Keep the reference under 120 characters' });
    if (body.voiceScore !== undefined && (!Number.isFinite(body.voiceScore) || body.voiceScore < 0 || body.voiceScore > 1)) return res.status(400).json({ error: 'Voice score must be between 0 and 1' });
    const protection = rules.lockRequest({ action: body.action, voice: { verdict: body.voiceVerdict, score: body.voiceScore } });
    const mfaRequirement = adaptiveMfa.requirementFor({ voiceScore: protection.voiceScore, verdict: protection.voiceVerdict });
    const row = new SensitiveAction({ requesterId: req.user.id, requester: req.user.username, action: body.action,
      reference: body.reference || '', voiceVerdict: protection.voiceVerdict, voiceScore: protection.voiceScore,
      status: protection.status, expiresAt: new Date(Date.now() + 24 * 3600000) });
    await row.save();
    await Audit.logEvent({ eventType: 'SENSITIVE_ACTION', userId: req.user.id, username: req.user.username,
      userRole: req.user.role, ipAddress: req.ip, actionTaken: 'BLOCK', riskScore: protection.voiceScore || 0,
      details: { step: 'LOCKED', actionId: String(row._id), action: body.action, voiceVerdict: protection.voiceVerdict } });
    res.status(201).json({ data: view(row), protection, mfaRequirement });
  } catch { res.status(503).json({ error: 'Protected action unavailable. Nothing was executed.' }); }
});

router.param('id', (req, res, next, id) => /^[a-f\d]{24}$/i.test(id) ? next() : res.status(400).json({ error: 'Invalid action reference' }));

router.post('/:id/authorize', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const body = req.body || {};
    if (!['AUTHORIZE', 'REJECT'].includes(body.decision) || Object.keys(body).some(key => !['decision', 'minutes'].includes(key))) {
      return res.status(400).json({ error: 'Choose authorize or reject' });
    }
    const row = await SensitiveAction.findById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Protected action not found' });
    if (row.status !== 'LOCKED') return res.status(409).json({ error: 'This action is no longer waiting for authorization' });
    if (body.decision === 'REJECT') {
      row.status = 'REJECTED'; row.authorizerId = req.user.id; row.authorizer = req.user.username; row.authorizedAt = new Date();
      await row.save();
      await Audit.logEvent({ eventType: 'SENSITIVE_ACTION', userId: req.user.id, username: req.user.username, userRole: req.user.role,
        ipAddress: req.ip, actionTaken: 'BLOCK', details: { step: 'REJECTED', actionId: String(row._id), action: row.action } });
      return res.json({ data: view(row) });
    }
    const requirement = adaptiveMfa.requirementFor({ voiceScore: row.voiceScore, verdict: row.voiceVerdict });
    const stepUp = adaptiveMfa.satisfied({ requirement, mfaEnabled: req.user.mfaEnabled, mfaAt: req.user.mfaAt });
    if (!stepUp.ok) return res.status(403).json({ error: stepUp.reason, code: stepUp.code, requirement });
    const decision = rules.authorize({ requester: { id: row.requesterId }, authorizer: { id: req.user.id, role: req.user.role }, minutes: body.minutes });
    if (!decision.ok) return res.status(403).json({ error: decision.reason });
    row.status = 'AUTHORIZED'; row.authorizerId = req.user.id; row.authorizer = req.user.username;
    row.authorizedAt = new Date(); row.validUntil = decision.validUntil;
    await row.save();
    await Audit.logEvent({ eventType: 'SENSITIVE_ACTION', userId: req.user.id, username: req.user.username, userRole: req.user.role,
      ipAddress: req.ip, actionTaken: 'INFO', details: { step: 'AUTHORIZED', actionId: String(row._id), action: row.action, validUntil: row.validUntil } });
    res.json({ data: view(row) });
  } catch { res.status(503).json({ error: 'Authorization unavailable. The action stays locked.' }); }
});

router.post('/:id/execute', async (req, res) => {
  try {
    const row = await SensitiveAction.findById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Protected action not found' });
    const allowed = rules.canExecute({ action: row.action, requester: row.requesterId, actor: req.user.id, status: row.status, validUntil: row.validUntil });
    if (!allowed.ok) return res.status(409).json({ error: allowed.reason });
    row.status = 'EXECUTED'; row.executedAt = new Date();
    await row.save();
    await Audit.logEvent({ eventType: 'SENSITIVE_ACTION', userId: req.user.id, username: req.user.username, userRole: req.user.role,
      ipAddress: req.ip, actionTaken: 'INFO', details: { step: 'EXECUTED', actionId: String(row._id), action: row.action, authorizer: row.authorizer } });
    // The demonstration records the authorized operation; it performs no real transaction.
    res.json({ data: view(row), simulated: true, note: 'Recorded only. No real transaction was performed.' });
  } catch { res.status(503).json({ error: 'Execution unavailable. The action stays locked.' }); }
});

module.exports = router;
