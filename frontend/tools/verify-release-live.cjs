const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2]);
const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'docs/evaluation/release-2026-10-22');
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe') });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(30000);
  try {
    await page.goto('http://127.0.0.1:3097');
    await page.getByLabel('Enterprise email', { exact: true }).fill('rehearsal@example.test');
    await page.getByLabel('Password', { exact: true }).fill('Synthetic_Rehearsal_Only123!');
    const loginResponse = page.waitForResponse(r => r.url().includes('/auth/login'));
    await page.getByRole('button', { name: 'Sign In to Nuvora' }).click();
    assert.equal((await loginResponse).status(), 200, 'Login response failed');
    await page.locator('#secure-message').waitFor();
    if (process.argv.includes('--outage')) {
      await page.locator('#secure-message').fill('A synthetic outage check.');
      const failed = page.waitForResponse(r => /\/conversations\/[^/]+\/messages$/.test(r.url()));
      await page.getByRole('button', { name: 'Send securely', exact: true }).click();
      assert.equal((await failed).status(), 503);
      await page.getByRole('alert').filter({ hasText: 'Inspection service is unavailable.' }).waitFor();
      await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
      await page.getByRole('alert').filter({ hasText: 'خدمة الفحص غير متاحة' }).waitFor();
      await page.screenshot({ path: path.join(output, 'live-outage-ar.png'), fullPage: true });
      fs.writeFileSync(path.join(output, 'outage-live.json'), JSON.stringify({ actualInspectionStopped: true, status: 503, englishAndArabicErrorVisible: true, noProviderReplyDisplayed: true }, null, 2));
      console.log('Actual inspection outage is blocked with English and Arabic UI errors.');
      return;
    }
    await page.locator('#secure-message').fill('Reply with a short greeting. Contact sample@example.test.');
    const response = page.waitForResponse(r => /\/conversations\/[^/]+\/messages$/.test(r.url()), { timeout: 180000 });
    await page.getByRole('button', { name: 'Send securely', exact: true }).click();
    const result = await (await response).json();
    assert.equal(result.data.forwarded, true, JSON.stringify(result));
    assert.equal(result.data.action, 'REDACT');
    assert.ok(result.data.reply);
    assert.ok(!result.data.protectedPrompt.includes('sample@example.test'));
    const restored = page.waitForResponse(r => /\/conversations\/[a-f0-9]{24}$/.test(r.url()) && r.request().method() === 'GET');
    await page.reload();
    assert.ok((await (await restored).json()).data.entries.some(entry => entry.requestId === result.data.requestId));
    await page.getByRole('button', { name: 'Protection coverage', exact: true }).focus();
    await page.keyboard.press('Enter');
    assert.ok(page.url().includes('page=protection-scope'));
    await page.reload();
    await page.getByRole('heading', { name: 'Know what is protected' }).waitFor();
    await page.goBack();
    await page.locator('#secure-message').waitFor();
    await page.screenshot({ path: path.join(output, 'live-chat.png'), fullPage: true });
    await page.getByRole('button', { name: 'Documents', exact: true }).click();
    await page.locator('#protected-file').setInputFiles({ name: 'synthetic-contact.txt', mimeType: 'text/plain', buffer: Buffer.from('Project contact: document@example.test') });
    const inspected = page.waitForResponse(r => r.url().includes('/gateway/document'));
    await page.getByRole('button', { name: 'Scan only', exact: true }).click();
    const document = await (await inspected).json();
    assert.equal(document.data.forwarded, false);
    assert.ok(!document.data.protectedPrompt.includes('document@example.test'));
    await page.screenshot({ path: path.join(output, 'live-document.png'), fullPage: true });
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Mobile overflow');
    await page.screenshot({ path: path.join(output, 'live-ar-mobile.png'), fullPage: true });
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'browser-live.json'), JSON.stringify({ checkedAt: new Date().toISOString(),
      realLogin: true, realDatabase: true, realDlp: true, realLocalModelReply: true,
      redactedChat: true, savedConversationRestored: true, navigationRefreshAndBack: true,
      documentInspected: true, arabicMobile: true, voiceChanged: false, pageErrors: errors }, null, 2));
    console.log('Live browser: login, actual model reply, redacted chat, document inspection, Arabic mobile passed.');
  } catch (error) { await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }); throw error; }
  finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
