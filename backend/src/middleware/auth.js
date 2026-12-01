// EASP Authentication Middleware - Phase 1
// Validates JWT bearer tokens, enforces expiration, attaches verified user identity to req.user.

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');

async function authenticateJWT(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      status: 'error',
      error: 'Authentication required: missing or malformed Bearer token'
    });
  }

  const token = authHeader.split(' ')[1].trim();

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!decoded.userId || !/^[a-f\d]{24}$/i.test(decoded.userId)) {
      return res.status(401).json({ status: 'error', error: 'Invalid user identity' });
    }
    const user = await User.findById(decoded.userId);
    if (!user || !user.isActive) {
      return res.status(401).json({ status: 'error', error: 'User account is unavailable' });
    }
    if (decoded.purpose || (decoded.authVersion ?? 0) !== (user.authVersion ?? 0) ||
        (user.mfaEnabled && !Number.isFinite(decoded.mfaAt))) {
      return res.status(401).json({ error: 'Sign in again to verify your account' });
    }
    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
      authVersion: user.authVersion ?? 0
    };
    req.user.mfaEnabled = user.mfaEnabled === true;
    req.user.mfaAt = decoded.mfaAt;
    if (['Analyst', 'Administrator'].includes(user.role) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        !req.originalUrl.startsWith('/api/v1/mfa') && req.originalUrl.split('?')[0] !== '/api/v1/auth/logout') return requireFreshMfa(req, res, next);
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        status: 'error',
        error: 'Authentication failed: token has expired'
      });
    }
    return res.status(401).json({
      status: 'error',
      error: 'Authentication failed: invalid or tampered token'
    });
  }
}

function requireFreshMfa(req, res, next) {
  if (req.user.mfaEnabled && (!Number.isFinite(req.user.mfaAt) || Date.now() - req.user.mfaAt > 5 * 60000 || req.user.mfaAt > Date.now() + 30000)) {
    return res.status(403).json({ error: 'Verify your authenticator in Account security before this sensitive action', code: 'MFA_STEP_UP' });
  }
  next();
}
module.exports = { authenticateJWT, requireFreshMfa };
