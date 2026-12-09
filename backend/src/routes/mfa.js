const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const User = require('../models/User');
const Audit = require('../models/AuditLog');
const { authenticateJWT } = require('../middleware/auth');
const { generateTokens } = require('../controllers/authController');
const totp = require('../services/totp');
const sealed = require('../services/sealedValue');
const { consume } = require('../services/mfaService');
const adaptiveMfa = require('../services/adaptiveMfa');
const router = express.Router();
router.use(authenticateJWT, rateLimit({ windowMs: 15 * 60000, limit: 15, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/', async (req, res) => res.json({ data: { enabled: req.user.mfaEnabled, fresh: req.user.mfaEnabled && Date.now() - req.user.mfaAt < 300000 } }));
router.get('/requirement', (req, res) => {
  const score = req.query.voiceScore === undefined ? null : Number(req.query.voiceScore);
  const verdict = typeof req.query.verdict === 'string' ? req.query.verdict : null;
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 1)) return res.status(400).json({ error: 'Voice score must be between 0 and 1' });
  const requirement = adaptiveMfa.requirementFor({ voiceScore: score, verdict });
  res.json({ data: { requirement, satisfied: adaptiveMfa.satisfied({ requirement, mfaEnabled: req.user.mfaEnabled, mfaAt: req.user.mfaAt }) } });
});
router.post('/:action', async (req, res) => {
  try {
    const { action } = req.params;
    if (!['setup', 'enable', 'verify', 'disable'].includes(action) || typeof req.body?.password !== 'string' || req.body.password.length > 1024 || Object.keys(req.body).some(k => !['password', 'otp'].includes(k))) return res.status(400).json({ error: 'Invalid account security request' });
    const user = await User.findById(req.user.id).select('+passwordHash +mfaSecret +mfaPendingSecret +mfaPendingUntil +mfaLastCounter +mfaRecoveryHashes');
    if (!user || !await user.comparePassword(req.body.password)) return res.status(403).json({ error: 'Password verification failed' });
    // Bind every write and token issuance to the session that entered the route.
    // A concurrent logout or account change must not be upgraded to a new session.
    const authVersion = req.user.authVersion;
    const sessionFilter = { _id: user._id, isActive: true, authVersion };
    if (!user.isActive || (user.authVersion ?? 0) !== authVersion) return res.status(409).json({ error: 'Account changed. Sign in again.' });
    if (action === 'setup') {
      if (user.mfaEnabled) return res.status(409).json({ error: 'MFA is already enabled' });
      const secret = totp.newSecret();
      const result = await User.updateOne({ ...sessionFilter, mfaEnabled: { $ne: true } }, { $set: { mfaPendingSecret: sealed.seal(secret, `mfa:${user._id}`), mfaPendingUntil: new Date(Date.now() + 600000) } });
      if (result.modifiedCount !== 1) return res.status(409).json({ error: 'Account changed. Start again.' });
      return res.json({ data: { secret, uri: `otpauth://totp/${encodeURIComponent(`Nuvora:${user.email}`)}?secret=${secret}&issuer=Nuvora&algorithm=SHA1&digits=6&period=30` } });
    }
    let recoveryCodes;
    if (action === 'enable') {
      if (user.mfaEnabled || !user.mfaPendingSecret || !(user.mfaPendingUntil > new Date())) return res.status(409).json({ error: 'Start a fresh authenticator setup' });
      const counter = totp.match(sealed.open(user.mfaPendingSecret, `mfa:${user._id}`), req.body.otp);
      if (counter === null) return res.status(403).json({ error: 'Invalid authenticator code' });
      recoveryCodes = Array.from({ length: 8 }, () => crypto.randomBytes(10).toString('hex'));
      await Audit.logEvent({ eventType: 'MFA_CHANGED', userId: user._id, username: user.username, userRole: user.role, details: { action } });
      const result = await User.updateOne({ ...sessionFilter, mfaEnabled: { $ne: true }, mfaPendingSecret: user.mfaPendingSecret, mfaPendingUntil: { $gt: new Date() } },
        { $set: { mfaEnabled: true, mfaSecret: user.mfaPendingSecret, mfaLastCounter: counter, mfaRecoveryHashes: recoveryCodes.map(totp.recoveryHash) },
          $unset: { mfaPendingSecret: 1, mfaPendingUntil: 1, refreshToken: 1 }, $inc: { authVersion: 1 } });
      if (result.modifiedCount !== 1) return res.status(409).json({ error: 'Account changed. Start again.' });
    } else {
      if (!user.mfaEnabled || !await consume(user, req.body.otp)) return res.status(403).json({ error: 'Enter a valid, unused authenticator or recovery code' });
      if (action === 'disable') {
        await Audit.logEvent({ eventType: 'MFA_CHANGED', userId: user._id, username: user.username, userRole: user.role, details: { action } });
        const result = await User.updateOne({ ...sessionFilter, mfaEnabled: true, mfaSecret: user.mfaSecret }, { $set: { mfaEnabled: false }, $unset: { mfaSecret: 1, mfaRecoveryHashes: 1, mfaPendingSecret: 1, mfaPendingUntil: 1, refreshToken: 1 }, $inc: { authVersion: 1 } });
        if (result.modifiedCount !== 1) return res.status(409).json({ error: 'Account changed. Sign in again.' });
      }
    }
    const updated = await User.findById(user._id);
    const expectedVersion = authVersion + (action === 'verify' ? 0 : 1);
    if (!updated || !updated.isActive || updated.authVersion !== expectedVersion) return res.status(409).json({ error: 'Account changed. Sign in again.' });
    const tokens = generateTokens(updated, updated.mfaEnabled ? Date.now() : undefined);
    const persisted = await User.updateOne({ _id: user._id, isActive: true, authVersion: expectedVersion, mfaEnabled: updated.mfaEnabled }, { $set: { refreshToken: tokens.refreshToken } });
    if (persisted.modifiedCount !== 1) return res.status(409).json({ error: 'Account changed. Sign in again.' });
    res.json({ token: tokens.accessToken, user: updated.toJSON(), data: { recoveryCodes, enabled: updated.mfaEnabled } });
  } catch { res.status(503).json({ error: 'Account security unavailable' }); }
});
module.exports = router;
