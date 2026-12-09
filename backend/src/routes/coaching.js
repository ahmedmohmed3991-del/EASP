// Interactive coaching and recorded justification.
//
// The platform explains a decision it already made and, when the person chooses to continue, records
// their justification in the audit chain. It never decides anything here and never sends anything.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const coaching = require('../services/coaching');
const Audit = require('../models/AuditLog');

const router = express.Router();
const view = entry => ({ id: String(entry._id), decision: entry.actionTaken, username: entry.username,
  recordedAt: entry.timestamp, submissionType: entry.details?.submissionType || null,
  submissionId: entry.details?.submissionId || null, justificationLength: entry.details?.justificationLength ?? null,
  justificationSha256: entry.details?.justificationSha256 || null, justification: entry.details?.justification || null,
  hash: entry.hash || null });

router.use(authenticateJWT, rateLimit({ windowMs: 15 * 60000, limit: 60, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.post('/plan', (req, res) => {
  const body = req.body || {};
  if (Object.keys(body).some(key => !['decision', 'reasons', 'entityTypes', 'confidentialSources', 'channel'].includes(key))) {
    return res.status(400).json({ error: 'Unsupported field' });
  }
  if (!['ALLOW', 'REDACT', 'ESCALATE', 'BLOCK'].includes(body.decision)) return res.status(400).json({ error: 'Unknown decision' });
  if (body.reasons !== undefined && (!Array.isArray(body.reasons) || body.reasons.some(reason => typeof reason !== 'string' || reason.length > 300))) {
    return res.status(400).json({ error: 'Reasons must be short text' });
  }
  res.json({ status: 'success', data: coaching.plan({ decision: body.decision, reasons: body.reasons || [],
    entityTypes: body.entityTypes || [], confidentialSources: body.confidentialSources || [],
    channel: typeof body.channel === 'string' ? body.channel : 'chat' }) });
});

router.post('/justifications', async (req, res) => {
  const body = req.body || {};
  if (Object.keys(body).some(key => !['submissionType', 'submissionId', 'decision', 'justification'].includes(key))) {
    return res.status(400).json({ error: 'Unsupported field' });
  }
  if (typeof body.submissionId !== 'string' || !body.submissionId.trim() || body.submissionId.length > 120) {
    return res.status(400).json({ error: 'Name the submission this justification belongs to' });
  }
  if (!['ESCALATE', 'BLOCK', 'REDACT'].includes(body.decision)) return res.status(400).json({ error: 'A justification explains a blocked or escalated decision' });
  try {
    const record = await coaching.record({ user: req.user, ipAddress: req.ip, decision: body.decision,
      submissionType: typeof body.submissionType === 'string' ? body.submissionType.slice(0, 40) : 'MESSAGE',
      submissionId: body.submissionId.trim(), justification: body.justification });
    res.status(201).json({ status: 'success', data: record });
  } catch (error) {
    if (/justification/i.test(error.message)) return res.status(400).json({ error: error.message });
    res.status(503).json({ error: 'The justification could not be recorded. Nothing was stored.' });
  }
});

router.get('/justifications/:submissionId', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const rows = await Audit.find({ eventType: 'COACHING_JUSTIFICATION', 'details.submissionId': req.params.submissionId })
      .sort({ timestamp: -1 }).limit(20);
    res.json({ status: 'success', data: rows.map(view) });
  } catch { res.status(503).json({ error: 'Justification lookup unavailable' }); }
});

module.exports = router;
