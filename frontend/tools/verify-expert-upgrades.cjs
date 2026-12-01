// Real browser interactions with synthetic API fixtures; never writes live data.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'docs/evaluation/expert-upgrades-2026-10-20');
const quality = JSON.parse(fs.readFileSync(path.join(root, 'docs/dlp-evaluation.json'), 'utf8'));

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true,
    executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe') });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(), errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(() => {
    localStorage.setItem('easp_user', JSON.stringify({ role: 'Analyst', email: 'review@example.test' }));
    localStorage.setItem('easp_jwt_token', 'synthetic-ui-only');
    localStorage.setItem('easp_language', 'en');
  });
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), pathname = new URL(request.url()).pathname;
    if (request.method() !== 'GET') writes.push({ path: pathname, body: request.postDataJSON() });
    let data = [];
    if (pathname.endsWith('/gateway/status')) data = { ready: true, model: 'fixture-generation-model', destination: 'local' };
    else if (pathname.includes('quality')) data = quality;
    else if (pathname.endsWith('/evaluation/run')) data = { _id: 'synthetic-run', status: 'RUNNING' };
    await route.fulfill({ status: pathname.endsWith('/evaluation/run') ? 202 : 200,
      contentType: 'application/json', body: JSON.stringify({ status: 'success', data }) });
  });
  try {
    await page.goto(process.env.TEST_UI_URL || 'http://127.0.0.1:3080');
    await page.getByRole('button', { name: 'Protection coverage', exact: true }).click();
    await page.getByRole('heading', { name: 'Know what is protected' }).waitFor();
    assert.match(await page.locator('main').innerText(), /website may read text while you type/);
    const coverageUrl = page.url();
    await page.getByRole('link', { name: 'Skip to workspace' }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'workspace');
    assert.equal(page.url(), coverageUrl, 'Skip link must preserve the selected route');

    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.getByRole('heading', { name: 'اعرف ما الذي تتم حمايته' }).waitFor();
    await page.screenshot({ path: path.join(output, 'coverage-ar.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Arabic page overflows viewport');
    await page.screenshot({ path: path.join(output, 'coverage-ar-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Switch to English', exact: true }).click();
    await page.getByRole('button', { name: 'Detection quality', exact: true }).click();
    await page.getByRole('heading', { name: 'Labeled detection test results' }).waitFor();
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.getByRole('heading', { name: 'نتائج اختبار الكشف الموسوم' }).waitFor();
    await page.screenshot({ path: path.join(output, 'quality-ar.png'), fullPage: true });
    await page.getByRole('button', { name: 'Switch to English', exact: true }).click();
    await page.getByRole('button', { name: 'Evaluation lab', exact: true }).click();
    await page.getByText('Egyptian credential regression pack', { exact: true }).click();
    await page.getByRole('button', { name: 'Use Egyptian regression pack', exact: true }).click();
    await page.getByText('Labeled cases ready: 24', { exact: true }).waitFor();
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/evaluation/run')),
      page.getByRole('button', { name: 'Evaluate uploaded set', exact: true }).click()
    ]);
    assert.equal(writes.length, 1, 'Unexpected synthetic mutation');
    assert.equal(writes[0].body.fixtures.length, 24);
    assert.equal(writes[0].path, '/api/v1/evaluation/run');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'browser-check.json'), JSON.stringify({
      checkedAt: new Date().toISOString(), scope: 'Headless Chrome with synthetic API fixtures; no live API mutations or model evaluation.',
      coverageEnglish: true, coverageArabicMobile: true, qualityArabic: true, egyptPackSubmittedCases: 24,
      pageErrors: errors, liveWrites: 0
    }, null, 2));
    console.log('Browser checks passed: coverage, Arabic/mobile, quality and 24-case pack. Synthetic API only.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
