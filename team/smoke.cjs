// Explicitly targets only the isolated local team environment; creates synthetic audit events.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
async function main() {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../.team-runtime/settings.json')));
  const base = 'http://127.0.0.1:5090';
  async function request(url, body, token) {
    const response = await fetch(url, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type':'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal(response.status, 200, `${url}: HTTP ${response.status}`);
    return response.json();
  }
  const provider = await request('http://127.0.0.1:11445/v1/models');
  assert.equal(provider.data[0].id, 'nuvora-team-fixture');
  const inspection = await request('http://127.0.0.1:8090/health');
  assert.equal(inspection.dlp, 'regex'); assert.equal(inspection.voice, 'not-loaded');
  const forbidden = await fetch('http://127.0.0.1:8090/dlp/scan', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({text:'hello'}) });
  assert.equal(forbidden.status, 403, 'Inspection must require its local service token');
  const login = await request(`${base}/api/v1/auth/login`, { email: 'admin@easp.local', password: config.GATEWAY_ADMIN_PASSWORD });
  assert.ok(login.token);
  const result = await request(`${base}/api/v1/gateway/chat`, { message: 'Explain what a firewall does.' }, login.token);
  assert.equal(result.data.forwarded, true); assert.match(result.data.reply, /TEAM DEVELOPMENT FIXTURE/);
  const block = await request(`${base}/api/v1/gateway/chat`, { message: 'password=DemoOnly_Example123!' }, login.token);
  assert.equal(block.data.forwarded, false); assert.equal(block.data.action, 'BLOCK');
  await request(`${base}/api/v1/auth/logout`, {}, login.token);
  const page = await fetch('http://127.0.0.1:3090', { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status,200); assert.match(await page.text(), /src\/main/);
  console.log('PASS: fixture identity, regex-only health, inspection authentication, real login, protected fixture chat, credential block, logout and frontend HTTP. No real voice/NER or browser UX claim.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
