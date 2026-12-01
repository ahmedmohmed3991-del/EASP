// EASP Auth Controller - Phase 1
// Handles user registration, login, JWT issuance, and session verification.

const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const User = require('../models/User');
const env = require('../config/env');

function generateTokens(user, mfaAt) {
  const payload = {
    userId: user._id.toString(),
    username: user.username,
    email: user.email,
    role: user.role,
    authVersion: user.authVersion ?? 0,
    ...(mfaAt ? { mfaAt } : {})
  };

  const accessToken = jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN, jwtid: randomUUID(), algorithm: 'HS256'
  });

  const refreshToken = jwt.sign({ ...payload, purpose: 'refresh' }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN, jwtid: randomUUID(), algorithm: 'HS256'
  });

  return { accessToken, refreshToken };
}

// POST /api/v1/auth/register
async function register(req, res) {
  if (process.env.PUBLIC_REGISTRATION === 'false' || env.NODE_ENV === 'production') return res.status(403).json({ status: 'error', error: 'Use an administrator invitation to create an account' });
  try {
    const { username, email, password, role } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({
        status: 'error',
        error: 'Validation failed: username, email, and password are required'
      });
    }

    if (password.length < 8 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({
        status: 'error',
        error: 'Use a password with at least 8 characters and at most 72 UTF-8 bytes'
      });
    }

    // Check existing user
    const existingUser = await User.findOne({
      $or: [{ email: email.toLowerCase() }, { username }]
    });

    if (existingUser) {
      return res.status(409).json({
        status: 'error',
        error: 'A user with this email or username already exists'
      });
    }

    const passwordHash = await User.hashPassword(password);
    // Public registration must never grant privileged roles.
    const assignedRole = 'Employee';

    const user = new User({
      username,
      email: email.toLowerCase(),
      passwordHash,
      role: assignedRole
    });

    const { accessToken, refreshToken } = generateTokens(user);
    user.refreshToken = refreshToken;
    user.lastLoginAt = new Date();
    await user.save();

    res.status(201).json({
      status: 'success',
      message: 'User registered successfully',
      user: user.toJSON(),
      token: accessToken,
      refreshToken
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Registration unavailable. Please try again later.'
    });
  }
}

// POST /api/v1/auth/login
async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        status: 'error',
        error: 'Email and password are required'
      });
    }

    // Find user with passwordHash explicitly selected
    const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash +refreshToken +mfaSecret +mfaLastCounter +mfaRecoveryHashes');

    if (!user || !user.isActive) {
      // Use uniform message to avoid user-enumeration
      return res.status(401).json({
        status: 'error',
        error: 'Invalid email or password'
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        status: 'error',
        error: 'Invalid email or password'
      });
    }

    let mfaAt;
    if (user.mfaEnabled) {
      const verified = await require('../services/mfaService').consume(user, req.body.otp);
      if (!verified) return res.status(401).json({ error: 'Enter a valid, unused authenticator or recovery code' });
      mfaAt = Date.now();
    }
    const { accessToken, refreshToken } = generateTokens(user, mfaAt);
    user.refreshToken = refreshToken;
    user.lastLoginAt = new Date();
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Authentication successful',
      user: user.toJSON(),
      token: accessToken,
      refreshToken
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Sign-in unavailable. Please try again later.'
    });
  }
}

// GET /api/v1/auth/me
async function getMe(req, res) {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        status: 'error',
        error: 'User not found'
      });
    }

    res.status(200).json({
      status: 'success',
      user: user.toJSON()
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Profile unavailable. Please try again later.'
    });
  }
}

// POST /api/v1/auth/refresh
async function refreshToken(req, res) {
  try {
    const { refreshToken: token } = req.body;

    if (!token) {
      return res.status(400).json({
        status: 'error',
        error: 'Refresh token is required'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
      if (decoded.purpose !== 'refresh' || !/^[a-f\d]{24}$/i.test(decoded.userId)) throw new Error('Invalid refresh identity');
    } catch {
      return res.status(401).json({
        status: 'error',
        error: 'Invalid or expired refresh token'
      });
    }

    const user = await User.findById(decoded.userId).select('+refreshToken');
    if (!user || !user.isActive || user.refreshToken !== token ||
        (decoded.authVersion ?? 0) !== (user.authVersion ?? 0) || (user.mfaEnabled && !decoded.mfaAt)) {
      return res.status(401).json({
        status: 'error',
        error: 'Revoked or invalid session'
      });
    }

    const newTokens = generateTokens(user, decoded.mfaAt);
    const rotated = await User.updateOne({ _id: user._id, isActive: true, refreshToken: token, authVersion: user.authVersion ?? 0 },
      { $set: { refreshToken: newTokens.refreshToken } });
    if (rotated.modifiedCount !== 1) return res.status(401).json({ status: 'error', error: 'Revoked or already used session' });

    res.status(200).json({
      status: 'success',
      token: newTokens.accessToken,
      refreshToken: newTokens.refreshToken
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      error: 'Session refresh unavailable. Please sign in again.'
    });
  }
}

async function logout(req, res) {
  try {
    await User.updateOne({ _id: req.user.id }, { $inc: { authVersion: 1 }, $unset: { refreshToken: 1 } });
    res.json({ status: 'success' });
  } catch { res.status(503).json({ status: 'error', error: 'Could not end the server session. Please try again.' }); }
}

module.exports = { register, login, getMe, refreshToken, generateTokens, logout };
