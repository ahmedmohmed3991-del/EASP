// Same-machine source/database recovery rehearsal. Never targets an application DB.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const mongoose = require(path.join(root, 'backend/node_modules/mongoose'));
const { EJSON } = require(path.join(root, 'backend/node_modules/bson'));
const recovered = path.resolve(process.argv[2] || '');
assert.ok(recovered.startsWith(path.join(root, '.gateway-runtime', 'delivery-rehearsal') + path.sep));
assert.ok(fs.existsSync(path.join(recovered, 'backend/src/server.js')));
const suffix = crypto.randomBytes(8).toString('hex');
const original = `easp_delivery_${suffix}_test`, target = `easp_restore_${suffix}_test`;
const directory = path.join(root, '.gateway-runtime/delivery-rehearsal');
const privateConfig = Object.fromEntries(fs.readFileSync(path.join(root, '.env.gateway'), 'utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => { const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]; }));
const apiKey = crypto.randomBytes(32).toString('hex'), secret = crypto.randomBytes(24).toString('hex');
let child, provider, proxy, unavailable = false, providerCalls = 0;
const upstreamPayloads = [];
const result = { source_recovered_directory: path.relative(root, recovered), database_scope: 'two fresh disposable databases', checks: {} };
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = server => new Promise(resolve => { if (!server) return resolve(); server.closeAllConnections(); server.close(resolve); });

async function main() {
  provider = http.createServer(async (req, res) => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'rehearsal-local' }] }));
    let body = ''; for await (const chunk of req) body += chunk;
    upstreamPayloads.push(body); providerCalls++;
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: 'Hello. Your request was checked.' } }] }));
  });
  const providerPort = await listen(provider);
  proxy = http.createServer(async (req, res) => {
    if (unavailable) { res.writeHead(503); return res.end('{}'); }
    let body = ''; for await (const chunk of req) body += chunk;
    try {
      const response = await fetch('http://127.0.0.1:8080' + req.url, { method: req.method,
        headers: { 'content-type': 'application/json', 'X-Service-Token': privateConfig.AI_SERVICE_TOKEN },
        ...(req.method === 'GET' ? {} : { body }), signal: AbortSignal.timeout(30000) });
      res.writeHead(response.status, { 'content-type': 'application/json' }); res.end(await response.text());
    } catch { res.writeHead(503); res.end('{}'); }
  });
  const inspectionPort = await listen(proxy);
  const reservation = http.createServer(); const apiPort = await listen(reservation); await close(reservation);
  const log = fs.openSync(path.join(directory, 'recovered-backend.log'), 'a');
  const environment = { ...process.env, NODE_ENV: 'test', PORT: String(apiPort), API_HOST: '127.0.0.1',
    MONGO_URI: `mongodb://127.0.0.1:27017/${original}`, AI_SERVICE_URL: `http://127.0.0.1:${inspectionPort}`,
    AI_SERVICE_TOKEN: privateConfig.AI_SERVICE_TOKEN, JWT_SECRET: apiKey, JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
    ENCRYPTION_SECRET_KEY: crypto.randomBytes(32).toString('hex'), EASP_GATEWAY_ONLY: 'true',
    GATEWAY_ADMIN_PASSWORD: secret, GATEWAY_ANALYST_PASSWORD: secret, GATEWAY_EMPLOYEE_PASSWORD: secret,
    LLM_BASE_URL: `http://127.0.0.1:${providerPort}/v1`, LLM_MODEL: 'rehearsal-local', INCIDENT_WEBHOOK_URL: '',
    ALLOWED_ORIGINS: `http://127.0.0.1:${apiPort}` };
  child = spawn(process.execPath, ['src/server.js'], { cwd: path.join(recovered, 'backend'), env: environment,
    windowsHide: true, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  const base = `http://127.0.0.1:${apiPort}`;
  let ready = false;
  for (let attempt = 0; attempt < 160; attempt++) {
    if (child.exitCode !== null) throw new Error('Recovered API stopped during startup');
    try { const r = await fetch(base + '/health', { signal: AbortSignal.timeout(1000) });
      if ((await r.json()).dependencies.mongodb.connected) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(ready, true); result.checks.source_api_started = true;
  const login = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'employee@easp.local', password: secret }) });
  assert.equal(login.status, 200); const loginBody = await login.json();
  const token = loginBody.token || loginBody.data?.accessToken || loginBody.accessToken;
  assert.ok(token); result.checks.fresh_seed_and_login = true;
  async function chat(message) {
    const response = await fetch(base + '/api/v1/gateway/chat', { method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ message }) });
    return { code: response.status, body: await response.json() };
  }
  const blocked = await chat('password=DemoOnly_RecoverySecret123!');
  assert.equal(blocked.body.data.action, 'BLOCK'); assert.equal(providerCalls, 0);
  result.checks.secret_blocked_before_provider = true;
  const safe = await chat('Write a greeting for demo@example.test.');
  assert.equal(safe.code, 200); assert.equal(safe.body.data.forwarded, true);
  assert.ok(upstreamPayloads.length); assert.ok(upstreamPayloads.every(payload => !payload.includes('demo@example.test')));
  result.checks.pii_redacted_before_provider = true;
  const before = providerCalls; unavailable = true;
  const failed = await chat('Write a short greeting.');
  assert.equal(failed.code, 503); assert.equal(failed.body.forwarded, false); assert.equal(providerCalls, before);
  result.checks.inspection_failure_stops_forwarding = true;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${original}`);
  const database = mongoose.connection.db;
  const snapshot = [];
  for (const collection of await database.listCollections().toArray()) {
    const rows = await database.collection(collection.name).find().sort({ _id: 1 }).toArray();
    const indexes = await database.collection(collection.name).indexes();
    snapshot.push({ name: collection.name, rows, indexes });
  }
  const plain = Buffer.from(EJSON.stringify(snapshot, { relaxed: false }));
  const backupKey = crypto.randomBytes(32), iv = crypto.randomBytes(12), magic = Buffer.from('EASPNATIVE1');
  const cipher = crypto.createCipheriv('aes-256-gcm', backupKey, iv); cipher.setAAD(magic);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const archive = Buffer.concat([magic, iv, encrypted, cipher.getAuthTag()]);
  const backupFile = path.join(directory, `synthetic-${suffix}.easpnative`); fs.writeFileSync(backupFile, archive, { flag: 'wx', mode: 0o600 });
  function decrypt(data) {
    assert.ok(data.subarray(0, magic.length).equals(magic));
    const decipher = crypto.createDecipheriv('aes-256-gcm', backupKey, data.subarray(magic.length, magic.length + 12), { authTagLength: 16 });
    decipher.setAAD(magic); decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(magic.length + 12, -16)), decipher.final()]);
  }
  const altered = Buffer.from(archive); altered[magic.length + 20] ^= 1;
  assert.throws(() => decrypt(altered));
  const restored = database.client.db(target);
  assert.equal((await restored.listCollections().toArray()).length, 0);
  result.checks.tamper_rejected_before_restore = true;
  const decoded = EJSON.parse(decrypt(fs.readFileSync(backupFile)).toString(), { relaxed: false });
  for (const collection of decoded) {
    await restored.createCollection(collection.name);
    if (collection.rows.length) await restored.collection(collection.name).insertMany(collection.rows);
    for (const index of collection.indexes.filter(index => index.name !== '_id_')) {
      const options = Object.fromEntries(Object.entries(index).filter(([key]) => ['name','unique','sparse','expireAfterSeconds','partialFilterExpression','collation'].includes(key)));
      await restored.collection(collection.name).createIndex(index.key, options);
    }
    const actual = await restored.collection(collection.name).find().sort({ _id: 1 }).toArray();
    assert.equal(EJSON.stringify(actual, { relaxed: false }), EJSON.stringify(collection.rows, { relaxed: false }));
  }
  result.checks.encrypted_native_snapshot_restored = true;
  result.collections = snapshot.length; result.documents = snapshot.reduce((sum, collection) => sum + collection.rows.length, 0);
  result.backup = path.relative(root, backupFile); result.backup_sha256 = crypto.createHash('sha256').update(archive).digest('hex');
  result.scope = 'Recovered source with fresh locked Node dependencies; shared prepared inspection environment. Deterministic local provider tests delivery. Native BSON/JSON snapshot, not the Docker mongodump backup format or a clean-machine installation.';
}

main().then(() => { result.status = 'passed'; }).catch(error => { result.status = 'failed'; result.error = error.message; process.exitCode = 1; })
  .finally(async () => {
    if (child && child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
    await close(proxy); await close(provider);
    if (mongoose.connection.readyState) {
      const connection = mongoose.connection;
      assert.equal(connection.name, original);
      await connection.db.dropDatabase(); await connection.db.client.db(target).dropDatabase(); await mongoose.disconnect();
    }
    fs.writeFileSync(path.join(root, 'docs/evaluation/recovery-rehearsal.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  });
