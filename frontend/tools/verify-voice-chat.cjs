const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '../..');
require(path.join(root, 'backend/node_modules/dotenv')).config({ path: path.join(root, '.env.gateway'), quiet: true });
(async () => {
  const browser = await chromium.launch({ executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe'), headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(root, '.gateway-runtime/voice-chat-test.wav')}`] });
  const context = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(); const errors = [], created = []; let token;
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', async response => { if (response.request().method() === 'POST' && response.url().endsWith('/api/v1/conversations') && response.status() === 201) created.push((await response.json()).data._id); });
  try {
    await page.goto('http://localhost:3080');
    await page.locator('#login-email').fill('employee@easp.local'); await page.locator('#login-password').fill(process.env.GATEWAY_EMPLOYEE_PASSWORD);
    await page.getByRole('button', { name: 'Sign In to Nuvora', exact: true }).click();
    await page.locator('#secure-message').waitFor(); token = await page.evaluate(() => localStorage.getItem('easp_jwt_token'));
    await page.getByText('Use voice input', { exact: true }).click();
    await page.getByRole('button', { name: 'Record message', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('.voice-composer [role="status"]').textContent.includes('7s /'));
    await page.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#secure-message').value.length > 0, undefined, { timeout: 150000 });
    assert.match(await page.locator('#secure-message').inputValue(), /solar panels/i);
    assert.equal(created.length, 0, 'transcription must not send a chat');
    await page.locator('#secure-message').fill('Please explain how solar panels work in one short sentence.');
    await page.getByRole('button', { name: 'Send securely', exact: true }).click();
    await page.getByRole('button', { name: 'Copy reply', exact: true }).waitFor({ timeout: 150000 });
    const play = page.getByRole('button', { name: 'Play reply', exact: true }); await play.waitFor();
    console.log('Installed local playback voice available:', await play.isEnabled());
    if (await play.isEnabled()) { await play.click(); await page.getByRole('button', { name: 'Stop playback', exact: true }).click(); }
    await page.getByRole('button', { name: 'Record message', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Cancel recording', exact: true }).click();
    assert.equal(await page.locator('#secure-message').inputValue(), '');
    await page.locator('.voice-composer').screenshot({ path: path.join(root, 'docs/previews/talk-to-nuvora.png') });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.getByRole('button', { name: 'تسجيل رسالة', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.locator('.voice-composer').screenshot({ path: path.join(root, 'docs/previews/talk-to-nuvora-ar.png') });
    await page.setViewportSize({ width: 812, height: 375 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(errors, []);
    console.log('Verified real microphone capture/Whisper draft, explicit protected send, playback availability, cancellation and Arabic mobile layout.');
  } finally {
    for (const id of created) if (token) await context.request.delete('http://localhost:3080/api/v1/conversations/' + id, { headers: { Authorization: 'Bearer ' + token } });
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
