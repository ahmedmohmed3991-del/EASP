const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const Approval = require('../models/ApprovalRequest');
const Audit = require('../models/AuditLog');
const gateway = require('../services/gatewayService');
const sealed = require('../services/sealedValue');
const env = require('../config/env');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const router = express.Router();
const digest = (message, userId) => crypto.createHmac('sha256', env.ENCRYPTION_SECRET_KEY).update(`${userId}\0${message}`).digest('hex');
const view = row => ({ id: row._id, userId: row.userId, username: row.username, policyName: row.policyName, status: row.status,
  createdAt: row.createdAt, expiresAt: row.expiresAt, validUntil: row.validUntil, reviewer: row.reviewer,
  destination: row.destination, model: row.model, protectedPreview: row.protectedPreview });
router.use(authenticateJWT, rateLimit({ windowMs: 15 * 60000, limit: 100, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/', async (req, res) => {
  try {
    const filter = { expiresAt: { $gt: new Date() }, ...(req.user.role === 'Employee' ? { userId: req.user.id } : {}) };
    const rows = await Approval.find(filter).select('+protectedPreview').sort({ createdAt: -1 }).limit(100);
    res.json({ data: rows.map(view) });
  } catch { res.status(503).json({ error: 'Review queue unavailable' }); }
});
router.post('/', async (req, res) => {
  try {
    const message = req.body?.message;
    if (typeof message !== 'string' || !message.trim() || message.length > 20000 || Object.keys(req.body).some(k => k !== 'message')) return res.status(400).json({ error: 'Enter one message to request review' });
    const result = await gateway.chat({ message, user: req.user, ipAddress: req.ip, preview: true });
    if (!result.reviewEligible) return res.status(403).json({ error: 'This request is not eligible for an exception. Credentials, confidential content and injection signals cannot be approved.' });
    const row = new Approval({ userId: req.user.id, username: req.user.username, requestId: result.requestId,
      policyName: result.policyName, policyFingerprint: result.policyFingerprint, model: result.model,
      destination: result.destination, contentDigest: digest(message, req.user.id),
      protectedPreview: result.reviewPreview, expiresAt: new Date(Date.now() + 24 * 3600000) });
    row.sealedPrompt = sealed.seal(message, `approval:${row._id}:${req.user.id}`);
    await Audit.logEvent({ eventType: 'APPROVAL_REQUESTED', userId: req.user.id, username: req.user.username,
      userRole: req.user.role, details: { approvalId: String(row._id), requestId: result.requestId, policyName: row.policyName } });
    await row.save(); res.status(201).json({ data: view(row) });
  } catch { res.status(503).json({ error: 'Review request unavailable. Nothing was delivered.' }); }
});
router.param('id', (req, res, next, id) => /^[a-f\d]{24}$/i.test(id) ? next() : res.status(400).json({ error: 'Invalid review reference' }));
router.post('/:id/review', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    if (!['APPROVED', 'REJECTED'].includes(req.body?.decision) || !Number.isInteger(req.body.minutes) || req.body.minutes < 1 || req.body.minutes > 60 || Object.keys(req.body).some(k => !['decision', 'minutes'].includes(k))) return res.status(400).json({ error: 'Choose approve/reject and an expiry from 1 to 60 minutes' });
    const row = await Approval.findById(req.params.id);
    if (!row || row.status !== 'PENDING' || row.expiresAt <= new Date()) return res.status(409).json({ error: 'Review is no longer pending' });
    if (String(row.userId) === req.user.id) return res.status(403).json({ error: 'Another analyst must review your own request' });
    await Audit.logEvent({ eventType: 'APPROVAL_REVIEWED', userId: req.user.id, username: req.user.username,
      userRole: req.user.role, details: { approvalId: req.params.id, decision: req.body.decision, minutes: req.body.minutes } });
    const updated = await Approval.findOneAndUpdate({ _id: row._id, status: 'PENDING', expiresAt: { $gt: new Date() } },
      { $set: { status: req.body.decision, reviewerId: req.user.id, reviewer: req.user.username, reviewedAt: new Date(),
        validUntil: new Date(Date.now() + req.body.minutes * 60000) }, ...(req.body.decision === 'REJECTED' ? { $unset: { sealedPrompt: 1, protectedPreview: 1 } } : {}) }, { new: true });
    if (!updated) return res.status(409).json({ error: 'Review changed. Refresh the queue.' });
    res.json({ data: view(updated) });
  } catch { res.status(503).json({ error: 'Review unavailable' }); }
});
router.post('/:id/use', async (req, res) => {
  try {
    // Claim once before delivery; a crash consumes the grant rather than risking a duplicate send.
    const row = await Approval.findOneAndUpdate({ _id: req.params.id, userId: req.user.id, status: 'APPROVED',
      validUntil: { $gt: new Date() }, expiresAt: { $gt: new Date() } }, { $set: { status: 'USED' } }, { new: true }).select('+sealedPrompt');
    if (!row) return res.status(409).json({ error: 'Approval expired, already used, or belongs to another account' });
    const message = sealed.open(row.sealedPrompt, `approval:${row._id}:${req.user.id}`);
    await Approval.updateOne({ _id: row._id }, { $unset: { sealedPrompt: 1, protectedPreview: 1 } });
    if (digest(message, req.user.id) !== row.contentDigest) throw Error('Integrity failure');
    const data = await gateway.chat({ message, user: req.user, ipAddress: req.ip, approval: row });
    res.json({ data });
  } catch { res.status(503).json({ error: 'Approved delivery failed. The grant is consumed; request a fresh review.' }); }
});
module.exports = router;
