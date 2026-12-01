const express = require('express');
const crypto = require('crypto');
const Governance = require('../models/Governance');
const Invite = require('../models/TeamInvite');
const User = require('../models/User');
const Incident = require('../models/Incident');
const AuditLog = require('../models/AuditLog');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { rateLimit } = require('express-rate-limit');
const { summarize } = require('../services/repeatedAttempts');
const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.post('/invites/accept', limiter, async (req, res) => {
  const { token, username, password } = req.body;
  if (typeof token !== 'string' || !/^[a-f\d]{64}$/.test(token) || typeof username !== 'string' || username.trim().length < 3 || !/^[\p{L}\p{N}_ .-]{3,50}$/u.test(username) ||
      typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72 ||
      Object.keys(req.body).some(k => !['token', 'username', 'password'].includes(k))) return res.status(400).json({ status: 'error', error: 'Enter a valid invitation, username and password (12 characters minimum, 72 UTF-8 bytes maximum).' });
  try {
    // Claim atomically before creating an account. A failed creation consumes the invite, requiring reissue.
    const invitation = await Invite.findOneAndUpdate({ tokenHash: hash(token), claimedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } }, { $set: { claimedAt: new Date() } }, { new: true });
    if (!invitation) return res.status(400).json({ status: 'error', error: 'Invitation expired, revoked or already used' });
    const user = await User.create({ username: username.trim(), email: invitation.email, role: invitation.role, isActive: false, passwordHash: await User.hashPassword(password) });
    await Invite.updateOne({ _id: invitation._id }, { $set: { usedAt: new Date() } });
    await AuditLog.logEvent({ eventType: 'AUTH_REGISTER', userId: user._id, username: user.username, userRole: user.role, actionTaken: 'INFO', details: { action: 'INVITATION_ACCEPTED', invitationId: invitation._id } });
    await User.updateOne({ _id: user._id }, { $set: { isActive: true } });
    res.status(201).json({ status: 'success', message: 'Account created. Sign in with your email and password.' });
  } catch { res.status(503).json({ status: 'error', error: 'Account creation unavailable. Ask the administrator to review the consumed invitation.' }); }
});
router.use(authenticateJWT);

router.get('/browser', async (req, res) => {
  try {
    const settings = await Governance.findOne({ key: 'platform' }) || new Governance();
    res.json({ status: 'success', data: { enabled: settings.browserEnabled, approvedDomains: settings.approvedDomains, blockedDomains: settings.blockedDomains, updatedAt: settings.updatedAt } });
  } catch { res.status(503).json({ status: 'error', error: 'Browser policy unavailable' }); }
});
router.get('/alerts', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const since = new Date(Date.now() - 15 * 60 * 1000);
    const incidents = await Incident.find({ createdAt: { $gte: since }, gatewayRequestId: { $exists: true } }).sort({ createdAt: -1 }).limit(2000).lean();
    res.json({ status: 'success', data: { alerts: summarize(incidents), windowMinutes: 15, minimumAttempts: 3, scannedIncidents: incidents.length, truncated: incidents.length === 2000 } });
  } catch { res.status(503).json({ status: 'error', error: 'Attempt alerts unavailable' }); }
});
router.get('/settings', authorizeRoles('Administrator'), async (req, res) => {
  try { res.json({ status: 'success', data: await Governance.findOne({ key: 'platform' }) || new Governance() }); }
  catch { res.status(503).json({ status: 'error', error: 'Settings unavailable' }); }
});

function domains(value) {
  if (!Array.isArray(value) || value.length > 30 || value.some(d => typeof d !== 'string' || d.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(d))) throw new Error();
  const suffixes = new Set(['com', 'net', 'org', 'co.uk', 'com.eg', 'gov.eg', 'io', 'ai']);
  if (value.some(d => suffixes.has(d))) throw new Error();
  return [...new Set(value)];
}
router.put('/settings', authorizeRoles('Administrator'), async (req, res) => {
  let data;
  try {
    if (Object.keys(req.body).some(k => !['browserEnabled', 'approvedDomains', 'blockedDomains', 'activityRetentionDays', 'tokenRetentionHours'].includes(k))) throw new Error();
    data = { browserEnabled: req.body.browserEnabled, approvedDomains: domains(req.body.approvedDomains), blockedDomains: domains(req.body.blockedDomains),
      activityRetentionDays: req.body.activityRetentionDays, tokenRetentionHours: req.body.tokenRetentionHours, updatedAt: new Date() };
    if (typeof data.browserEnabled !== 'boolean' || !Number.isInteger(data.activityRetentionDays) || data.activityRetentionDays < 1 || data.activityRetentionDays > 365 ||
      !Number.isInteger(data.tokenRetentionHours) || data.tokenRetentionHours < 1 || data.tokenRetentionHours > 168 ||
      data.blockedDomains.some(b => data.approvedDomains.some(a => a === b || a.endsWith('.' + b) || b.endsWith('.' + a)))) throw new Error();
  } catch { return res.status(400).json({ status: 'error', error: 'Invalid domains, overlapping approval/block lists or retention settings' }); }
  try {
    await AuditLog.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role, actionTaken: 'INFO', details: { action: 'GOVERNANCE_UPDATE_REQUESTED', settings: data } });
    const settings = await Governance.findOneAndUpdate({ key: 'platform' }, { $set: data }, { upsert: true, new: true, runValidators: true });
    process.env.GATEWAY_EVENT_RETENTION_DAYS = String(data.activityRetentionDays); process.env.TOKEN_RETENTION_HOURS = String(data.tokenRetentionHours);
    res.json({ status: 'success', data: settings });
  } catch { res.status(503).json({ status: 'error', error: 'Settings update unavailable' }); }
});
router.get('/invites', authorizeRoles('Administrator'), async (req, res) => {
  try { res.json({ status: 'success', data: await Invite.find().sort({ createdAt: -1 }).limit(100).lean() }); }
  catch { res.status(503).json({ status: 'error', error: 'Invitations unavailable' }); }
});
router.post('/invites', authorizeRoles('Administrator'), limiter, async (req, res) => {
  const { email, role = 'Employee' } = req.body;
  if (typeof email !== 'string' || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email) || !['Employee', 'Analyst'].includes(role) || Object.keys(req.body).some(k => !['email', 'role'].includes(k))) return res.status(400).json({ status: 'error', error: 'Enter an email and an Employee or Analyst role' });
  try {
    if (await User.findOne({ email: email.toLowerCase() })) return res.status(409).json({ status: 'error', error: 'Account already exists' });
    const token = crypto.randomBytes(32).toString('hex');
    await AuditLog.logEvent({ eventType: 'AUTH_REGISTER', userId: req.user.id, username: req.user.username, userRole: req.user.role, actionTaken: 'INFO', details: { action: 'INVITATION_CREATE_REQUESTED', role } });
    const invitation = await Invite.create({ tokenHash: hash(token), email: email.toLowerCase(), role, createdBy: req.user.id, expiresAt: new Date(Date.now() + 72 * 3600000) });
    res.status(201).json({ status: 'success', data: { id: invitation._id, token, expiresAt: invitation.expiresAt } });
  } catch { res.status(503).json({ status: 'error', error: 'Invitation creation unavailable' }); }
});
router.delete('/invites/:id', authorizeRoles('Administrator'), async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ status: 'error', error: 'Invalid invitation ID' });
  try {
    await AuditLog.logEvent({ eventType: 'AUTH_REGISTER', userId: req.user.id, username: req.user.username, userRole: req.user.role, actionTaken: 'INFO', details: { action: 'INVITATION_REVOCATION_REQUESTED', invitationId: req.params.id } });
    await Invite.updateOne({ _id: req.params.id }, { $set: { revokedAt: new Date() } });
    res.json({ status: 'success' });
  } catch { res.status(503).json({ status: 'error', error: 'Invitation revocation unavailable' }); }
});
module.exports = router;
