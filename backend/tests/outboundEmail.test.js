// Outbound email DLP through a controlled local submission gateway.
// The gateway inspects a message the sender submits; it does not read a mailbox or intercept mail.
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
const outbound = require('../src/services/outboundEmail');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const employee = { _id: '507f1f77bcf86cd799439041', username: 'employee', email: 'e@example.test', role: 'Employee', isActive: true, mfaEnabled: false, authVersion: 0 };
const token = user => jwt.sign({ userId: user._id, authVersion: user.authVersion }, env.JWT_SECRET);
async function call(route, body, user, method = 'POST') {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
    headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { code: response.status, body: await response.json() };
}

test('a submission is validated before anything is inspected', () => {
  assert.throws(() => outbound.validate({ subject: 'hi', body: 'text' }), /at least one recipient/);
  assert.throws(() => outbound.validate({ to: 'not-an-address', subject: 'hi', body: 'text' }), /not a valid email address/);
  assert.throws(() => outbound.validate({ to: 'a@b.co', subject: 'hi', body: '   ' }), /Add the message body/);
  assert.throws(() => outbound.validate({ to: 'a@b.co', subject: 'hi', body: 'text', bcc: 'x@y.co' }), /Unsupported field/);
  assert.throws(() => outbound.validate({ to: Array.from({ length: 21 }, (_, i) => `a${i}@b.co`), subject: 's', body: 'b' }), /at most 20/);
  const ok = outbound.validate({ to: 'a@b.co, c@d.co', subject: 'Quarterly numbers', body: 'Attached.' });
  assert.deepEqual(ok.to, ['a@b.co', 'c@d.co']);
  assert.deepEqual(ok.cc, []);
});

test('the decision follows the content, and only the receipt is kept', () => {
  const clean = outbound.assess({ entities: [], confidentialHits: [] });
  assert.equal(clean.action, 'ALLOW');
  assert.match(clean.reasons.join(' '), /No sensitive or confidential content/);

  const personal = outbound.assess({ entities: [{ entity_type: 'EGYPT_NATIONAL_ID', category: 'PII' }] });
  assert.equal(personal.action, 'REDACT');

  const credential = outbound.assess({ entities: [{ entity_type: 'PASSWORD_ASSIGNMENT', category: 'CREDENTIAL' }] });
  assert.equal(credential.action, 'BLOCK');

  const copied = outbound.assess({ confidentialHits: [{ ruleName: 'Q4 payroll', coverage: 0.4 }] });
  assert.equal(copied.action, 'BLOCK');
  assert.match(copied.reasons.join(' '), /Q4 payroll/);

  const floored = outbound.assess({ entities: [], confidentialHits: [], floor: 'ESCALATE' });
  assert.equal(floored.action, 'ESCALATE', 'the classification floor may tighten the result');

  const receipt = outbound.receipt({ submissionId: 'sub-1', user: { username: 'employee' }, recipients: ['a@b.co'],
    cc: [], decision: clean, entities: [], confidentialHits: [], sensitivityScore: 0, policyName: 'Baseline',
    bodyHash: 'hash-body', subjectHash: 'hash-subject' });
  assert.equal(receipt.interception, 'NONE');
  assert.equal(receipt.mode, 'LOCAL_SUBMISSION');
  assert.match(receipt.statement, /Mailboxes are not read/);
  assert.deepEqual(receipt.recipientDomains, ['b.co']);
  assert.equal(receipt.entityCount, 0);
});

test('the gateway inspects a submitted message and never claims to see a mailbox', async t => {
  t.mock.method(ExposureEvent, 'create', async value => value);
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));
  t.mock.method(User, 'findById', async () => employee);
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-1' }));
  t.mock.method(Submission, 'create', async value => value);
  t.mock.method(policyEngine, 'evaluatePolicy', async () => ({ action: 'ALLOW', policyName: 'Baseline' }));

  const about = await call('/api/v1/outbound-email', undefined, employee, 'GET');
  assert.equal(about.code, 200);
  assert.equal(about.body.data.interception, 'NONE');
  assert.match(about.body.data.statement, /No mailbox is connected/);

  t.mock.method(confidential, 'inspect', async () => []);
  t.mock.method(ai, 'scanDlp', async text => ({ success: true, data: { sensitivity_score: 0.5, has_sensitive_data: true,
    redacted_text: text.replace('29901011234567', '<REDACTED_EGYPT_NATIONAL_ID>'),
    entities: [{ entity_type: 'EGYPT_NATIONAL_ID', category: 'PII', start: 0, end: 14 }], mappings: [] } }));

  const withId = await call('/api/v1/outbound-email/submissions', { to: 'client@example.com', subject: 'Invoice',
    body: 'National ID 29901011234567 for the file.' }, employee);
  assert.equal(withId.code, 201);
  assert.equal(withId.body.data.decision, 'REDACT');
  assert.match(withId.body.data.redactedBody, /REDACTED_EGYPT_NATIONAL_ID/);
  assert.equal(withId.body.data.receipt.interception, 'NONE');
  assert.deepEqual(withId.body.data.receipt.entityTypes, ['EGYPT_NATIONAL_ID']);
  assert.equal(withId.body.data.receipt.recipientDomains[0], 'example.com');

  t.mock.method(confidential, 'inspect', async () => [{ ruleName: 'Q4 payroll', kind: 'DOCUMENT', coverage: 0.35 }]);
  const copied = await call('/api/v1/outbound-email/submissions', { to: 'friend@example.net', subject: 'fyi',
    body: 'The finance team holds the reconciliation sheet.' }, employee);
  assert.equal(copied.code, 201);
  assert.equal(copied.body.data.decision, 'BLOCK');
  assert.equal(copied.body.data.redactedBody, null, 'a blocked message is not handed back');
  assert.match(copied.body.data.reasons.join(' '), /Q4 payroll/);
  assert.deepEqual(copied.body.data.receipt.confidentialSources, [{ name: 'Q4 payroll', coverage: 0.35 }]);

  const invalid = await call('/api/v1/outbound-email/submissions', { subject: 'no recipient', body: 'text' }, employee);
  assert.equal(invalid.code, 400);

  t.mock.method(ai, 'scanDlp', async () => ({ success: false, failure: 'UNAVAILABLE' }));
  const unavailable = await call('/api/v1/outbound-email/submissions', { to: 'a@b.co', subject: 's', body: 'text' }, employee);
  assert.equal(unavailable.code, 503, 'nothing is released when the inspection service is down');
});
