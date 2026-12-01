const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.argv[2] || 'playwright');

// UI integration checks use synthetic API fixtures; gateway enforcement is tested separately.
async function main() {
  const root = path.resolve(__dirname, '../..');
  const browser = await chromium.launch({ headless: true,
    executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe') });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  let scans = 0, deliveries = 0;
  await context.addInitScript(() => {
    localStorage.setItem('easp_user', JSON.stringify({ role: 'Employee', name: 'Test employee', email: 'test@example.test' }));
    localStorage.setItem('easp_jwt_token', 'synthetic-test-session');
  });
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    let data;
    if (url.pathname.endsWith('/gateway/status')) data = { ready: true, model: 'test-model', destination: 'local' };
    else if (url.pathname.endsWith('/conversations')) data = [];
    else if (/\/gateway\/documents\/(scan|chat)$/.test(url.pathname)) {
      const deliver = url.pathname.endsWith('/chat');
      scans++; if (deliver) deliveries++;
      data = { requestId: 'synthetic-document-request', action: 'REDACT', reason: 'Personal data replaced',
        protectedPrompt: 'Contact [REDACTED_EMAIL]', textCharacters: 28, documentFormat: 'txt', extractionMethod: 'text',
        inputEntityCount: 1, entityTypes: ['EMAIL_ADDRESS'], forwarded: deliver,
        ...(deliver ? { reply: 'The document contains a contact.', outputProtection: { inspected: true, action: 'ALLOW', entityCount: 0 } } : {}) };
    } else return route.fulfill({ status: 404, json: { error: 'Unexpected test request' } });
    await route.fulfill({ json: { status: 'success', data } });
  });
  try {
    await page.goto(process.env.AI_WORKSPACE_TEST_URL || 'http://127.0.0.1:3091');
    await page.getByRole('heading', { name: 'Nuvora AI', exact: true }).first().waitFor();
    await page.locator('nav').getByRole('button', { name: 'Prompt security', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === 'Prompt security');
    await page.locator('nav').getByRole('button', { name: 'Nuvora AI', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.tagName === 'H1' && document.activeElement.textContent === 'Nuvora AI');
    assert.equal(await page.locator('nav').getByRole('button', { name: 'Document protection', exact: true }).count(), 0);
    if (process.env.TEST_PRODUCTION_UI === 'true') assert.equal(await page.locator('nav').getByRole('button', { name: 'Graduation demo', exact: true }).count(), 0);
    await page.getByText('Cybersecurity tasks', { exact: true }).click();
    await page.getByRole('button', { name: 'Check a suspicious message', exact: true }).click();
    assert.match(await page.locator('#secure-message').inputValue(), /phishing/);
    await page.locator('#secure-message').fill('Keep my unsent draft');
    await page.getByRole('button', { name: 'Work with a document', exact: true }).click();
    const send = page.getByRole('button', { name: 'Send document text securely', exact: true });
    assert.equal(await send.isDisabled(), true);
    await page.locator('#protected-file').setInputFiles({ name: 'contact.txt', mimeType: 'text/plain', buffer: Buffer.from('Contact customer@example.test') });
    assert.equal(await send.isDisabled(), true);
    await page.getByRole('button', { name: 'Scan only', exact: true }).click();
    await page.getByRole('heading', { name: 'Inspection result', exact: true }).waitFor();
    assert.equal(deliveries, 0);
    assert.ok(!(await page.locator('#ai-document-panel').innerText()).includes('customer@example.test'));
    await send.click();
    await page.getByRole('heading', { name: 'Protected AI result', exact: true }).waitFor();
    assert.equal(scans, 2); assert.equal(deliveries, 1);
    await page.getByRole('button', { name: 'Chat', exact: true }).click();
    assert.equal(await page.locator('#secure-message').inputValue(), 'Keep my unsent draft');
    await page.getByRole('button', { name: 'Documents', exact: true }).focus();
    await page.keyboard.press('Enter');
    assert.ok((await page.locator('.selected-file').innerText()).includes('contact.txt'));
    await page.locator('#protected-file').setInputFiles({ name: 'unsupported.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('test') });
    await page.getByRole('alert').waitFor(); assert.equal(await send.isDisabled(), true);
    const output = path.join(root, 'docs/previews'); fs.mkdirSync(output, { recursive: true });
    await page.getByRole('button', { name: 'Chat', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'nuvora-ai-workspace.png'), fullPage: true });
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'المستندات', exact: true }).click();
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile RTL overflow');
    await page.screenshot({ path: path.join(output, 'nuvora-ai-mobile-ar.png'), fullPage: true });
    const storage = await page.evaluate(() => JSON.stringify(localStorage));
    assert.ok(!storage.includes('Keep my unsent draft')); assert.ok(!storage.includes('customer@example.test'));
    assert.deepEqual(errors, []);
    const loginContext = await browser.newContext();
    const login = await loginContext.newPage();
    await login.route('**/api/v1/auth/login', route => route.fulfill({ status: 401, json: { error: 'Invalid email or password' } }));
    await login.goto(process.env.AI_WORKSPACE_TEST_URL || 'http://127.0.0.1:3091');
    assert.equal(await login.locator('#login-email').inputValue(), '');
    if (process.env.TEST_PRODUCTION_UI === 'true') assert.equal(await login.getByRole('button', { name: 'Analyst (SOC)', exact: true }).count(), 0);
    await login.getByRole('button', { name: 'Show password', exact: true }).click();
    assert.equal(await login.locator('#login-password').getAttribute('type'), 'text');
    await login.getByRole('button', { name: 'Hide password', exact: true }).click();
    assert.equal(await login.locator('#login-password').getAttribute('type'), 'password');
    await login.locator('#login-email').fill('test@example.test');
    await login.locator('#login-password').fill('synthetic-password');
    await login.getByRole('button', { name: 'Sign In to Nuvora', exact: true }).click();
    await login.getByRole('alert').waitFor();
    await login.waitForFunction(() => document.activeElement?.id === 'login-error');
    await login.screenshot({ path: path.join(output, 'nuvora-production-login.png'), fullPage: true });
    await loginContext.close();
    console.log('Nuvora AI UI checks passed: navigation, task starters, scan-before-send, draft preservation, file validation, Arabic/mobile and browser storage.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
