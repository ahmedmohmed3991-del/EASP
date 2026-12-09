// Risk-adaptive MFA: the voice risk decides whether an action needs a fresh one-time code,
// reusing the authenticator the account already has. Pure rules plus the HTTP contract.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const app = require('../src/server');
const User = require('../src/models/User');
const SensitiveAction = require('../src/models/SensitiveAction');
const Audit = require('../src/models/AuditLog');
const mfa = require('../src/services/adaptiveMfa');
const rules = require('../src/services/sensitiveAction');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const plain = { _id: '507f1f77bcf86cd799439021', username: 'analyst', email: 'a@example.test', role: 'Analyst', isActive: true, mfaEnabled: false, mfaAt: null, authVersion: 0 };
const enrolled = { ...plain, _id: '507f1f77bcf86cd799439022', username: 'enrolled', mfaEnabled: true, mfaAt: Date.now() };
const token = user => jwt.sign({ userId: user._id, authVersion: user.authVersion, ...(Number.isFinite(user.mfaAt) ? { mfaAt: user.mfaAt } : {}) }, env.JWT_SECRET);
async function call(route, body, user, method = 'POST') {
  if (!server.listening) await new Promise(r => server.once('listening', r));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
    headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { code: response.status, body: await response.json() };
}

test('the voice score decides the requirement', () => {
  assert.equal(mfa.requirementFor({ voiceScore: 0.02 }).level, 'NONE');
  assert.equal(mfa.requirementFor({ voiceScore: 0.34 }).level, 'NONE');
  assert.equal(mfa.requirementFor({ voiceScore: 0.35 }).level, 'TOTP');
  assert.equal(mfa.requirementFor({ voiceScore: 0.69 }).level, 'TOTP');
  assert.equal(mfa.requirementFor({ voiceScore: 0.70 }).level, 'TOTP_AND_AUTHORIZATION');
  assert.equal(mfa.requirementFor({ voiceScore: 0.99 }).level, 'TOTP_AND_AUTHORIZATION');
  assert.equal(mfa.requirementFor({ voiceScore: 0.01, verdict: 'CANNOT_VERIFY' }).level, 'TOTP_AND_AUTHORIZATION');
  assert.equal(mfa.requirementFor({ verdict: 'NOT_ANALYSED' }).level, 'NONE');
  assert.equal(mfa.requirementFor({}).level, 'NONE');
  assert.equal(mfa.requirementFor({ voiceScore: 0.35 }).freshWithinMs, 5 * 60000);
  assert.equal(mfa.requirementFor({ voiceScore: 0.9 }).freshWithinMs, 2 * 60000);
});

test('a fresh code satisfies the requirement, a stale or missing one does not', () => {
  const now = 1_700_000_000_000;
  const elevated = mfa.requirementFor({ voiceScore: 0.5 });
  const high = mfa.requirementFor({ voiceScore: 0.8 });
  assert.equal(mfa.satisfied({ requirement: elevated, mfaEnabled: false, now }).code, 'MFA_REQUIRED');
  assert.equal(mfa.satisfied({ requirement: elevated, mfaEnabled: true, mfaAt: null, now }).code, 'MFA_STEP_UP');
  assert.equal(mfa.satisfied({ requirement: elevated, mfaEnabled: true, mfaAt: now - 6 * 60000, now }).code, 'MFA_STEP_UP');
  assert.equal(mfa.satisfied({ requirement: elevated, mfaEnabled: true, mfaAt: now - 4 * 60000, now }).ok, true);
  assert.equal(mfa.satisfied({ requirement: high, mfaEnabled: true, mfaAt: now - 4 * 60000, now }).code, 'MFA_STEP_UP');
  assert.equal(mfa.satisfied({ requirement: high, mfaEnabled: true, mfaAt: now - 60000, now }).ok, true);
  assert.equal(mfa.satisfied({ requirement: high, mfaEnabled: true, mfaAt: now + 5 * 60000, now }).code, 'MFA_STEP_UP', 'a code stamped in the future is not fresh');
  assert.equal(mfa.satisfied({ requirement: mfa.requirementFor({ voiceScore: 0.1 }), mfaEnabled: false, now }).ok, true);
});

test('a high-risk action still needs an independent authorization on top of the code', () => {
  const locked = rules.lockRequest({ action: 'PAYMENT_TRANSFER', voice: { verdict: 'GENUINE', score: 0.9 } });
  assert.equal(locked.status, 'LOCKED');
  assert.equal(locked.independentAuthorizationRequired, true);
  assert.equal(mfa.requirementFor({ voiceScore: 0.9 }).requiresIndependentAuthorization, true);
  assert.equal(mfa.requirementFor({ voiceScore: 0.5 }).requiresIndependentAuthorization, false);
});

test('the HTTP contract reports the requirement and enforces the step-up', async t => {
  t.mock.method(User, 'findById', async id => (String(id) === enrolled._id ? enrolled : plain));
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-1' }));
  t.mock.method(SensitiveAction.prototype, 'save', async function save() { this._id = this._id || '507f1f77bcf86cd799439098'; return this; });

  const reported = await call('/api/v1/mfa/requirement?voiceScore=0.8', undefined, plain, 'GET');
  assert.equal(reported.code, 200);
  assert.equal(reported.body.data.requirement.level, 'TOTP_AND_AUTHORIZATION');
  assert.equal(reported.body.data.satisfied.code, 'MFA_REQUIRED');
  const low = await call('/api/v1/mfa/requirement?voiceScore=0.1', undefined, plain, 'GET');
  assert.equal(low.body.data.requirement.level, 'NONE');
  assert.equal(low.body.data.satisfied.ok, true);
  assert.equal((await call('/api/v1/mfa/requirement?voiceScore=4', undefined, plain, 'GET')).code, 400);

  const created = await call('/api/v1/sensitive-actions', { action: 'PAYMENT_TRANSFER', reference: 'synthetic invoice 001', voiceVerdict: 'GENUINE', voiceScore: 0.85 }, plain);
  assert.equal(created.code, 201);
  assert.equal(created.body.mfaRequirement.level, 'TOTP_AND_AUTHORIZATION');

  const row = { _id: '507f1f77bcf86cd799439098', requesterId: 'someone-else', requester: 'employee', action: 'PAYMENT_TRANSFER',
    status: 'LOCKED', voiceVerdict: 'GENUINE', voiceScore: 0.85, save: async function save() { return this; } };
  t.mock.method(SensitiveAction, 'findById', async () => row);
  const refused = await call(`/api/v1/sensitive-actions/${row._id}/authorize`, { decision: 'AUTHORIZE', minutes: 10 }, plain);
  assert.equal(refused.code, 403);
  assert.equal(refused.body.code, 'MFA_REQUIRED');
  assert.equal(row.status, 'LOCKED', 'a refused step-up must leave the action locked');

  const accepted = await call(`/api/v1/sensitive-actions/${row._id}/authorize`, { decision: 'AUTHORIZE', minutes: 10 }, enrolled);
  assert.equal(accepted.code, 200);
  assert.equal(accepted.body.data.status, 'AUTHORIZED');

  row.status = 'LOCKED';
  row.voiceScore = 0.2;
  const noSignalNeeded = await call(`/api/v1/sensitive-actions/${row._id}/authorize`, { decision: 'AUTHORIZE', minutes: 10 }, plain);
  assert.equal(noSignalNeeded.code, 200, 'a low-risk voice leaves the plain session standing');
});
