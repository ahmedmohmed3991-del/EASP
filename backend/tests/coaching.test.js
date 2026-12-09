// Interactive coaching and recorded justification: the platform explains a decision it already made,
// and the person's own words are appended to the audit chain when they choose to continue.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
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
const coaching = require('../src/services/coaching');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const employee = { _id: '507f1f77bcf86cd799439051', username: 'employee', email: 'e@example.test', role: 'Employee', isActive: true, mfaEnabled: false, authVersion: 0 };
const analyst = { ...employee, _id: '507f1f77bcf86cd799439052', username: 'analyst', role: 'Analyst' };
const token = user => jwt.sign({ userId: user._id, authVersion: user.authVersion }, env.JWT_SECRET);
async function call(route, body, user, method = 'POST') {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
    headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { code: response.status, body: await response.json() };
}

test('the coaching names what was found and what to do about it', () => {
  const blocked = coaching.plan({ decision: 'BLOCK', reasons: ['Registered confidential content.'],
    entityTypes: ['EGYPT_NATIONAL_ID'], confidentialSources: [{ name: 'Q4 payroll', coverage: 0.35 }] });
  assert.equal(blocked.requiresJustification, true);
  assert.match(blocked.why.join(' '), /Q4 payroll \(35% of it\)/);
  assert.match(blocked.why.join(' '), /EGYPT_NATIONAL_ID/);
  assert.ok(blocked.whatToDo.length >= 2 && blocked.safer.length >= 1);
  assert.match(blocked.justificationPrompt, /why this message/);

  const redacted = coaching.plan({ decision: 'REDACT', reasons: ['1 personal value.'] });
  assert.equal(redacted.requiresJustification, false);
  assert.match(redacted.whatToDo.join(' '), /replaced values/);

  const escalated = coaching.plan({ decision: 'ESCALATE' });
  assert.equal(escalated.requiresJustification, true);
  assert.match(escalated.whatToDo.join(' '), /reviewer/);

  const allowed = coaching.plan({ decision: 'ALLOW' });
  assert.equal(allowed.requiresJustification, false);
  assert.equal(allowed.justificationPrompt, null);
  assert.match(allowed.whatToDo.join(' '), /Nothing was found/);
});

test('a justification has to be a real sentence', () => {
  assert.throws(() => coaching.validateJustification(42), /as text/);
  assert.throws(() => coaching.validateJustification('too short'), /at least 20 characters/);
  assert.throws(() => coaching.validateJustification('x'.repeat(1001)), /under 1000 characters/);
  assert.equal(coaching.validateJustification('  The client needs this to open the account.  '), 'The client needs this to open the account.');
});

test('a justification is appended to the audit chain with its digest', async t => {
  const entries = [];
  t.mock.method(ExposureEvent, 'create', async value => value);
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));
  t.mock.method(User, 'findById', async id => (String(id) === analyst._id ? analyst : employee));
  t.mock.method(Audit, 'logEvent', async entry => { entries.push(entry); return { _id: 'audit-77', hash: 'chain-hash', timestamp: new Date('2026-12-09T09:20:00Z') }; });

  const text = 'The client needs this message to open the account today.';
  const recorded = await call('/api/v1/coaching/justifications', { submissionType: 'OUTBOUND_EMAIL',
    submissionId: 'sub-123', decision: 'BLOCK', justification: text }, employee);
  assert.equal(recorded.code, 201);
  assert.equal(recorded.body.data.id, 'audit-77');
  assert.equal(recorded.body.data.hash, 'chain-hash');
  assert.equal(recorded.body.data.justificationSha256, createHash('sha256').update(text).digest('hex'));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].eventType, 'COACHING_JUSTIFICATION');
  assert.equal(entries[0].actionTaken, 'BLOCK');
  assert.equal(entries[0].details.justification, text);
  assert.equal(entries[0].details.justificationLength, text.length);
  assert.equal(entries[0].details.submissionId, 'sub-123');

  const short = await call('/api/v1/coaching/justifications', { submissionId: 'sub-123', decision: 'BLOCK', justification: 'no' }, employee);
  assert.equal(short.code, 400);
  const noId = await call('/api/v1/coaching/justifications', { decision: 'BLOCK', justification: text }, employee);
  assert.equal(noId.code, 400);
  const allowed = await call('/api/v1/coaching/justifications', { submissionId: 'sub-123', decision: 'ALLOW', justification: text }, employee);
  assert.equal(allowed.code, 400);
});

test('the plan endpoint answers for each decision and rejects nonsense', async t => {
  t.mock.method(ExposureEvent, 'create', async value => value);
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));
  t.mock.method(User, 'findById', async () => employee);
  const plan = await call('/api/v1/coaching/plan', { decision: 'REDACT', reasons: ['1 personal value.'], channel: 'email' }, employee);
  assert.equal(plan.code, 200);
  assert.equal(plan.body.data.decision, 'REDACT');
  assert.equal(plan.body.data.channel, 'email');
  assert.equal((await call('/api/v1/coaching/plan', { decision: 'MAYBE' }, employee)).code, 400);
  assert.equal((await call('/api/v1/coaching/plan', { decision: 'BLOCK', extra: 1 }, employee)).code, 400);
});

test('a reviewer can read the justifications recorded for one submission', async t => {
  t.mock.method(ExposureEvent, 'create', async value => value);
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));
  t.mock.method(User, 'findById', async () => analyst);
  const rows = [{ _id: 'audit-77', actionTaken: 'BLOCK', username: 'employee', timestamp: new Date('2026-12-09T09:20:00Z'),
    hash: 'chain-hash', details: { submissionId: 'sub-123', submissionType: 'OUTBOUND_EMAIL', decision: 'BLOCK',
      justificationLength: 12, justificationSha256: 'abc', justification: 'The client needs it.' } }];
  t.mock.method(Audit, 'find', () => ({ sort: () => ({ limit: async () => rows }) }));
  const listed = await call('/api/v1/coaching/justifications/sub-123', undefined, analyst, 'GET');
  assert.equal(listed.code, 200);
  assert.equal(listed.body.data[0].justification, 'The client needs it.');
  assert.equal(listed.body.data[0].hash, 'chain-hash');
});

test('a blocked outbound message comes back with coaching and records the justification', async t => {
  t.mock.method(ExposureEvent, 'create', async value => value);
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));
  t.mock.method(User, 'findById', async () => employee);
  t.mock.method(Submission, 'create', async value => value);
  t.mock.method(policyEngine, 'evaluatePolicy', async () => ({ action: 'ALLOW', policyName: 'Baseline' }));
  t.mock.method(confidential, 'inspect', async text => (/reconciliation/.test(text)
    ? [{ ruleName: 'Q4 payroll', kind: 'DOCUMENT', coverage: 0.35 }] : []));
  t.mock.method(ai, 'scanDlp', async text => ({ success: true, data: { sensitivity_score: 0.4, has_sensitive_data: true,
    redacted_text: text, entities: [], mappings: [] } }));
  const logged = [];
  t.mock.method(Audit, 'logEvent', async entry => { logged.push(entry); return { _id: 'audit-88', hash: 'chain-2', timestamp: new Date('2026-12-09T09:30:00Z') }; });

  const blocked = await call('/api/v1/outbound-email/submissions', { to: 'client@example.com', subject: 'numbers',
    body: 'The finance team holds the reconciliation sheet.', justification: 'The client asked for the reconciliation sheet directly.' }, employee);
  assert.equal(blocked.code, 201);
  assert.equal(blocked.body.data.decision, 'BLOCK');
  assert.equal(blocked.body.data.coaching.requiresJustification, true);
  assert.match(blocked.body.data.coaching.why.join(' '), /Q4 payroll/);
  assert.equal(blocked.body.data.justification.id, 'audit-88');
  const recorded = logged.find(entry => entry.eventType === 'COACHING_JUSTIFICATION');
  assert.ok(recorded, 'the justification went into the audit chain');
  assert.equal(recorded.details.submissionId, blocked.body.data.receipt.submissionId);

  const clean = await call('/api/v1/outbound-email/submissions', { to: 'client@example.com', subject: 'hello',
    body: 'Lunch at one.', justification: 'There is nothing sensitive here at all.' }, employee);
  assert.equal(clean.code, 400, 'a clean message has nothing to justify');
});

test('the audit model accepts the new event types', () => {
  for (const eventType of ['OUTBOUND_EMAIL', 'COACHING_JUSTIFICATION', 'SENSITIVE_ACTION']) {
    const entry = new Audit({ eventType, username: 'employee', actionTaken: 'BLOCK', details: {}, hash: 'h', previousHash: 'p' });
    assert.equal(entry.validateSync(), undefined, `${eventType} must be a valid audit event type`);
  }
  const bogus = new Audit({ eventType: 'NOT_A_REAL_EVENT', username: 'employee', actionTaken: 'BLOCK', details: {}, hash: 'h', previousHash: 'p' });
  assert.ok(bogus.validateSync(), 'an unknown event type is still refused');
});
