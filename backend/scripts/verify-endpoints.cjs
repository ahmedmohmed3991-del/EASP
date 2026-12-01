// Explicitly synthetic local integration checks. Credentials never printed.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.gateway'), quiet: true });
const origin = process.argv[2] || 'http://localhost:3080';
assert.ok(['http://localhost:3080', 'http://localhost:3081'].includes(origin));
async function api(route, token, body, method = 'POST') {
  const response = await fetch(origin + '/api/v1/' + route, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { code: response.status, body: await response.json() };
}
async function login(role) {
  const result = await api('auth/login', null, { email: role + '@easp.local', password: process.env['GATEWAY_' + role.toUpperCase() + '_PASSWORD'] });
  assert.equal(result.code, 200); return result.body.token;
}
async function upload(token, scanId, text) {
  const form = new FormData(); form.append('scanId', scanId); form.append('fileRef', 'a'.repeat(64)); form.append('file', new Blob([text]), 'synthetic-private-name.txt');
  const response = await fetch(origin + '/api/v1/endpoints/scan', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
  return { code: response.status, body: await response.json() };
}
async function waitScans(admin, id, predicate) {
  for (let i = 0; i < 20; i++) {
    const result = await api('endpoints/scans?deviceId=' + id, admin, null, 'GET'); assert.equal(result.code, 200);
    if (predicate(result.body.data)) return result.body.data;
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  throw new Error('Agent scan deadline exceeded');
}
async function main() {
  const admin = await login('admin'), employee = await login('employee'), analyst = await login('analyst');
  const listed = await api('endpoints/devices', admin, null, 'GET'); assert.equal(listed.code, 200);
  const demo = listed.body.data.find(d => d.name === `Windows demo agent (${new URL(origin).port})`);
  assert.ok(demo); assert.equal(demo.state, 'ONLINE');
  let scans = await waitScans(admin, demo._id, rows => rows.filter(r => r.status === 'COMPLETED').length >= 5);
  for (const type of ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL']) assert.ok(scans.some(s => s.classification === type));
  const serialized = JSON.stringify({ devices: listed.body.data, scans });
  for (const forbidden of ['customer@example.com', 'Synthetic_AgentOnly123!', 'public-demo.txt', 'credentialHash', 'contentFingerprint', 'tokenProtected']) assert.ok(!serialized.includes(forbidden));
  assert.equal((await api('endpoints/devices', employee, null, 'GET')).code, 403);
  assert.equal((await api('endpoints/quality', employee, null, 'GET')).code, 403);
  assert.equal((await api('endpoints/devices', analyst, { name: 'Unauthorized enrollment' })).code, 403);
  const quality = await api('endpoints/quality', analyst, null, 'GET'); assert.equal(quality.body.data.true_positives, 23); assert.equal(quality.body.data.missed_entities, 1);
  assert.equal((await api('endpoints/classification', admin, { PUBLIC: 'ALLOW', INTERNAL: 'REDACT', CONFIDENTIAL: 'ALLOW' }, 'PUT')).code, 400);
  const beforeIds = new Set(scans.map(s => s._id));
  const filename = path.resolve(__dirname, `../../.gateway-runtime/monitored-demo-${new URL(origin).port}/public-demo.txt`);
  const changed = 'Synthetic public demo update ' + randomUUID() + '\nContact customer@example.com for this demo.';
  await fs.writeFile(filename, changed);
  scans = await waitScans(admin, demo._id, rows => rows.some(s => !beforeIds.has(s._id) && s.classification === 'INTERNAL' && s.status === 'COMPLETED'));
  assert.equal(await fs.readFile(filename, 'utf8'), changed);
  const caseScan = scans.find(s => s.classification === 'CONFIDENTIAL' && s.incidentId);
  assert.ok(caseScan);
  assert.equal((await api('incidents/' + caseScan.incidentId + '/timeline', employee, null, 'GET')).code, 403);
  assert.equal((await api('incidents/' + caseScan.incidentId, analyst, { status: 'INVESTIGATING', assignToMe: true }, 'PATCH')).code, 200);
  const timeline = await api('incidents/' + caseScan.incidentId + '/timeline', analyst, null, 'GET'); assert.equal(timeline.code, 200);
  for (const kind of ['CASE', 'REQUEST', 'TRIAGE']) assert.ok(timeline.body.data.events.some(e => e.kind === kind));
  assert.ok(timeline.body.data.related.length >= 4); assert.ok(!JSON.stringify(timeline.body).includes('Synthetic_AgentOnly123!'));
  const enroll = await api('endpoints/devices', admin, { name: 'Synthetic revoked verification device' }); assert.equal(enroll.code, 201);
  const claimBody = { deviceId: enroll.body.data.device._id, enrollmentToken: enroll.body.data.enrollmentToken };
  const claim = await api('endpoints/claim', null, claimBody); assert.equal(claim.code, 201);
  const credential = claim.body.data.credential;
  try {
    assert.equal((await api('endpoints/claim', null, claimBody)).code, 400);
    assert.equal((await api('endpoints/devices', credential, null, 'GET')).code, 401);
    assert.equal((await api('endpoints/heartbeat', credential, { health: 'READY', monitoredFiles: 1 })).code, 200);
    const id = randomUUID(), text = 'CONFIDENTIAL\nSynthetic enrollment verification only.';
    const first = await upload(credential, id, text); assert.equal(first.code, 200); assert.equal(first.body.data.action, 'BLOCK');
    const second = await upload(credential, id, text); assert.equal(second.code, 200); assert.equal(first.body.data._id, second.body.data._id);
    assert.equal(second.body.data.contentFingerprint, undefined); assert.equal((await upload(credential, id, text + ' changed')).code, 409);
    const devices = await api('endpoints/devices', admin, null, 'GET'); assert.equal(devices.body.data.find(d => d._id === claimBody.deviceId).scanCount, 1);
  } finally { assert.equal((await api('endpoints/devices/' + claimBody.deviceId + '/revoke', admin, {})).code, 200); }
  assert.equal((await api('endpoints/heartbeat', credential, { health: 'READY', monitoredFiles: 1 })).code, 401);
  assert.equal((await upload(credential, randomUUID(), 'Synthetic public text')).code, 401);
  const audit = await api('audit-logs/verify', admin, null, 'GET'); assert.equal(audit.code, 200); assert.ok(audit.body.data?.valid ?? audit.body.valid);
  console.log(JSON.stringify({ origin, passed: true, checks: ['agent heartbeat', 'five automatic scans', 'classification coverage', 'metadata-only API', 'role restrictions', 'measured quality report', 'policy downgrade denied', 'changed file rescanned without modification', 'incident request and triage timeline', 'same-device correlation', 'one-use enrollment', 'device credential isolation', 'idempotent scan replay', 'changed-content replay denied', 'revocation enforced', 'audit chain'] }));
}
main().catch(error => { console.error('Endpoint verification failed:', error.message); process.exitCode = 1; });
