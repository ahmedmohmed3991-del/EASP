const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '../..');
require(path.join(root, 'backend/node_modules/dotenv')).config({ path: path.join(root, '.env.gateway'), quiet: true });
const mongoose = require(path.join(root, 'backend/node_modules/mongoose'));
const User = require(path.join(root, 'backend/src/models/User'));
const directory = path.join(root, '.gateway-runtime/delivery-rehearsal');
const result = { scope: 'Real local Chrome walkthrough, synthetic temporary accounts and messages; existing native application', checks: {} };
let browser; const ids = [];
(async () => {
  const uri = new URL(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/easp_gateway_native');
  assert.ok(['127.0.0.1', 'localhost'].includes(uri.hostname));
  assert.equal(uri.pathname, '/easp_gateway_native');
  await mongoose.connect(uri.toString());
  const password = crypto.randomBytes(24).toString('hex');
  const suffix = crypto.randomBytes(6).toString('hex');
  const accounts = {};
  for (const role of ['Employee', 'Administrator']) {
    const email = `delivery-${role.toLowerCase()}-${suffix}@example.test`;
    const user = await User.create({ username: 'delivery' + role + suffix, email, role, passwordHash: await User.hashPassword(password) });
    ids.push(user._id); accounts[role] = email;
  }
  browser = await chromium.launch({ executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe'), headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, reducedMotion: 'reduce' });
  const page = await context.newPage(); const errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (['POST','PATCH','DELETE'].includes(request.method())) writes.push(request.url()); });
  async function login(role) {
    await page.goto('http://localhost:3080');
    await page.locator('#login-email').fill(accounts[role]); await page.locator('#login-password').fill(password);
    await page.getByRole('button', { name: 'Sign In to Nuvora', exact: true }).click();
  }
  await login('Employee');
  await page.getByRole('button', { name: 'Graduation demo', exact: true }).click();
  await page.getByRole('button', { name: 'Inspect synthetic secret', exact: true }).click();
  await page.getByText('Verified: the synthetic credential was blocked and was not sent to AI.', { exact: true }).waitFor({ timeout: 60000 });
  result.checks.live_secret_blocking = true;
  await page.getByRole('button', { name: 'Next scenario', exact: true }).click();
  await page.getByRole('button', { name: 'Load demo PDF', exact: true }).click();
  await page.getByRole('button', { name: 'Preview PDF redactions', exact: true }).click();
  await page.getByRole('button', { name: 'Download redacted PDF', exact: true }).waitFor({ timeout: 90000 });
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download redacted PDF', exact: true }).click();
  const download = await downloadPromise; assert.equal(await download.failure(), null);
  result.checks.real_pdf_download = true;
  await page.waitForFunction(() => document.querySelector('#demo-progress').value === 2);
  await page.getByRole('button', { name: 'Next scenario', exact: true }).click();
  await page.getByRole('button', { name: 'Use typed fallback', exact: true }).click();
  await page.getByRole('button', { name: 'Send demo securely', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#demo-progress').value === 3, undefined, { timeout: 150000 });
  result.checks.real_local_model_chat = true;
  await page.getByRole('button', { name: 'Next scenario', exact: true }).click();
  const before = writes.length;
  await page.getByRole('button', { name: 'Start practice investigation', exact: true }).click();
  await page.getByRole('button', { name: 'Use sample note', exact: true }).click();
  await page.getByRole('button', { name: 'Resolve practice case', exact: true }).click();
  await page.getByRole('heading', { name: 'Walkthrough complete', exact: true }).waitFor();
  assert.equal(writes.length, before); result.checks.incident_practice_is_local = true;
  await page.screenshot({ path: path.join(directory, 'demo-complete.png'), fullPage: true });
  await context.clearCookies(); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await login('Administrator');
  await page.getByRole('button', { name: 'Security overview', exact: true }).click();
  await page.getByText('Saved delivery evaluation — 13 October 2026', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Refresh Metrics', exact: true }).waitFor();
  const evidence = JSON.parse(fs.readFileSync(path.join(root, 'docs/evaluation/delivery-latest.json'), 'utf8'));
  assert.ok((await page.locator('body').innerText()).includes(`${evidence.voice.confusion.fp}/20 genuine falsely flagged; ${evidence.voice.confusion.fn}/40 spoof missed`));
  assert.ok(!(await page.locator('body').innerText()).includes('F1: 0.92'));
  result.checks.metrics_show_scoped_evidence = true;
  await page.screenshot({ path: path.join(directory, 'saved-evaluation.png'), fullPage: true });
  await page.getByRole('button', { name: 'Voice intelligence', exact: true }).click();
  await page.getByText('Experimental voice analysis: genuine recordings can be flagged incorrectly. These results do not verify a caller’s identity.', { exact: true }).waitFor();
  result.checks.voice_limit_visible = true;
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
  await page.getByText('تحليل الصوت تجريبي: قد تُصنّف التسجيلات البشرية بشكل خاطئ. هذه النتائج لا تثبت هوية المتصل.', { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  result.checks.arabic_mobile_notice = true;
  await page.screenshot({ path: path.join(directory, 'voice-ar-mobile.png'), fullPage: true });
  assert.deepEqual(errors, []); result.status = 'passed';
})().catch(error => { result.status = 'failed'; result.error = error.message; process.exitCode = 1; })
  .finally(async () => {
    if (browser) await browser.close();
    if (mongoose.connection.readyState && ids.length) {
      await User.updateMany({ _id: { $in: ids } }, { $set: { isActive: false, refreshTokenHash: null }, $inc: { authVersion: 1 } });
      result.temporary_accounts_disabled = ids.length;
    }
    await mongoose.disconnect(); fs.writeFileSync(path.join(root, 'docs/evaluation/ui-rehearsal.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  });
