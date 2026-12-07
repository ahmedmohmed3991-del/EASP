// Real Python HTTP inspection and real provider HTTP transport. Database writes
// use test doubles; this is not a browser, production MongoDB, NER or OCR test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

test('real inspection protects Arabic input, saved context and provider replies', { timeout: 45000 }, async t => {
  const root = path.resolve(__dirname, '../..');
  const python = process.env.EASP_TEST_PYTHON || (process.platform === 'win32'
    ? path.join(root, '.team-runtime/venv/Scripts/python.exe') : 'python3');
  if (process.platform === 'win32' && !fs.existsSync(python)) {
    assert.fail('Set EASP_TEST_PYTHON to a Python environment with gateway inspection dependencies.');
  }
  const token = randomBytes(32).toString('hex');
  const child = spawn(python, ['-u', path.join(__dirname, 'fixtures/dlp_inspection_server.py')], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ARABIC_NER_PATH: '', EASP_ENABLE_VOICE: 'false', AI_SERVICE_TOKEN: token },
  });
  // Consume diagnostics without retaining raw service payloads in test output.
  child.stderr.resume();
  let serviceUrl;
  let spawnError;
  child.on('error', error => { spawnError = error; });
  let portOutput = '';
  child.stdout.on('data', chunk => {
    portOutput += chunk.toString();
    if (!serviceUrl && portOutput.includes('\n')) {
      try { serviceUrl = `http://127.0.0.1:${JSON.parse(portOutput.split('\n')[0]).port}`; } catch { /* startup check below */ }
      portOutput = '';
    }
  });
  async function stopInspection() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (serviceUrl) {
      try { await fetch(`${serviceUrl}/__test_shutdown`, { method: 'POST', headers: { 'X-Service-Token': token }, signal: AbortSignal.timeout(1000) }); }
      catch { /* process cleanup still runs */ }
    }
    for (let i = 0; i < 30 && child.exitCode === null && child.signalCode === null; i++) await delay(100);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await Promise.race([once(child, 'exit'), delay(1000)]);
    }
  }
  t.after(stopInspection);
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (spawnError || child.exitCode !== null) break;
    if (serviceUrl) {
      try {
        const response = await fetch(`${serviceUrl}/health`, { signal: AbortSignal.timeout(500) });
        ready = response.ok && (await response.json()).dlp === 'regex';
        if (ready) break;
      } catch { /* startup may not yet have completed */ }
    }
    await delay(100);
  }
  assert.ok(ready, 'Real gateway inspection service must start; dependency failures are not skipped.');

  const received = [];
  let reply = 'Synthetic response only.';
  let stopBeforeReply = false;
  const providerServer = http.createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    received.push(JSON.parse(body));
    if (stopBeforeReply) await stopInspection();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
  providerServer.listen(0, '127.0.0.1');
  await once(providerServer, 'listening');
  t.after(() => new Promise(resolve => { providerServer.close(resolve); providerServer.closeAllConnections(); }));

  let appKey = randomBytes(32).toString('hex');
  const overrides = { PROTECTED_RECORDS_KEY:randomBytes(32).toString('hex'), SUPPORT_SHADOW_POLICY: "Bulk ID protection", AI_SERVICE_URL: serviceUrl, AI_SERVICE_TOKEN: token,
    LLM_BASE_URL: `http://127.0.0.1:${providerServer.address().port}/v1`, LLM_MODEL: 'synthetic-capture', LLM_API_KEY: '',
    HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '', http_proxy: '', https_proxy: '', all_proxy: '',
    NO_PROXY: '127.0.0.1,localhost,::1', no_proxy: '127.0.0.1,localhost,::1' };
  const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  t.after(() => { for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });

  // Imports happen after isolated loopback endpoints are configured.
  const gateway = require('../src/services/gatewayService');
  const events = [], ledger = [];
  let applicationId = '507f1f77bcf86cd799439099';
  let bulkEnforced = true;
  const Policy = require('../src/models/Policy');
  const Audit = require('../src/models/AuditLog');
  const realFind = Policy.find.bind(Policy);
  const realAudit = Audit.logEvent.bind(Audit);
  let useStoredPolicies = false;
  t.mock.method(Policy, 'find', (...args) => useStoredPolicies ? realFind(...args) : ({ sort: async () => [
    { name: 'Bulk ID protection', priority: 0, source: 'SUPPORT_DESK', isActive: bulkEnforced, entityTypes: ['EGYPT_NATIONAL_ID'],
      minOccurrences: 2, action: 'BLOCK', minRiskScore: 0, maxRiskScore: 1 },
    { name:'Registered desk redaction', priority:0.5, applicationId, entityTypes:['EGYPT_NATIONAL_ID'], action:'REDACT', minRiskScore:0,maxRiskScore:1 },
    { name: 'Synthetic allow with mandatory redaction', priority: 1, isActive: true,
      action: 'ALLOW', requireDlpRedaction: true, minRiskScore: 0, maxRiskScore: 1 },
  ] }));
  t.mock.method(require('../src/services/confidentialDetection'), 'inspect', async () => []);
  t.mock.method(require('../src/services/tokenService'), 'saveTokenMapping', async () => {});
  t.mock.method(require('../src/models/AuditLog'), 'logEvent', async value => { if (useStoredPolicies) return realAudit(value); ledger.push(value); return { _id: 'synthetic-audit' }; });
  t.mock.method(require('../src/models/GatewayEvent'), 'create', async value => { events.push(value); return value; });
  t.mock.method(require('../src/models/Incident'), 'findOneAndUpdate', async () => ({ _id: 'synthetic-incident' }));
  t.mock.method(require('../src/services/similarityReview'), 'inspect', async () => ({ available: false, advisoryOnly: true, matches: [] }));
  const user = { id: '507f1f77bcf86cd799439011', username: 'synthetic-user', role: 'Employee' };
  const send = (message, options = {}) => gateway.chat({ message, user, ipAddress: '127.0.0.1', ...options });
  const outbound = () => JSON.stringify(received.at(-1).messages);

  await t.test('ordinary text arrives intact at the actual HTTP receiver', async () => {
    const result = await send('اشرح فكرة حماية البيانات');
    assert.equal(result.forwarded, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].messages.at(-1).content, 'اشرح فكرة حماية البيانات');
  });
  await t.test('three Arabic identifier types leave only as redacted placeholders', async () => {
    for (const [label, value, type] of [
      ['رقم الموظف', 'EMP-4821', 'EMPLOYEE_ID'],
      ['رقم الملف الطبي', 'MR-7314', 'MEDICAL_RECORD_NUMBER'],
      ['رقم التأمين', 'POL-6248', 'INSURANCE_POLICY_NUMBER'],
    ]) {
      const result = await send(`😀 ${label}: ${value}`);
      assert.equal(result.action, 'REDACT');
      assert.ok(!outbound().includes(value));
      assert.ok(outbound().includes(`REDACTED_${type}_`));
      assert.ok(!JSON.stringify([result, events, ledger]).includes(value));
    }
  });
  await t.test('Arabic credential is blocked before any provider HTTP request', async () => {
    const before = received.length;
    const result = await send('كلمة المرور=DemoOnly_8527!');
    assert.equal(result.action, 'BLOCK');
    assert.equal(result.forwarded, false);
    assert.equal(received.length, before);
  });
  await t.test('saved context is freshly inspected and redacted before HTTP delivery', async () => {
    const prior = 'رقم الموظف: EMP-4821';
    await send('اشرح الخطوات', { history: prior, contextMessages: [{ role: 'user', content: prior }] });
    assert.ok(!outbound().includes('EMP-4821'));
    assert.ok(received.at(-1).messages.some(m => m.role === 'user' && m.content.includes('REDACTED_EMPLOYEE_ID_')));
  });
  await t.test('sensitive provider response is redacted before release', async () => {
    reply = 'رقم الملف الطبي: MR-7314';
    const result = await send('اعرض نتيجة صناعية');
    assert.equal(result.forwarded, true);
    assert.ok(!result.reply.includes('MR-7314'));
    assert.ok(result.reply.includes('REDACTED_MEDICAL_RECORD_NUMBER_'));
  });
  await t.test('credential in provider response is withheld entirely', async () => {
    reply = 'كلمة المرور=DemoOnly_8527!';
    const result = await send('اعرض نتيجة صناعية');
    assert.equal(result.action, 'BLOCK');
    assert.equal(result.forwarded, true);
    assert.equal(result.reply, null);
    assert.ok(!JSON.stringify([result, events, ledger]).includes('DemoOnly_8527!'));
  });
  // Exercise the same client as the support-desk button over the authenticated HTTP route.
  const { draftReply, draftPrompt } = await import('../../frontend/public/support-desk.mjs');
  const app = require('express')();
  app.use(require('express').json());
  app.use('/api/v1/gateway', require('../src/routes/gateway'));
  app.use(require('express').static(path.join(root,'frontend/public')));
  const desk = app.listen(0, '127.0.0.1');
  await once(desk, 'listening');
  t.after(() => new Promise(resolve => { desk.close(resolve); desk.closeAllConnections(); }));
  t.mock.method(require('../src/models/User'), 'findById', async id => ({ ...user, _id:id, username:id === user.id ? user.username : id.endsWith('12') ? 'demo-policy-admin' : 'demo-rollback-admin', role:id === user.id ? 'Employee' : 'Administrator', isActive:true }));
  const session = require('jsonwebtoken').sign({ userId: user.id }, require('../src/config/env').JWT_SECRET, { expiresIn: '2m' });
  const gatewayOrigin = `http://127.0.0.1:${desk.address().port}`;
  const registry = require('../src/models/ApprovedApplication');
  if (process.env.DESK_BROWSER_DRIVER) {
    const mongoose = require('mongoose');
    const dbName = 'nuvora_ui_test_' + randomBytes(12).toString('hex');
    await mongoose.connect('mongodb://127.0.0.1:27017/' + dbName, {serverSelectionTimeoutMS:3000});
    t.after(async () => { await mongoose.disconnect(); });
    const browser = await require(process.env.DESK_BROWSER_DRIVER).chromium.launch({executablePath:process.env.DESK_BROWSER_EXE, headless:true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    const adminToken = require('jsonwebtoken').sign({userId:'507f1f77bcf86cd799439012'}, require('../src/config/env').JWT_SECRET, {expiresIn:'2m'});
    await page.addInitScript(token => localStorage.setItem('easp_jwt_token', token), adminToken);
    page.on('dialog', dialog => dialog.accept());
    await page.goto(gatewayOrigin + '/approved-applications.html');
    await page.getByRole('textbox').fill('مكتب الدعم');
    async function change(label) {
      const pending = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/applications'));
      await page.getByRole('button', {name:label,exact:true}).click();
      const response = await pending;
      assert.ok(response.ok());
      const value = await response.json();
      await page.waitForFunction(v => [...document.querySelectorAll('li')].some(row => row.textContent.includes(v.id) && row.textContent.includes('Version ' + v.version)), value);
      assert.equal(await page.locator('output').textContent(), value.key || '');
      return value;
    }
    const registered = await change('Register application');
    applicationId = registered.id;
    async function checkKey(key, allowed) {
      const before = received.length;
      const response = await fetch(gatewayOrigin + '/api/v1/gateway/support/chat', {method:'POST',
        headers:{Authorization:'Bearer ' + session,'Content-Type':'application/json','X-Support-App-Key':key},
        body:JSON.stringify({message:draftPrompt('الرقم القومي: 30201010112345'),answerStyle:'brief'})});
      assert.equal(response.status, allowed ? 200 : 403);
      assert.equal(received.length-before, allowed ? 1 : 0);
      if (allowed) {
        const data = (await response.json()).data;
        assert.equal(data.action,'REDACT');
        assert.equal(data.policyName,'Registered desk redaction');
        assert.ok(events.some(e => e.requestId === data.requestId && e.applicationId === applicationId));
        assert.doesNotMatch(JSON.stringify(received.at(-1)), /30201010112345/);
        assert.match(received.at(-1).messages.at(-1).content,/REDACTED_EGYPT_NATIONAL_ID_/);
      }
      t.diagnostic(JSON.stringify({applicationId,status:response.status,providerRequests:received.length-before}));
    }
    reply = 'Synthetic response only.';
    await checkKey(registered.key,true);
    const rotated = await change('Rotate key');
    await checkKey(registered.key,false);
    await checkKey(rotated.key,true);
    await Policy.create({name:'Default redaction',description:'Demo baseline',action:'ALLOW',requireDlpRedaction:false,priority:100});
    useStoredPolicies = true;
    await page.getByRole('link',{name:'Policy simulation'}).click();
    await page.getByRole('button',{name:'Start simulation'}).click();
    await page.locator('strong').filter({hasText:/^Simulating$/}).waitFor();
    const bulk = 'الرقم القومي: 30201010112345، الرقم القومي: 30201010112346';
    async function submitTicket(ticket, expected, count) {
      const before = received.length;
      const response = await fetch(gatewayOrigin + '/api/v1/gateway/support/chat', {method:'POST',
        headers:{Authorization:'Bearer ' + session,'Content-Type':'application/json','X-Support-App-Key':rotated.key},
        body:JSON.stringify({message:draftPrompt(ticket),answerStyle:'brief'})});
      assert.equal(response.status,200);
      const result = (await response.json()).data;
      assert.equal(result.forwarded, Boolean(count));
      if (expected) assert.equal(result.action,expected);
      assert.equal(received.length-before,count);
      if (ticket === bulk && count) {
        assert.equal((received.at(-1).messages.at(-1).content.match(/REDACTED_EGYPT_NATIONAL_ID_/g)||[]).length,2);
        assert.doesNotMatch(JSON.stringify(received.at(-1)),/3020101011234[56]/);
        t.diagnostic(received.at(-1).messages.at(-1).content);
      }
    }
    await submitTicket('متى يصل طلبي؟',null,1);
    await submitTicket('الرقم القومي: 30201010112345','REDACT',1);
    await submitTicket(bulk,'REDACT',1);
    await page.getByRole('button',{name:'Refresh results'}).click();
    await page.getByText('1 of 3 decisions would change').waitFor();
    t.diagnostic(await page.locator('tbody').first().innerText());
    await page.getByRole('button',{name:'Activate policy'}).click();
    await page.locator('strong').filter({hasText:/^Active$/}).waitFor();
    await submitTicket(bulk,'BLOCK',0);
    const rollbackToken = require('jsonwebtoken').sign({userId:'507f1f77bcf86cd799439013'}, require('../src/config/env').JWT_SECRET,{expiresIn:'2m'});
    await page.evaluate(token => localStorage.setItem('easp_jwt_token',token),rollbackToken);
    await page.getByRole('button',{name:'Rollback',exact:true}).click();
    await page.locator('strong').filter({hasText:/^Simulating$/}).first().waitFor();
    await page.getByRole('cell',{name:'Restored version 1'}).waitFor();
    assert.match(await page.locator('#history').innerText(), /demo-rollback-admin/);
    t.diagnostic(await page.locator('#history').innerText());
    await submitTicket(bulk,'REDACT',1);
    useStoredPolicies = false;
    await page.getByRole('link',{name:'Approved applications'}).click();
    useStoredPolicies = true;
    await page.getByRole('link',{name:'Protected Records'}).click();
    await page.locator('[type=file]').setInputFiles(path.join(__dirname,'fixtures/support-customers.csv'));
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'Import and simulate'}).click();
    await page.getByText('Simulating · 2 records').waitFor();
    async function recordCases(active) {
      for (const [ticket,customerMatch,orderException] of [
        ['راجع حساب العميل 784512',1,0],['تابع الطلب 784513',0,0],['الطلب 784512 اتأخر',0,1]
      ]) {
        const before = received.length;
        const response = await fetch(gatewayOrigin + '/api/v1/gateway/support/chat', {method:'POST',
          headers:{Authorization:'Bearer '+session,'X-Support-App-Key':rotated.key,'Content-Type':'application/json'},
          body:JSON.stringify({message:draftPrompt(ticket),answerStyle:'brief'})});
        assert.equal(response.status,200);
        const result=(await response.json()).data;
        const redacted=active && customerMatch===1;
        assert.equal(result.action,redacted?'REDACT':'ALLOW');
        const audit=await Audit.findOne({eventType:'DLP_SCAN','details.requestId':result.requestId});
        assert.equal(audit.details.customerMatches,customerMatch);
        assert.equal(audit.details.orderExceptions,orderException);
        assert.equal(received.length,before+1);
        const payload=received.at(-1);
        const content=payload.messages.at(-1).content;
        if(redacted){
          assert.doesNotMatch(JSON.stringify(payload),/784512/);
          assert.match(content,/REDACTED_CUSTOMER_ID_/);
        }else assert.equal(content,draftPrompt(ticket));
        t.diagnostic(JSON.stringify({mode:audit.details.mode,content}));
      }
    }
    await recordCases(false);
    await page.getByRole('button',{name:'Activate protection'}).click();
    await page.getByText('Active · 2 records').waitFor();
    await recordCases(true);
    useStoredPolicies = false;
    await page.getByRole('link',{name:'Approved applications'}).click();
    await change('Revoke access');
    await checkKey(rotated.key,false);
    await page.getByRole('textbox').fill('Support regression fixture');
    const fixture = await change('Register application');
    appKey = fixture.key;
    applicationId = fixture.id;
  } else {
    t.mock.method(registry,'findOne', async query => query.digest === require('node:crypto').createHash('sha256').update(appKey).digest('hex') ? {_id:applicationId} : null);
  }
  const deskPassword = randomBytes(24).toString('hex');
  const deskServer = require('../scripts/support-desk.cjs').supportApp({ gatewayOrigin, appKey, deskPassword }).listen(0, '127.0.0.1');
  await once(deskServer, 'listening');
  t.after(() => new Promise(resolve => { deskServer.close(resolve); deskServer.closeAllConnections(); }));
  const draft = ticket => draftReply(ticket, session, `http://127.0.0.1:${deskServer.address().port}`, deskPassword);
  reply = 'Synthetic response only.';
  await t.test('support integration requires application and employee credentials independently', async () => {
    const ticket = 'الرقم القومي: 30201010112345';
    const before = received.length;
    const accepted = await draft(ticket);
    assert.equal(accepted.action, 'REDACT');
    assert.equal(received.length, before + 1);
    assert.doesNotMatch(JSON.stringify(received.at(-1)), /30201010112345/);
    t.diagnostic(received.at(-1).messages.at(-1).content);
    for (const headers of [{}, { 'X-Support-App-Key': randomBytes(32).toString('hex') }]) {
      const rejected = await fetch(gatewayOrigin + '/api/v1/gateway/support/chat', { method:'POST',
        headers: { Authorization:'Bearer ' + session, 'Content-Type':'application/json', ...headers },
        body:JSON.stringify({message:draftPrompt(ticket), answerStyle:'brief'}) });
      assert.equal(rejected.status, 403);
      assert.equal(received.length, before + 1);
    }
  });
  reply = 'شكرا لتواصلك معنا.';
  await t.test('support desk receipt for ordinary, identity and credential tickets', async () => {
    for (const [ticket, expected] of [
      ['متى يصل طلبي؟', 'ALLOW'],
      ['الرقم القومي: 30201010112345', 'REDACT'],
      ['كلمة المرور=DemoOnly_8527!', 'BLOCK'],
    ]) {
      const before = received.length;
      const result = await draft(ticket);
      const requests = received.slice(before);
      assert.equal(requests.length, expected === 'BLOCK' ? 0 : 1);
      if (expected === 'ALLOW') assert.equal(requests[0].messages.at(-1).content, draftPrompt(ticket));
      if (expected === 'REDACT') {
        assert.ok(!JSON.stringify(requests).includes('30201010112345'));
        assert.match(requests[0].messages.at(-1).content, /REDACTED_EGYPT_NATIONAL_ID_/);
      }
      if (expected === 'BLOCK') assert.equal(result.action, 'BLOCK');
      else assert.equal(result.reply, reply);
      t.diagnostic(JSON.stringify({ scenario: expected, providerRequests: requests.length, userMessage: requests[0]?.messages.at(-1).content ?? null }));
    }
  });
  await t.test('support desk blocks bulk IDs before provider delivery', async () => {
    const before = received.length;
    const ticket = 'الرقم القومي: 30201010112345، الرقم القومي: 30201010112346';
    const result = await draft(ticket);
    assert.equal(result.policyName, 'Bulk ID protection');
    assert.equal(result.action, 'BLOCK');
    assert.equal(received.length, before);
    const general = await fetch(`http://127.0.0.1:${desk.address().port}/api/v1/gateway/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session },
      body: JSON.stringify({ message: draftPrompt(ticket), answerStyle: 'brief' })
    });
    assert.equal(general.status, 200);
    assert.equal(received.length, before + 1);
    function verifyReceipt() {
      const message = received.at(-1).messages.at(-1).content;
      assert.equal((message.match(/REDACTED_EGYPT_NATIONAL_ID_/g) || []).length, 2);
      assert.doesNotMatch(JSON.stringify(received.at(-1)), /3020101011234[56]/);
      t.diagnostic(message);
    }
    verifyReceipt();
    bulkEnforced = false;
    const start = ledger.length;
    await draft(ticket);
    assert.equal(received.length, before + 2);
    verifyReceipt();
    await draft('متى يصل طلبي؟');
    assert.equal(received.length, before + 3);
    const simulated = ledger.slice(start).filter(row => row.details?.simulation);
    assert.deepEqual(simulated.map(row => row.details.simulation.changed), [true, false]);
    assert.equal(simulated[0].details.simulation.predictedAction, 'BLOCK');
  });
  await t.test('inspection outage after provider delivery withholds its raw response', async () => {
    reply = 'رقم التأمين: POL-6248';
    stopBeforeReply = true;
    const before = received.length;
    await assert.rejects(send('اعرض نتيجة صناعية'), error => error.forwarded === true && !error.message.includes('POL-6248'));
    assert.equal(received.length, before + 1);
    assert.ok(!JSON.stringify([events, ledger]).includes('POL-6248'));
  });
  await t.test('inspection outage before delivery makes no provider HTTP request', async () => {
    const before = received.length;
    await assert.rejects(send('طلب صناعي'), error => error.forwarded === false);
    assert.equal(received.length, before);
  });
  await t.test('support desk with inspection offline', async () => {
    const before = received.length;
    await assert.rejects(draft('متى يصل طلبي؟'), /تعذّر/);
    assert.equal(received.length, before);
    t.diagnostic(JSON.stringify({ scenario: 'OUTAGE', providerRequests: received.length - before, userMessage: null }));
  });

});
