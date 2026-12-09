// Cumulative exposure across channels: each act passes on its own, the run of them does not.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const env = require('../src/config/env');
const app = require('../src/server');
const User = require('../src/models/User');
const ExposureEvent = require('../src/models/ExposureEvent');
const exposure = require('../src/services/exposure');

const server = app.listen(0, '127.0.0.1');
after(() => server.close());
const employee = { _id: '507f1f77bcf86cd799439061', username: 'employee', email: 'e@example.test', role: 'Employee', isActive: true, mfaEnabled: false, authVersion: 0 };
const analyst = { ...employee, _id: '507f1f77bcf86cd799439062', username: 'analyst', role: 'Analyst' };
const token = user => jwt.sign({ userId: user._id, authVersion: user.authVersion }, env.JWT_SECRET);
async function call(route, body, user, method = 'POST') {
  if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
    headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { code: response.status, body: await response.json() };
}

const at = minutesAgo => new Date(Date.parse('2026-12-09T09:00:00Z') - minutesAgo * 60000);

test('one small act is normal and the run of them is not', () => {
  const now = new Date('2026-12-09T09:00:00Z');
  const single = exposure.assess([{ channel: 'COPILOT_PASTE', entityCount: 3, entityTypes: ['EMAIL'], weight: 2.4,
    sensitivityScore: 0.2, occurredAt: at(5) }], { now });
  assert.equal(single.exceeded, false);
  assert.equal(single.level, 'NORMAL');
  assert.equal(single.entityCount, 3);

  const drip = exposure.assess([
    { channel: 'COPILOT_PASTE', entityCount: 8, entityTypes: ['EMAIL'], weight: 6.4, sensitivityScore: 0.3, occurredAt: at(40) },
    { channel: 'DOCUMENT_DOWNLOAD', entityCount: 9, entityTypes: ['NATIONAL_ID'], weight: 10.8, sensitivityScore: 0.5, occurredAt: at(20) },
    { channel: 'SCREEN_CAPTURE', entityCount: 9, entityTypes: ['EMAIL'], weight: 5.4, sensitivityScore: 0.4, occurredAt: at(2) }
  ], { now });
  assert.equal(drip.exceeded, true);
  assert.equal(drip.level, 'DRIP');
  assert.equal(drip.entityCount, 26);
  assert.deepEqual(Object.keys(drip.byChannel).sort(), ['COPILOT_PASTE', 'DOCUMENT_DOWNLOAD', 'SCREEN_CAPTURE']);
  assert.match(drip.reasons.join(' '), /26 entities left over 3 channel\(s\) in 60 minutes, threshold 25/);
  assert.match(drip.reasons.join(' '), /spread across/);
});

test('the window is a window: what fell out of it stops counting', () => {
  const now = new Date('2026-12-09T09:00:00Z');
  const stale = exposure.assess([{ channel: 'OUTBOUND_EMAIL', entityCount: 30, weight: 30, sensitivityScore: 0.1, occurredAt: at(90) }], { now });
  assert.equal(stale.eventCount, 0);
  assert.equal(stale.exceeded, false);
  const inside = exposure.assess([{ channel: 'OUTBOUND_EMAIL', entityCount: 30, weight: 30, sensitivityScore: 0.1, occurredAt: at(59) }], { now });
  assert.equal(inside.eventCount, 1);
  assert.equal(inside.exceeded, true);
});

test('sensitivity alone can cross the line without a big entity count', () => {
  const now = new Date('2026-12-09T09:00:00Z');
  const sensitive = exposure.assess([
    { channel: 'OUTBOUND_EMAIL', entityCount: 1, weight: 1, sensitivityScore: 0.8, occurredAt: at(30) },
    { channel: 'LOCAL_AGENT', entityCount: 1, weight: 1, sensitivityScore: 0.8, occurredAt: at(10) }
  ], { now });
  assert.equal(sensitive.entityCount, 2);
  assert.equal(sensitive.exceeded, true);
  assert.match(sensitive.reasons.join(' '), /accumulated sensitivity 1\.6 crossed 1\.5/);
});

test('heavier channels count for more', () => {
  assert.equal(exposure.weightFor('DOCUMENT_DOWNLOAD', 10), 12);
  assert.equal(exposure.weightFor('SCREEN_CAPTURE', 10), 6);
  assert.throws(() => exposure.weightFor('CARRIER_PIGEON', 1), /Unknown channel/);
});

test('recording an act answers with the running total', async t => {
  t.mock.method(User, 'findById', async () => employee);
  const created = [];
  t.mock.method(ExposureEvent, 'create', async value => { created.push(value); return value; });
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => created.map(row => ({ ...row, occurredAt: new Date() })) }));

  const first = await call('/api/v1/exposure/events', { channel: 'COPILOT_PASTE', entityCount: 5, entityTypes: ['EMAIL'] }, employee);
  assert.equal(first.code, 201);
  assert.equal(first.body.data.entityCount, 5);
  assert.equal(first.body.data.exceeded, false);

  const second = await call('/api/v1/exposure/events', { channel: 'DOCUMENT_DOWNLOAD', entityCount: 21, entityTypes: ['NATIONAL_ID'] }, employee);
  assert.equal(second.code, 201);
  assert.equal(second.body.data.entityCount, 26);
  assert.equal(second.body.data.exceeded, true);
  assert.equal(created[0].weight, 4);
  assert.equal(created[1].weight, 25.2);

  const bogus = await call('/api/v1/exposure/events', { channel: 'CARRIER_PIGEON', entityCount: 1 }, employee);
  assert.equal(bogus.code, 400);
});

test('the cumulative view is for reviewers, the recorded act is the user own', async t => {
  t.mock.method(User, 'findById', async id => (id === analyst._id ? analyst : employee));
  t.mock.method(ExposureEvent, 'find', () => ({ lean: async () => [] }));

  const denied = await call(`/api/v1/exposure/ledger/${employee._id}`, undefined, employee, 'GET');
  assert.equal(denied.code, 403);
  const allowed = await call(`/api/v1/exposure/ledger/${employee._id}`, undefined, analyst, 'GET');
  assert.equal(allowed.code, 200);
  assert.equal(allowed.body.data.level, 'NORMAL');
});
