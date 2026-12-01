const router = require('express').Router();
const Settings = require('../models/IncidentOperations');
const Notice = require('../models/IncidentNotification');
const Audit = require('../models/AuditLog');
const ops = require('../services/incidentOperations');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
router.use(authenticateJWT, authorizeRoles('Analyst', 'Administrator'), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/', async (req, res) => {
  try { res.json({ data: { settings: await Settings.findOne({ key: 'platform' }).lean() || ops.defaults,
    webhookConfigured: !!process.env.INCIDENT_WEBHOOK_URL && (process.env.INCIDENT_WEBHOOK_SECRET || '').length >= 32,
    notifications: await Notice.find().sort({ createdAt: -1 }).limit(30).lean() } }); }
  catch { res.status(503).json({ error: 'Incident operations unavailable' }); }
});
router.put('/', authorizeRoles('Administrator'), async (req, res) => {
  const keys = Object.keys(ops.defaults), data = req.body;
  if (Object.keys(data).some(k => !keys.includes(k)) || keys.some(k => k === 'webhookEnabled' ? typeof data[k] !== 'boolean' : !Number.isInteger(data[k]) || data[k] < 5 || data[k] > 43200)) return res.status(400).json({ error: 'Set each deadline to 5–43,200 minutes and choose notification status' });
  if (data.webhookEnabled && (!process.env.INCIDENT_WEBHOOK_URL || (process.env.INCIDENT_WEBHOOK_SECRET || '').length < 32)) return res.status(400).json({ error: 'Configure an HTTPS webhook and signing secret on the server first' });
  try {
    await Audit.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role, details: { action: 'INCIDENT_OPERATIONS_CHANGED', ...data } });
    await Settings.findOneAndUpdate({ key: 'platform' }, { $set: data }, { upsert: true });
    res.json({ status: 'success' });
  } catch { res.status(503).json({ error: 'Incident operations unavailable' }); }
});
module.exports = router;
