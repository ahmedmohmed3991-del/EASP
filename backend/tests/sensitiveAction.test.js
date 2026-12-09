// Sensitive action protection: a high-risk operation stays locked until an independent
// authorization, whatever the voice verdict says. Pure rules plus the HTTP contract.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const app = require('../src/server');
const User = require('../src/models/User');
const SensitiveAction = require('../src/models/SensitiveAction');
const Audit = require('../src/models/AuditLog');
const rules = require('../src/services/sensitiveAction');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const employee = { _id: '507f1f77bcf86cd799439011', username: 'employee', email: 'e@example.test', role: 'Employee', isActive: true, mfaEnabled: false, authVersion: 0 };
const analyst = { _id: '507f1f77bcf86cd799439012', username: 'analyst', email: 'a@example.test', role: 'Analyst', isActive: true, mfaEnabled: false, authVersion: 0 };
const token = user => jwt.sign({ userId: user._id, authVersion: user.authVersion }, env.JWT_SECRET);
async function post(route, body, user) {
  if (!server.listening) await new Promise(r => server.once('listening', r));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST',
    headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { code: response.status, body: await response.json() };
}

test('every voice verdict leaves a high-risk action locked', () => {
  for (const verdict of ['GENUINE', 'SPOOF', 'CANNOT_VERIFY', 'NOT_ANALYSED']) {
    const locked = rules.lockRequest({ action: 'PAYMENT_TRANSFER', voice: { verdict, score: 0.01 } });
    assert.equal(locked.status, 'LOCKED');
    assert.equal(locked.independentAuthorizationRequired, true);
    assert.equal(locked.voiceVerdict, verdict);
  }
  assert.equal(rules.lockRequest({ action: 'CREDENTIAL_RESET' }).voiceVerdict, 'NOT_ANALYSED');
  assert.throws(() => rules.lockRequest({ action: 'READ_PAGE' }), /Not a protected action/);
});

test('only a different analyst or administrator can authorize, and only inside the validity window', () => {
  const requester = { id: 'r1' };
  assert.equal(rules.authorize({ requester, authorizer: { id: 'r1', role: 'Administrator' } }).ok, false);
  assert.match(rules.authorize({ requester, authorizer: { id: 'r1', role: 'Administrator' } }).reason, /cannot authorize their own action/);
  assert.equal(rules.authorize({ requester, authorizer: { id: 'e2', role: 'Employee' } }).ok, false);
  assert.equal(rules.authorize({ requester, authorizer: { id: 'a2', role: 'Analyst' }, minutes: 0 }).ok, false);
  assert.equal(rules.authorize({ requester, authorizer: { id: 'a2', role: 'Analyst' }, minutes: 61 }).ok, false);
  const allowed = rules.authorize({ requester, authorizer: { id: 'a2', role: 'Analyst' }, minutes: 10, now: 1_000_000 });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.validUntil.getTime(), 1_000_000 + 600_000);
});

test('execution refuses a locked, expired or foreign action', () => {
  const base = { action: 'PAYMENT_TRANSFER', requester: 'r1', actor: 'r1' };
  assert.equal(rules.canExecute({ ...base, status: 'LOCKED' }).ok, false);
  assert.equal(rules.canExecute({ ...base, status: 'AUTHORIZED', validUntil: new Date(Date.now() - 1000) }).ok, false);
  assert.equal(rules.canExecute({ ...base, actor: 'r2', status: 'AUTHORIZED', validUntil: new Date(Date.now() + 60000) }).ok, false);
  assert.equal(rules.canExecute({ ...base, status: 'AUTHORIZED', validUntil: new Date(Date.now() + 60000) }).ok, true);
  assert.equal(rules.canExecute({ ...base, action: 'READ_PAGE', status: 'AUTHORIZED', validUntil: new Date(Date.now() + 60000) }).ok, false);
});

test('the HTTP contract locks on creation and refuses a self-authorization', async t => {
  t.mock.method(User, 'findById', async id => (String(id) === employee._id ? employee : analyst));
  t.mock.method(SensitiveAction.prototype, 'save', async function save() { this._id = this._id || '507f1f77bcf86cd799439099'; return this; });
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-1' }));
  const created = await post('/api/v1/sensitive-actions', { action: 'PAYMENT_TRANSFER', reference: 'synthetic invoice 001', voiceVerdict: 'GENUINE', voiceScore: 0.02 }, employee);
  assert.equal(created.code, 201);
  assert.equal(created.body.data.status, 'LOCKED');
  assert.equal(created.body.protection.independentAuthorizationRequired, true);

  const rejectedAction = await post('/api/v1/sensitive-actions', { action: 'READ_PAGE' }, employee);
  assert.equal(rejectedAction.code, 400);

  const row = { _id: '507f1f77bcf86cd799439099', requesterId: employee._id, requester: 'employee', action: 'PAYMENT_TRANSFER', status: 'LOCKED',
    save: async function save() { return this; } };
  t.mock.method(SensitiveAction, 'findById', async () => row);
  const self = await post(`/api/v1/sensitive-actions/${row._id}/authorize`, { decision: 'AUTHORIZE', minutes: 10 }, analyst);
  assert.equal(self.code, 200, 'an analyst can authorize another user action');
  row.status = 'LOCKED';
  const blocked = await post(`/api/v1/sensitive-actions/${row._id}/authorize`, { decision: 'AUTHORIZE', minutes: 10 }, employee);
  assert.equal(blocked.code, 403, 'an employee cannot authorize at all');
  row.status = 'LOCKED';
  const lockedExecute = await post(`/api/v1/sensitive-actions/${row._id}/execute`, {}, employee);
  assert.equal(lockedExecute.code, 409);
  assert.match(lockedExecute.body.error, /still locked/);
});
