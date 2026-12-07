process.env.NODE_ENV = 'test';
process.env.AI_SERVICE_URL ||= 'http://127.0.0.1:8080';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../../.env.gateway'), quiet: true });
const app = require('../src/server');
const User = require('../src/models/User');
const Policy = require('../src/models/Policy');
const Conversation = require('../src/models/Conversation');
const Incident = require('../src/models/Incident');
const Operations = require('../src/models/IncidentOperations');
const Notice = require('../src/models/IncidentNotification');
const ops = require('../src/services/incidentOperations');
const provider = require('../src/services/llmProvider');
const ai = require('../src/services/aiServiceClient');
const { generateTokens } = require('../src/controllers/authController');
test('upgrade workflows enforce privacy, fresh inspection, redaction and retry boundaries', { timeout: 360000 }, async t => {
  const database = 'easp_upgrades_test_' + crypto.randomBytes(6).toString('hex');
  await mongoose.connect('mongodb://127.0.0.1:27017', { dbName: database });
  const server = http.createServer(app); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`, users = {};
  for (const [key, role] of [['owner', 'Employee'], ['other', 'Employee'], ['admin', 'Administrator']]) users[key] = await User.create({ username: 'upgrade' + key, email: key + '@example.test', role, passwordHash: await User.hashPassword('SyntheticOnly_TestPassword123!') });
  let delivered = [], hold = null;
  t.mock.method(provider, 'configuration', () => ({ destination: 'local', model: 'test-model' }));
  t.mock.method(provider, 'complete', async (text, style, history = []) => { delivered.push(history.map(t => t.content).join('\n') + '\n' + text); if (hold) await hold; return 'A helpful protected answer.'; });
  const request = async (route, body, method, who = 'owner') => {
    const res = await fetch(origin + '/api/v1' + route, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { Authorization: 'Bearer ' + generateTokens(users[who]).accessToken, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    return { code: res.status, body: res.headers.get('content-type')?.includes('application/pdf') ? Buffer.from(await res.arrayBuffer()) : await res.json() };
  };
  try {
    await Policy.create({ name: 'Test default', description: 'Test', action: 'ALLOW', priority: 1000, targetRole: 'All', isActive: true, minRiskScore: 0, maxRiskScore: 1 });
    let id, requestId;
    await t.test('saved conversations are owner-only, encrypted, searchable and include freshly protected context', async () => {
      let res = await request('/conversations', { retentionDays: 1 }); assert.equal(res.code, 201); id = res.body.data._id;
      res = await request(`/conversations/${id}/messages`, { message: 'The project mascot is an otter. Contact synthetic@example.test.' });
      assert.equal(res.code, 200); assert.equal(res.body.data.action, 'REDACT'); requestId = res.body.data.requestId;
      const stored = await Conversation.findById(id).select('+sealedEntries').lean();
      assert.ok(!JSON.stringify(stored).includes('otter')); assert.ok(!JSON.stringify(stored).includes('synthetic@example.test'));
      assert.equal((await request(`/conversations/${id}`, undefined, 'GET', 'other')).code, 404);
      assert.equal((await request(`/conversations/${id}`, undefined, 'GET', 'admin')).code, 404);
      res = await request(`/conversations/${id}/messages`, { message: 'What is the mascot?' }); assert.equal(res.code, 200);
      assert.ok(delivered.at(-1).includes('otter')); assert.ok(!delivered.at(-1).includes('synthetic@example.test'));
      assert.equal((await request('/conversations?q=otter')).body.data.length, 1);
    });
    await t.test('policy changes block old context and expiry prevents reads and delivery', async () => {
      const rule = await Policy.create({ name: 'New restrictive rule', description: 'Test', action: 'BLOCK', priority: 1, targetRole: 'All', isActive: true, minRiskScore: 0, maxRiskScore: 1 });
      const calls = delivered.length;
      const res = await request(`/conversations/${id}/messages`, { message: 'Continue.' }); assert.equal(res.body.data.forwarded, false); assert.equal(delivered.length, calls);
      await Policy.deleteOne({ _id: rule._id });
      await Conversation.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await request(`/conversations/${id}`)).code, 404);
      assert.equal((await request(`/conversations/${id}/messages`, { message: 'Continue.' })).code, 409);
    });
    await t.test('concurrent sends serialize and deletion during delivery cannot resurrect content', async () => {
      id = (await request('/conversations', {})).body.data._id;
      let release; hold = new Promise(r => { release = r; });
      const calls = delivered.length;
      const first = request(`/conversations/${id}/messages`, { message: 'Say hello.' });
      for (let i = 0; i < 150 && delivered.length === calls; i++) await new Promise(r => setTimeout(r, 50));
      assert.equal(delivered.length, calls + 1);
      assert.equal((await request(`/conversations/${id}/messages`, { message: 'Second request.' })).code, 409);
      await request(`/conversations/${id}`, undefined, 'DELETE'); release(); hold = null;
      assert.equal((await first).code, 409); assert.equal(await Conversation.findById(id), null);
    });
    await t.test('feedback checks ownership and stores metadata only', async () => {
      assert.equal((await request('/detection-feedback', { requestId, reason: 'FALSE_ALARM' }, undefined, 'other')).code, 404);
      assert.equal((await request('/detection-feedback', { requestId, reason: 'FALSE_ALARM' })).code, 200);
      const res = await request('/detection-feedback', undefined, 'GET', 'admin'); assert.equal(res.body.data.length, 1); assert.ok(!JSON.stringify(res.body).includes('synthetic@example.test'));
      assert.equal((await request('/detection-feedback')).code, 403);
    });
    await t.test('fresh PDF export retains mandatory masks even when clients submit no automatic areas', async () => {
      const bytes = fs.readFileSync(path.join(__dirname, '../../ai_service/tests/fixtures/upgrade-contact.pdf'));
      const body = () => { const f = new FormData(); f.append('file', new Blob([bytes], { type: 'application/pdf' }), 'synthetic.pdf'); return f; };
      let res = await request('/pdf-protection/preview', body()); assert.equal(res.code, 200, JSON.stringify(res.body)); assert.ok(res.body.data.regions.length > 0);
      const regions = res.body.data.regions;
      const form = body(); form.append('regions', '[]'); res = await request('/pdf-protection/export', form); assert.equal(res.code, 200, JSON.stringify(res.body));
      const { content, receipt } = res.body.data;
      res.body = Buffer.from(content, 'base64');
      const hash = buffer => require('node:crypto').createHash('sha256').update(buffer).digest('hex');
      assert.equal(receipt.sourceSha256, hash(bytes));
      assert.equal(receipt.exportSha256, hash(res.body));
      assert.ok(receipt.requestId && Number.isFinite(Date.parse(receipt.recordedAt)));
      const output = path.join(__dirname, '../../docs/previews/upgrade-redacted.pdf'); fs.writeFileSync(output, res.body);
      const python = process.env.TEST_PYTHON || path.join(__dirname, '../../ai_service/venv/Scripts/python.exe');
      require('node:child_process').execFileSync(python, [path.join(__dirname, '../../ai_service/tests/verify_redacted_pdf.py'), output, JSON.stringify(regions)], { timeout: 30000 });
      assert.ok(!res.body.includes(Buffer.from('SOURCE_PRIVATE_METADATA')));
      const bad = body(); bad.append('regions', JSON.stringify([{ page: 1, left: 0, top: 0, width: 2, height: 1 }])); assert.equal((await request('/pdf-protection/export', bad)).code, 400);
    });
    await t.test('overdue escalation, notification retry and closed-case cancellation use metadata only', async () => {
      const row = await Incident.create({ title: 'private synthetic title', severity: 'HIGH', status: 'OPEN', source: 'TEST', riskScore: .8, riskLevel: 'HIGH', actionTaken: 'BLOCK', dueAt: new Date(Date.now() - 1000) });
      await Operations.create({ ...ops.defaults, webhookEnabled: true }); process.env.INCIDENT_WEBHOOK_URL = 'https://example.test/webhook';
      const sent = [];
      await ops.tick(async data => { sent.push(data); throw Error('Synthetic offline destination'); });
      assert.ok((await Incident.findById(row._id)).escalatedAt);
      let notice = await Notice.findOne({ incidentId: row._id }); assert.equal(notice.status, 'PENDING'); assert.equal(notice.attempts, 1);
      assert.ok(!JSON.stringify(sent).includes('private synthetic'));
      await Notice.updateOne({ _id: notice._id }, { $set: { nextAttemptAt: new Date(0) } });
      await ops.tick(async data => { sent.push(data); }); notice = await Notice.findById(notice._id); assert.equal(notice.status, 'SENT'); assert.equal(notice.attempts, 2);
      assert.equal(sent[0].eventId, sent[1].eventId);
      await Incident.updateOne({ _id: row._id }, { $set: { status: 'RESOLVED' } });
      await Notice.create({ incidentId: row._id, kind: 'CRITICAL' }); await ops.tick(async () => { throw Error('Must not deliver'); });
      assert.equal((await Notice.findOne({ incidentId: row._id, kind: 'CRITICAL' })).status, 'CANCELLED');
      delete process.env.INCIDENT_WEBHOOK_URL;
    });
    await t.test('independent datasets keep only measurements and comparisons require matching data', async () => {
      const fixtures = [{ text: 'Contact heldout@example.test.', entities: [['EMAIL_ADDRESS', 'heldout@example.test']] }, { text: 'Explain workplace privacy.', entities: [] }];
      const wait = async id => {
        for (let n = 0; n < 160; n++) {
          const row = await require('../src/models/EvaluationRun').findById(id).lean();
          if (row.status !== 'RUNNING') return row;
          await new Promise(r => setTimeout(r, 250));
        }
        throw Error('Evaluation timeout');
      };
      const first = await request('/evaluation/run', { fixtures }, undefined, 'admin'); assert.equal(first.code, 202);
      const baseline = await wait(first.body.data._id); assert.equal(baseline.status, 'COMPLETED'); assert.ok(!JSON.stringify(baseline).includes('heldout@example.test'));
      assert.equal(baseline.results.groups.dlp.samples, 2); assert.equal(baseline.results.spanMetrics.recall, 1);
      const second = await request('/evaluation/run', { fixtures }, undefined, 'admin'); const current = await wait(second.body.data._id);
      const comparison = await request(`/evaluation/compare?current=${current._id}&baseline=${baseline._id}`, undefined, 'GET', 'admin');
      assert.equal(comparison.body.data.comparable, true); assert.equal(comparison.body.data.groups.dlp.accuracyDelta, 0);
    });
    await t.test('voice batch uses explicit labels and retains neither filenames nor audio', async () => {
      const mock = t.mock.method(ai, 'analyzeAudioPipeline', async () => ({ success: true, data: { voice_deepfake: { is_deepfake: true } } }));
      try {
        const body = new FormData(), wav = Buffer.alloc(44); wav.write('RIFF'); wav.write('WAVE', 8);
        body.append('files', new Blob([wav]), 'private-filename.wav'); body.append('labels', '["spoof"]');
        const result = await request('/evaluation/voice-batch', body, undefined, 'admin'); assert.equal(result.code, 202);
        let run;
        for (let n = 0; n < 40; n++) { run = await require('../src/models/EvaluationRun').findById(result.body.data._id).lean(); if (run.status !== 'RUNNING') break; await new Promise(r => setTimeout(r, 50)); }
        assert.equal(run.results.groups.voice.accuracy, 1);
        assert.ok(!JSON.stringify(result.body).includes('private-filename'));
      } finally { mock.mock.restore(); }
    });
    await t.test('local multilingual reference review flags paraphrases without changing allow decisions', async () => {
      const text = 'The confidential launch budget is five million dollars.';
      let result = await request('/confidential', { name: 'Synthetic budget reference', kind: 'DOCUMENT', text }, undefined, 'admin'); assert.equal(result.code, 201);
      const reference = result.body.data._id;
      result = await request('/similarity/' + reference, { text }, undefined, 'admin'); assert.equal(result.code, 200, JSON.stringify(result.body));
      const row = await require('../src/models/ConfidentialRule').findById(reference).select('+sealedVectors').lean(); assert.ok(row.sealedVectors); assert.ok(!JSON.stringify(row).includes('five million'));
      result = await request('/similarity/check', { text: 'ميزانية الإطلاق السرية خمسة ملايين دولار.' }, undefined, 'admin'); assert.equal(result.body.data.matches.length, 1); assert.equal(result.body.data.advisoryOnly, true);
      result = await request('/gateway/chat', { message: 'The secret product launch has a budget of five million dollars.' });
      assert.equal(result.body.data.forwarded, true); assert.ok(result.body.data.similarity.matches.length > 0);
      const alerts = await request('/similarity/alerts', undefined, 'GET', 'admin'); assert.equal(alerts.body.data.length, 1);
      await request('/similarity/' + reference, undefined, 'DELETE', 'admin');
    });
  } finally {
    server.closeAllConnections(); await new Promise(r => server.close(r));
    assert.ok(database.startsWith('easp_upgrades_test_')); await mongoose.connection.dropDatabase(); await mongoose.disconnect();
  }
});
