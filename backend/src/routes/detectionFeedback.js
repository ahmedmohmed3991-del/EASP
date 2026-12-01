const router = require('express').Router();
const Feedback = require('../models/DetectionFeedback');
const Event = require('../models/GatewayEvent');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { rateLimit } = require('express-rate-limit');
router.use(authenticateJWT, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.post('/', rateLimit({ windowMs: 15 * 60000, limit: 30, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  const { requestId, reason } = req.body;
  if (typeof requestId !== 'string' || !/^[a-f\d-]{36}$/.test(requestId) || !['FALSE_ALARM', 'MISSED_DATA'].includes(reason) || Object.keys(req.body).some(k => !['requestId', 'reason'].includes(k))) return res.status(400).json({ error: 'Choose a valid detection report' });
  try {
    const event = await Event.findOne({ requestId, userId: req.user.id, expiresAt: { $gt: new Date() } }).sort({ timestamp: -1, _id: -1 });
    if (!event) return res.status(404).json({ error: 'Request not found or expired' });
    await Feedback.updateOne({ userId: req.user.id, requestId }, { $setOnInsert: { reason, entityTypes: event.entityTypes, policyName: event.policyName } }, { upsert: true });
    res.json({ status: 'success' });
  } catch { res.status(503).json({ error: 'Feedback unavailable' }); }
});
router.get('/', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try { res.json({ data: await Feedback.find({ expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(100).lean() }); }
  catch { res.status(503).json({ error: 'Feedback unavailable' }); }
});
router.patch('/:id', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id) || req.body.status !== 'REVIEWED' || Object.keys(req.body).length !== 1) return res.status(400).json({ error: 'Invalid review' });
  try { await Feedback.updateOne({ _id: req.params.id }, { $set: { status: 'REVIEWED' } }); res.json({ status: 'success' }); }
  catch { res.status(503).json({ error: 'Feedback unavailable' }); }
});
module.exports = router;
