// The drip ledger as signal on the outbound gateway: the per-message decision stays what item 7
// made it, the receipt says whether this message is part of a run, and a run raises a clean
// message to review instead of letting it through.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const app = require('../src/server');
const User = require('../src/models/User');
const Audit = require('../src/models/AuditLog');
const Submission = require('../src/models/OutboundSubmission');
const ExposureEvent = require('../src/models/ExposureEvent');
const ai = require('../src/services/aiServiceClient');
const confidential = require('../src/services/confidentialDetection');
const policyEngine = require('../src/services/policyEngine');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const employee = { _id: '507f1f77bcf86cd799439071', username: 'employee', email: 'e@example.test', role: 'Employee', isActive: true, mfaEnabled: false, authVersion: 0 };
const token = jwt.sign({ userId: employee._id, authVersion: 0 }, env.JWT_SECRET);
async function call(body) {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/outbound-email/submissions`, { method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { code: response.status, body: await response.json() };
}
function wire(t, priorEvents) {
  t.mock.method(User, 'findById', async () => employee);
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-9', hash: 'chain-9', timestamp: new Date() }));
  t.mock.method(Submission, 'create', async value => value);
  t.mock.method(policyEngine, 'evaluatePolicy', async () => ({ action: 'ALLOW', policyName: 'Baseline' }));
  t.mock.method(confidential, 'inspect', async () => []);
  t.mock.method(ai, 'scanDlp', async text => ({ success: true, data: { sensitivity_score: 0.2, has_sensitive_data: false,
    redacted_text: text, entities: [], mappings: [] } }));
  const created = [];
  t.mock.method(ExposureEvent, 'create', async value => { created.push(value); return value; });
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => priorEvents }));
  return created;
}

test('a clean message still passes, and the receipt says what the run looks like', async t => {
  const created = wire(t, []);
  const result = await call({ to: 'client@example.com', subject: 'hello', body: 'Lunch at one.' });
  assert.equal(result.code, 201);
  assert.equal(result.body.data.decision, 'ALLOW', 'the per-message decision is item 7\'s, unchanged');
  assert.equal(result.body.data.exposure.level, 'NORMAL');
  assert.equal(result.body.data.exposure.exceeded, false);
  assert.equal(result.body.data.receipt.exposure.level, 'NORMAL');
  assert.equal(created.length, 1, 'the submission went into the ledger');
  assert.equal(created[0].channel, 'OUTBOUND_EMAIL');
});

test('a run of small acts raises a clean message to review, with the arithmetic on the receipt', async t => {
  const now = new Date();
  wire(t, [
    { channel: 'COPILOT_PASTE', entityCount: 9, entityTypes: ['EMAIL'], weight: 7.2, sensitivityScore: 0.3, occurredAt: new Date(now - 20 * 60000) },
    { channel: 'SCREEN_CAPTURE', entityCount: 9, entityTypes: ['EMAIL'], weight: 5.4, sensitivityScore: 0.3, occurredAt: new Date(now - 10 * 60000) },
    { channel: 'DOCUMENT_DOWNLOAD', entityCount: 8, entityTypes: ['NATIONAL_ID'], weight: 9.6, sensitivityScore: 0.3, occurredAt: new Date(now - 5 * 60000) }
  ]);
  const result = await call({ to: 'client@example.com', subject: 'hello', body: 'Lunch at one.' });
  assert.equal(result.code, 201);
  assert.equal(result.body.data.decision, 'ESCALATE');
  assert.match(result.body.data.reasons.join(' '), /Cumulative exposure in the last 60 minutes: 26 entities/);
  assert.equal(result.body.data.exposure.exceeded, true);
  assert.equal(result.body.data.exposure.level, 'DRIP');
  assert.equal(result.body.data.receipt.decision.action, 'ESCALATE');
  assert.equal(result.body.data.receipt.decision.dripEscalated, true);
});

test('a ledger that cannot be read leaves the message judged on its own', async t => {
  t.mock.method(User, 'findById', async () => employee);
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-9', hash: 'chain-9', timestamp: new Date() }));
  t.mock.method(Submission, 'create', async value => value);
  t.mock.method(policyEngine, 'evaluatePolicy', async () => ({ action: 'ALLOW', policyName: 'Baseline' }));
  t.mock.method(confidential, 'inspect', async () => []);
  t.mock.method(ai, 'scanDlp', async text => ({ success: true, data: { sensitivity_score: 0.2, has_sensitive_data: false,
    redacted_text: text, entities: [], mappings: [] } }));
  t.mock.method(ExposureEvent, 'create', async () => { throw new Error('database is down'); });

  const result = await call({ to: 'client@example.com', subject: 'hello', body: 'Lunch at one.' });
  assert.equal(result.code, 201);
  assert.equal(result.body.data.decision, 'ALLOW');
  assert.equal(result.body.data.exposure.available, false);
  assert.match(result.body.data.exposure.reason, /judged on its own/);
});
