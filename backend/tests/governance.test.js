const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { decide, validateRule } = require('../src/services/policyRules');
const { summarize } = require('../src/services/repeatedAttempts');
const User = require('../src/models/User');
const Invite = require('../src/models/TeamInvite');
const Governance = require('../src/models/Governance');
const Audit = require('../src/models/AuditLog');
const env = require('../src/config/env');
const app = require('../src/server');
const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const user = { _id: '507f1f77bcf86cd799439011', username: 'Verifier', role: 'Administrator', isActive: true };
async function request(route, body, authenticated = true, method = 'POST') {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/governance/${route}`, { method, headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${jwt.sign({ userId: user._id }, env.JWT_SECRET)}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: await response.json() };
}
test('policy scopes match role, channel, destination, entity and ordered priority', () => {
  const scoped = validateRule({ name: 'Scoped', action: 'BLOCK', priority: 1, targetRole: 'Employee', source: 'DOCUMENT', destination: 'external', entityTypes: ['EMAIL'] });
  const fallback = validateRule({ name: 'Fallback', action: 'ALLOW', priority: 20, requireDlpRedaction: false });
  const context = { source: 'DOCUMENT', destination: 'external', dlpFindings: [{ entity_type: 'EMAIL', category: 'PII' }] };
  assert.equal(decide([fallback, scoped], context).action, 'BLOCK');
  for (const override of [{ userRole: 'Analyst' }, { source: 'CHAT' }, { destination: 'local' }, { dlpFindings: [{ entity_type: 'PHONE', category: 'PII' }] }]) assert.equal(decide([scoped, fallback], { ...context, ...override }).action, 'REDACT');
});
test('credentials cannot be allowed and disabled or unmatched rules fail closed', () => {
  const allow = validateRule({ name: 'Allow', action: 'ALLOW', requireDlpRedaction: false });
  assert.equal(decide([allow], { dlpFindings: [{ category: 'CREDENTIAL' }] }).action, 'BLOCK');
  assert.equal(decide([{ ...allow, isActive: false }], {}).action, 'BLOCK');
  assert.equal(decide([], {}).action, 'BLOCK');
});
test('invalid policy ranges and unknown enforcement fields are rejected', () => {
  for (const extra of [{ minRiskScore: .8, maxRiskScore: .2 }, { source: 'arbitrary' }, { isActive: 'false' }, { allowCredentials: true }, { priority: -1 }]) assert.throws(() => validateRule({ name: 'Test', action: 'ALLOW', ...extra }));
});
test('repeated attempt alerts deduplicate requests and exclude dismissed or expired incidents', () => {
  const now = Date.now(), base = { userId: user._id, createdAt: new Date(now), status: 'OPEN', entityTypes: ['EMAIL'] };
  const incident = id => ({ ...base, gatewayRequestId: id, incidentId: id });
  assert.equal(summarize([incident('a'), incident('a'), incident('b')], now).length, 0);
  assert.equal(summarize([incident('a'), incident('b'), { ...incident('c'), status: 'DISMISSED' }, { ...incident('d'), createdAt: new Date(now - 16 * 60000) }], now).length, 0);
  assert.equal(summarize([incident('a'), incident('a'), incident('b'), incident('c')], now)[0].count, 3);
});
test('employee cannot edit settings or create invitations even with an administrator JWT claim', async t => {
  t.mock.method(User, 'findById', async () => ({ ...user, role: 'Employee' }));
  assert.equal((await request('settings', {}, true, 'PUT')).status, 403);
  assert.equal((await request('invites', { email: 'x@example.test' })).status, 403);
});
test('invitation role escalation is rejected before any token claim', async () => {
  const result = await request('invites/accept', { token: 'a'.repeat(64), username: 'Verifier', password: 'Synthetic_Only123!', role: 'Administrator' }, false);
  assert.equal(result.status, 400);
});
test('invitation is consumed once and creates only its stored role after audit', async t => {
  let available = true, activated = false;
  t.mock.method(Invite, 'findOneAndUpdate', async () => { if (!available) return null; available = false; return { _id: user._id, email: 'invited@example.test', role: 'Analyst' }; });
  t.mock.method(User, 'hashPassword', async () => 'hashed');
  t.mock.method(User, 'create', async data => { assert.equal(data.isActive, false); assert.equal(data.role, 'Analyst'); return { ...data, _id: user._id }; });
  t.mock.method(Invite, 'updateOne', async () => ({}));
  t.mock.method(Audit, 'logEvent', async () => ({}));
  t.mock.method(User, 'updateOne', async () => { activated = true; });
  const body = { token: 'a'.repeat(64), username: 'Verifier', password: 'Synthetic_Only123!' };
  const results = await Promise.all([request('invites/accept', body, false), request('invites/accept', body, false)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 400]); assert.equal(activated, true);
});
test('failed invitation audit never activates the account', async t => {
  t.mock.method(Invite, 'findOneAndUpdate', async () => ({ _id: user._id, email: 'invited@example.test', role: 'Employee' }));
  t.mock.method(User, 'hashPassword', async () => 'hashed'); t.mock.method(User, 'create', async data => ({ ...data, _id: user._id }));
  t.mock.method(Invite, 'updateOne', async () => ({})); t.mock.method(Audit, 'logEvent', async () => { throw new Error('unavailable'); });
  const activate = t.mock.method(User, 'updateOne', async () => ({}));
  assert.equal((await request('invites/accept', { token: 'b'.repeat(64), username: 'Verifier', password: 'Synthetic_Only123!' }, false)).status, 503);
  assert.equal(activate.mock.callCount(), 0);
});
test('retention bounds, domain overlap and audit outage stop settings mutations', async t => {
  t.mock.method(User, 'findById', async () => user);
  const write = t.mock.method(Governance, 'findOneAndUpdate', async () => ({}));
  const body = { browserEnabled: true, approvedDomains: ['chatgpt.com'], blockedDomains: ['example.test'], activityRetentionDays: 90, tokenRetentionHours: 24 };
  for (const extra of [{ activityRetentionDays: 0 }, { tokenRetentionHours: 169 }, { blockedDomains: ['sub.chatgpt.com'] }]) assert.equal((await request('settings', { ...body, ...extra }, true, 'PUT')).status, 400);
  t.mock.method(Audit, 'logEvent', async () => { throw new Error('unavailable'); });
  assert.equal((await request('settings', body, true, 'PUT')).status, 503); assert.equal(write.mock.callCount(), 0);
});
