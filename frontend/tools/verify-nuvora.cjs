const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '../..');
require(path.join(root, 'backend/node_modules/dotenv')).config({ path: path.join(root, '.env.gateway'), quiet: true });

async function main() {
  const extension = path.join(root, 'browser-extension');
  const context = await chromium.launchPersistentContext(path.join(root, '.gateway-runtime', 'nuvora-browser-' + randomUUID()), {
    executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe'), headless: true,
    viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const page = await context.newPage(), errors = [];
  const output = path.join(root, 'docs/previews');
  const secret = 'customer@example.com';
  page.on('pageerror', err => errors.push(err.message));
  try {
    await page.goto('http://localhost:3080');
    assert.match(await page.title(), /Nuvora/);
    await page.locator('#login-email').fill('employee@easp.local');
    await page.locator('#login-password').fill(process.env.GATEWAY_EMPLOYEE_PASSWORD);
    await page.getByRole('button', { name: 'Sign In to Nuvora' }).click();
    await page.getByRole('button', { name: 'Summarize notes', exact: true }).click();
    assert.match(await page.locator('#secure-message').inputValue(), /Summarize/);
    await page.locator('#secure-message').fill('Draft a greeting for ' + secret);
    await page.getByRole('button', { name: 'Check before sending' }).click();
    await page.locator('.draft-preview').waitFor({ timeout: 60000 });
    assert.ok(!(await page.locator('.draft-preview').innerText()).includes(secret));
    assert.match(await page.locator('.draft-preview').innerText(), /Not sent/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'nuvora-chat-preview.png'), fullPage: true });
    await page.locator('#secure-message').fill('Say hello in one short sentence.');
    await page.locator('#answer-style').selectOption('brief');
    assert.equal(await page.locator('.draft-preview').count(), 0);
    await page.getByRole('button', { name: 'Send securely', exact: true }).click();
    await page.getByRole('button', { name: 'Copy reply', exact: true }).waitFor({ timeout: 150000 });
    assert.match(await page.locator('.gateway-exchange').innerText(), /Reply inspected/);
    await page.getByRole('button', { name: 'Documents', exact: true }).click();
    await page.locator('#protected-file').setInputFiles({ name: 'synthetic-contact.txt', mimeType: 'text/plain', buffer: Buffer.from('Contact ' + secret) });
    await page.getByRole('button', { name: 'Scan only', exact: true }).click();
    await page.getByRole('button', { name: 'Download scan receipt', exact: true }).waitFor({ timeout: 60000 });
    assert.ok(!(await page.locator('.document-preview').innerText()).includes(secret));
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download scan receipt', exact: true }).click();
    const download = await downloadPromise, receipt = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(receipt.forwarded, false); assert.ok(receipt.sensitiveFieldCount > 0);
    assert.ok(!JSON.stringify(receipt).includes(secret)); assert.ok(!JSON.stringify(receipt).includes('synthetic-contact.txt'));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'nuvora-document-scan.png'), fullPage: true });
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.getByRole('button', { name: 'فحص فقط', exact: true }).waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile document page overflow');
    await page.screenshot({ path: path.join(output, 'nuvora-document-mobile-ar.png'), fullPage: true });
    const panel = await context.newPage(); panel.on('pageerror', err => errors.push(err.message));
    const id = fs.readFileSync(path.join(extension, 'extension-id.txt'), 'utf8').trim();
    await panel.goto(`chrome-extension://${id}/panel.html`);
    await panel.locator('#email').fill('employee@easp.local');
    await panel.locator('#password').fill(process.env.GATEWAY_EMPLOYEE_PASSWORD);
    await panel.getByRole('button', { name: 'Connect and sign in' }).click();
    await panel.locator('#workspace').waitFor();
    await panel.getByRole('button', { name: 'Check connection', exact: true }).click();
    await panel.getByText('AI model connected', { exact: true }).waitFor({ timeout: 15000 });
    await panel.locator('#message').fill('Draft a greeting for ' + secret);
    await panel.getByRole('button', { name: 'Check before sending' }).click();
    await panel.locator('#result').waitFor({ timeout: 60000 });
    assert.ok(!(await panel.locator('#preview').innerText()).includes(secret));
    assert.match(await panel.locator('#request').innerText(), /Not sent to AI/);
    await panel.setViewportSize({ width: 400, height: 900 });
    assert.ok(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Extension overflow');
    await panel.screenshot({ path: path.join(output, 'nuvora-extension.png'), fullPage: true });
    await panel.getByRole('button', { name: 'Clear workspace', exact: true }).click();
    assert.equal(await panel.locator('#message').inputValue(), '');
    assert.equal(await panel.locator('#preview').innerText(), '');
    assert.deepEqual(errors, []);
    console.log('Passed: Nuvora login, draft preview, edit invalidation, actual inspected AI reply, document redaction, private receipt download, Arabic/mobile layout, actual extension login, model check, preview and clear.');
  } finally { await context.close(); }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
