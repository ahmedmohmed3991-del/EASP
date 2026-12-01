// Live verification: output only decisions and counts, never credentials or raw matched values.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../../.env.gateway'), quiet: true });
const origin = process.argv[2] || 'http://localhost:3080';
const extensionOrigin = 'chrome-extension://cgjaeiagekfjgdlpgcldpjkgeokcijgc';
async function login(role) {
  const response = await fetch(`${origin}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: extensionOrigin },
    body: JSON.stringify({ email: `${role}@easp.local`, password: process.env[`GATEWAY_${role.toUpperCase()}_PASSWORD`] }) });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}
async function upload(token, text, name, endpoint, instruction) {
  const body = new FormData(); body.append('file', new Blob([text]), name);
  if (instruction) body.append('instruction', instruction);
  const response = await fetch(`${origin}/api/v1/gateway/documents/${endpoint}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: extensionOrigin }, body
  });
  return { ...(await response.json()), httpStatus: response.status };
}
async function main() {
  const employee = await login('employee'), analyst = await login('analyst');
  const pii = fs.readFileSync(path.resolve(__dirname, '../../frontend/public/demo-contact.txt'));
  const preview = await upload(employee, pii, 'demo-contact.txt', 'scan');
  assert.equal(preview.httpStatus, 200); assert.equal(preview.data.action, 'REDACT'); assert.equal(preview.data.forwarded, false);
  assert.equal(preview.data.inputEntityCount, 4);
  assert.ok(!preview.data.protectedPrompt.includes('customer@example.com'));
  const secret = 'DemoOnly_DocumentWorkflow123!';
  const blocked = await upload(employee, `password=${secret}`, 'demo-credential.txt', 'scan');
  assert.equal(blocked.httpStatus, 200); assert.equal(blocked.data.action, 'BLOCK'); assert.equal(blocked.data.forwarded, false);
  assert.ok(!JSON.stringify(blocked).includes(secret));
  const malformed = await upload(employee, 'This is not a PDF', 'bad.pdf', 'chat');
  assert.equal(malformed.httpStatus, 422);
  const delivered = await upload(employee, pii, 'demo-contact.csv', 'chat', 'Briefly summarize this synthetic document without guessing the replaced values.');
  assert.equal(delivered.httpStatus, 200); assert.equal(delivered.data.forwarded, true); assert.ok(delivered.data.reply);
  assert.ok(!JSON.stringify(delivered).includes('customer@example.com'));
  const browser = await fetch(`${origin}/api/v1/gateway/browser/chat`, { method: 'POST',
    headers: { Authorization: `Bearer ${employee}`, 'Content-Type': 'application/json', Origin: extensionOrigin },
    body: JSON.stringify({ message: 'password=DemoOnly_BrowserWorkflow123!' }) });
  assert.equal(browser.status, 200); const browserData = await browser.json();
  assert.equal(browserData.data.action, 'BLOCK'); assert.equal(browserData.data.forwarded, false);
  const events = await (await fetch(`${origin}/api/v1/gateway/events`, { headers: { Authorization: `Bearer ${analyst}` } })).json();
  assert.ok(events.data.events.some(event => event.source === 'DOCUMENT' && event.requestId === blocked.data.requestId));
  assert.ok(events.data.events.some(event => event.source === 'BROWSER_EXTENSION' && event.requestId === browserData.data.requestId));
  assert.ok(!JSON.stringify(events).includes(secret));
  const cases = await (await fetch(`${origin}/api/v1/incidents`, { headers: { Authorization: `Bearer ${analyst}` } })).json();
  const records = Array.isArray(cases.data) ? cases.data : cases.data.incidents;
  assert.equal(records.filter(c => c.requestId === blocked.data.requestId).length, 1);
  const chain = await (await fetch(`${origin}/api/v1/audit-logs/verify`, { headers: { Authorization: `Bearer ${analyst}` } })).json();
  assert.equal(chain.data.valid, true);
  const zip = await fetch(`${origin}/easp-browser-extension.zip`); assert.equal(zip.status, 200);
  const zipBytes = Buffer.from(await zip.arrayBuffer()); assert.equal(zipBytes.readUInt32LE(0), 0x04034b50);
  console.log(JSON.stringify({ origin, preview: 'REDACT, 4 entities, no model call', credentialDocument: 'BLOCK, one incident',
    malformedPdf: '422, no delivery', modelDelivery: 'protected reply received', browserCredential: 'BLOCK',
    metadataSources: 'DOCUMENT + BROWSER_EXTENSION', auditVerified: true, extensionPackageBytes: zipBytes.length }));
}
main().catch(error => { console.error('Live verification failed:', error.message); process.exitCode = 1; });
