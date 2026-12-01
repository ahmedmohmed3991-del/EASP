const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '../..');
(async () => {
  const directory = path.join(root, '.gateway-runtime/evaluation-sources/ocr-browser');
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium.launch({ executablePath: path.join(root, '.gateway-runtime/browser-test/chrome-win64/chrome.exe'), headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 300 }, deviceScaleFactor: 1 });
  const rows = [];
  try {
    for (let index = 2; index < 30; index += 3) {
      const email = `case${String(index).padStart(2, '0')}@example.test`;
      const arabic = index % 2 === 1;
      await page.setContent(`<html><meta charset="utf-8"><body style="margin:50px;background:white;font:42px Arial;color:black"><div dir="${arabic ? 'rtl' : 'ltr'}">${arabic ? 'التواصل:' : 'Contact:'} <bdi dir="ltr">${email}</bdi></div></body></html>`);
      await page.evaluate(() => document.fonts.ready);
      const file = path.join(directory, `doc-${String(index).padStart(2, '0')}.png`);
      await page.screenshot({ path: file });
      rows.push({ id: `doc-${String(index).padStart(2, '0')}`, email, arabic, path: path.relative(root, file).replaceAll('\\', '/'), sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
    }
    fs.writeFileSync(path.join(root, 'docs/evaluation/ocr-browser-manifest.json'), JSON.stringify({ scope: 'Correctly shaped browser-rendered synthetic email cases; replaces unsuitable unshaped Pillow Arabic fixtures. Dataset changed: do not treat the old/new OCR scores as detector improvement.', rows }, null, 2));
    console.log('Prepared 10 browser-rendered OCR fixtures with hashes.');
  } finally { await browser.close(); }
})().catch(() => { console.error('OCR fixture generation failed'); process.exitCode = 1; });
