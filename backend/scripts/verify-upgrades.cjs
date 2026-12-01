const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.gateway'), quiet: true });
const origin = process.argv[2] || 'http://localhost:3080';
async function api(route, token, body, method = 'POST') {
  const response = await fetch(origin + '/api/v1/' + route, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { code: response.status, body: await response.json() };
}
async function login(role) { const result = await api('auth/login', null, { email: `${role}@easp.local`, password: process.env[`GATEWAY_${role.toUpperCase()}_PASSWORD`] }); assert.equal(result.code, 200); return result.body.token; }
async function upload(token, bytes, name) {
  const form = new FormData(); form.append('file', new Blob([bytes]), name);
  const response = await fetch(origin + '/api/v1/gateway/documents/scan', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
  assert.equal(response.status, 200); return (await response.json()).data;
}
async function main() {
  const admin = await login('admin'), employee = await login('employee'), analyst = await login('analyst');
  const sample = 'أحمد محمد يسكن في ١٢ شارع النصر، القاهرة.';
  const draft = { name: `Verification ${Date.now()}`, source: 'DOCUMENT', action: 'BLOCK', priority: 0, isActive: true, requireDlpRedaction: true };
  const sim = await api('policies/simulate', admin, { text: sample, source: 'DOCUMENT', draft });
  assert.equal(sim.code, 200); assert.equal(sim.body.data.action, 'BLOCK'); assert.equal(sim.body.data.forwarded, false); assert.equal(sim.body.data.persisted, false);
  assert.equal((await api('policies', employee, { ...draft, isActive: false })).code, 403);
  const saved = await api('policies', admin, { ...draft, isActive: false }); assert.equal(saved.code, 201);
  assert.equal((await api('policies/' + saved.body.data._id, admin, { ...draft, isActive: false }, 'PUT')).code, 200);
  const ner = await upload(employee, sample, 'arabic.txt'); assert.equal(ner.action, 'REDACT');
  assert.ok(['ARABIC_PERSON_NAME', 'ARABIC_ADDRESS', 'ARABIC_LOCATION'].every(type => ner.entityTypes.includes(type))); assert.ok(!ner.protectedPrompt.includes('أحمد محمد'));
  const ocr = await upload(employee, fs.readFileSync(path.resolve(__dirname, '../../frontend/public/demo-ocr.png')), 'ocr.png');
  assert.equal(ocr.extractionMethod, 'ocr'); assert.equal(ocr.action, 'REDACT'); assert.ok(!ocr.protectedPrompt.includes('customer@example.com')); assert.ok(ocr.regions.some(r => r.entityTypes.includes('EMAIL_ADDRESS')));
  const email = `verification-${Date.now()}@example.test`, password = 'Synthetic_InvitationOnly123!';
  const invite = await api('governance/invites', admin, { email, role: 'Employee' }); assert.equal(invite.code, 201);
  const acceptBody = { token: invite.body.data.token, username: `Verification-${Date.now()}`, password };
  assert.equal((await api('governance/invites/accept', null, acceptBody)).code, 201);
  assert.equal((await api('governance/invites/accept', null, acceptBody)).code, 400);
  const invited = await api('auth/login', null, { email, password }); assert.equal(invited.code, 200);
  for (let i = 0; i < 3; i++) {
    const blocked = await api('gateway/chat', invited.body.token, { message: 'password=Synthetic_RepeatedOnly123!' });
    assert.equal(blocked.code, 200); assert.equal(blocked.body.data.action, 'BLOCK');
  }
  const alerts = await api('governance/alerts', analyst, null, 'GET'); assert.equal(alerts.code, 200);
  assert.ok(alerts.body.data.alerts.some(a => a.count >= 3));
  const old = await api('governance/settings', admin, null, 'GET');
  const fields = ['browserEnabled', 'approvedDomains', 'blockedDomains', 'activityRetentionDays', 'tokenRetentionHours'];
  const settings = Object.fromEntries(fields.map(k => [k, old.body.data[k]]));
  assert.equal((await api('governance/settings', admin, settings, 'PUT')).code, 200);
  const browser = await api('governance/browser', employee, null, 'GET'); assert.equal(browser.code, 200);
  const audit = await api('audit-logs/verify', analyst, null, 'GET'); assert.equal(audit.body.data.valid, true);
  // Disable only this run's disposable account. Keep its audit trail and test incidents.
  const mongoose = require('mongoose');
  if (origin.includes('3081')) {
    const cleanup = `const m=require('mongoose');m.connect(process.env.MONGO_URI).then(async()=>{await require('../src/models/User').updateOne({email:${JSON.stringify(email)}},{$set:{isActive:false},$unset:{refreshToken:1}});await m.disconnect()}).catch(()=>process.exit(1));`;
    require('node:child_process').execFileSync('docker', ['compose', '--env-file', path.resolve(__dirname, '../../.env.gateway'), '-f', path.resolve(__dirname, '../../compose.gateway.yml'), '-f', path.resolve(__dirname, '../../compose.gateway-native-model.yml'), 'exec', '-T', 'backend', 'node', '-e', cleanup], { stdio: 'ignore' });
  } else await mongoose.connect('mongodb://127.0.0.1:27017/easp_gateway_native', { serverSelectionTimeoutMS: 1000 }).then(async () => {
    await require('../src/models/User').updateOne({ email }, { $set: { isActive: false }, $unset: { refreshToken: 1 } });
    await mongoose.disconnect();
  }).catch(async () => { await mongoose.disconnect(); console.log('Disposable verification account requires cleanup in the private profile database:', email); });
  console.log(JSON.stringify({ origin, policySimulation: 'BLOCK, no persistence or forwarding', arabicEntities: ner.entityTypes, ocr: 'email protected; geometry returned', invitations: 'accepted once; replay rejected', repeatedAttempts: 'alert visible', settings: 'validated without changing defaults', auditVerified: true }));
}
main().catch(error => { console.error('Upgrade verification failed:', error.message); process.exitCode = 1; });


