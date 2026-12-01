const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Audit = require('../src/models/AuditLog');
const { generateTokens } = require('../src/controllers/authController');
const env = require('../src/config/env');
const totp = require('../src/services/totp');
const sealed = require('../src/services/sealedValue');
const app = require('../src/server');
const server = app.listen(0, '127.0.0.1');
after(() => new Promise(resolve => server.close(resolve)));

// Route integration with a deterministic persistence fake: inject revocation at
// precise await boundaries without requiring a running MongoDB instance.
function account(t, revokeAt, overrides = {}) {
  const secret = totp.newSecret();
  const state = { _id: '507f1f77bcf86cd799439011', username: 'Verifier', email: 'test@example.test',
    role: 'Administrator', isActive: true, authVersion: 0, mfaEnabled: true, mfaLastCounter: -1 };
  state.mfaSecret = sealed.seal(secret, `mfa:${state._id}`);
  Object.assign(state, overrides);
  let tokenWrites = 0;
  const snapshot = () => ({ ...state, comparePassword: async () => true,
    toJSON() { return { _id: this._id, mfaEnabled: this.mfaEnabled }; } });
  t.mock.method(User, 'findById', () => {
    const value = snapshot();
    return { select: async () => value, then: resolve => Promise.resolve(value).then(resolve) };
  });
  t.mock.method(Audit, 'logEvent', async () => {
    if (revokeAt === 'audit') state.authVersion++;
  });
  t.mock.method(User, 'updateOne', async (filter, update) => {
    if (filter.mfaRecoveryHashes) return { modifiedCount: 0 };
    if (update.$set?.refreshToken && revokeAt === 'token-write') state.authVersion++;
    for (const field of ['authVersion', 'isActive', 'mfaEnabled', 'mfaSecret']) {
      if (filter[field]?.$ne !== undefined) {
        if (state[field] === filter[field].$ne) return { modifiedCount: 0 };
      } else if (filter[field] !== undefined && filter[field] !== state[field]) return { modifiedCount: 0 };
    }
    if (filter.mfaPendingSecret && filter.mfaPendingSecret !== state.mfaPendingSecret) return { modifiedCount: 0 };
    if (filter.mfaPendingUntil && !(state.mfaPendingUntil > filter.mfaPendingUntil.$gt)) return { modifiedCount: 0 };
    if (update.$set?.mfaLastCounter !== undefined && state.mfaLastCounter >= update.$set.mfaLastCounter) return { modifiedCount: 0 };
    Object.assign(state, update.$set);
    for (const field of Object.keys(update.$unset || {})) delete state[field];
    if (update.$inc?.authVersion) state.authVersion += update.$inc.authVersion;
    if (update.$set?.refreshToken) tokenWrites++;
    if (update.$set?.mfaLastCounter !== undefined && revokeAt === 'otp') state.authVersion++;
    return { modifiedCount: 1 };
  });
  return { state, token: generateTokens(state, Date.now() - 600000).accessToken,
    otp: totp.codeAt(secret, Math.floor(Date.now() / 30000)), tokenWrites: () => tokenWrites };
}
async function request(action, fixture) {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/mfa/${action}`, {
    method: 'POST', headers: { Authorization: `Bearer ${fixture.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'synthetic-password', otp: fixture.otp })
  });
  return { code: response.status, body: await response.json() };
}
test('MFA verification cannot revive a session revoked after OTP consumption', async t => {
  const fixture = account(t, 'otp');
  const result = await request('verify', fixture);
  assert.equal(result.code, 409);
  assert.equal(result.body.token, undefined);
  assert.equal(fixture.tokenWrites(), 0);
});
test('MFA disabling refuses an account revoked while its audit event is recorded', async t => {
  const fixture = account(t, 'audit');
  const result = await request('disable', fixture);
  assert.equal(result.code, 409);
  assert.equal(fixture.state.mfaEnabled, true);
  assert.equal(result.body.token, undefined);
});
test('MFA token persistence refuses revocation after the final account read', async t => {
  const fixture = account(t, 'token-write');
  const result = await request('verify', fixture);
  assert.equal(result.code, 409);
  assert.equal(result.body.token, undefined);
  assert.equal(fixture.tokenWrites(), 0);
});
test('unchanged MFA sessions can verify and disable, and consumed OTPs stay single-use', async t => {
  const fixture = account(t);
  const verified = await request('verify', fixture);
  assert.equal(verified.code, 200);
  const claims = jwt.verify(verified.body.token, env.JWT_SECRET);
  assert.equal(claims.authVersion, 0);
  assert.ok(claims.mfaAt > Date.now() - 5000);
  assert.equal((await request('verify', fixture)).code, 403);
  fixture.state.mfaLastCounter = -1; // Simulate the next unused authenticator step.
  const disabled = await request('disable', fixture);
  assert.equal(disabled.code, 200);
  assert.equal(fixture.state.mfaEnabled, false);
  assert.equal(jwt.verify(disabled.body.token, env.JWT_SECRET).authVersion, 1);
});
test('MFA setup and activation still issue recovery codes and revoke the prior session', async t => {
  const fixture = account(t, undefined, { mfaEnabled: false });
  const setup = await request('setup', fixture);
  assert.equal(setup.code, 200);
  fixture.otp = totp.codeAt(setup.body.data.secret, Math.floor(Date.now() / 30000));
  const enabled = await request('enable', fixture);
  assert.equal(enabled.code, 200);
  assert.equal(enabled.body.data.recoveryCodes.length, 8);
  assert.equal(fixture.state.mfaEnabled, true);
  assert.equal(fixture.state.mfaPendingSecret, undefined);
  assert.equal(jwt.verify(enabled.body.token, env.JWT_SECRET).authVersion, 1);
  assert.equal((await request('verify', fixture)).code, 401);
});
