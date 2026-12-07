const router = require('express').Router();
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT } = require('../middleware/auth');
const ai = require('../services/aiServiceClient');
const { checkedDlp } = require('../services/gatewayService');
const confidential = require('../services/confidentialDetection');
const Audit = require('../models/AuditLog');
const { randomUUID } = require('crypto');
const { fingerprint, validDigest, validReference, signingKey, signReceipt } = require('../services/exportReceipt');
router.use(authenticateJWT, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(rateLimit({ windowMs: 15 * 60000, limit: 15, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, fieldSize: 20000, parts: 2 } }).single('file');
router.post('/verify', async (req, res) => {
  const { requestId, exportSha256 } = req.body || {};
  if (!validReference(requestId) || !validDigest(exportSha256)) {
    return res.status(400).json({ error: 'Invalid export reference or fingerprint' });
  }
  try {
    const record = await Audit.findOne({ userId: req.user.id, 'details.action': 'PDF_REDACTED_EXPORT',
      'details.requestId': requestId, 'details.exportSha256': { $exists: true } }).select('details.exportSha256').lean();
    const status = record ? (record.details.exportSha256 === exportSha256 ? 'match' : 'different') : 'unavailable';
    return res.json({ data: { status } });
  } catch {
    return res.status(503).json({ error: 'Verification unavailable' });
  }
});
function validRegion(r, pages) {
  return r && Object.keys(r).every(k => ['page', 'left', 'top', 'width', 'height'].includes(k)) && Number.isInteger(r.page) && r.page >= 1 && r.page <= pages &&
    ['left', 'top', 'width', 'height'].every(k => typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= 0 && r[k] <= 1) && r.width > 0 && r.height > 0 && r.left + r.width <= 1.000001 && r.top + r.height <= 1.000001;
}
router.post(['/preview', '/export'], (req, res, next) => upload(req, res, error => error ? res.status(400).json({ error: 'Choose one PDF up to 2 MB' }) : next()), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-')) || Object.keys(req.body).some(k => k !== 'regions')) return res.status(400).json({ error: 'Choose a PDF and optional additional redactions' });
    let additional;
    try { additional = JSON.parse(req.body.regions || '[]'); if (!Array.isArray(additional) || additional.length > 100 || !additional.every(r => validRegion(r, 6))) throw Error(); }
    catch { return res.status(400).json({ error: 'Invalid redaction rectangles' }); }
    // Both preview and export inspect the freshly uploaded bytes. Client boxes can only add coverage.
    const scanned = await ai.pdfDocument(req.file.buffer, 'inspect');
    if (!scanned.success) return res.status(422).json({ error: 'PDF inspection unavailable. Use up to six non-interactive pages with readable text.' });
    if (!additional.every(r => validRegion(r, scanned.data.pages.length))) return res.status(400).json({ error: 'Redaction page does not exist' });
    const dlp = checkedDlp(await ai.scanDlp(scanned.data.text, req.user.id), scanned.data.text);
    const references = await confidential.inspect(scanned.data.text);
    const entities = [...dlp.entities, ...references];
    const automatic = scanned.data.boxes.filter(b => entities.some(e => e.start < b.end && e.end > b.start)).map(({ page, left, top, width, height }) => ({ page, left, top, width, height }));
    if (entities.some(e => !scanned.data.boxes.some(b => e.start < b.end && e.end > b.start))) throw Error('Unmapped detection');
    const regions = [...automatic, ...additional];
    const requestId = randomUUID();
    const logDecision = details => Audit.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role, actionTaken: 'INFO', details: { requestId, detectedFields: entities.length, regions: regions.length, ...details } });
    if (req.path === '/preview') {
      await logDecision({ action: 'PDF_REDACTION_PREVIEW' });
      return res.json({ data: { requestId, pages: scanned.data.pages, regions: automatic, detectedFields: entities.length } });
    }
    const exported = await ai.pdfDocument(req.file.buffer, 'render', regions);
    if (!exported.success) throw Error('Export unavailable');
    const bytes = Buffer.from(exported.data.pdf, 'base64');
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw Error('Invalid PDF output');
    // Return an explicit download payload. The browser creates the final PDF Blob;
    // PDF viewers/download interception must not consume the fetch response first.
    const sourceSha256 = fingerprint(req.file.buffer);
    const exportSha256 = fingerprint(bytes);
    const key = signingKey();
    const event = await logDecision({ action: 'PDF_REDACTED_EXPORT', sourceSha256, exportSha256 });
    const reference = { requestId, recordedAt: event.timestamp, sourceSha256, exportSha256 };
    const receipt = key ? signReceipt({ ...reference, format: 'pdf' }, key) : reference;
    res.json({ data: { content: exported.data.pdf, contentType: 'application/pdf', filename: 'nuvora-redacted.pdf', receipt } });
  } catch { res.status(503).json({ error: 'PDF protection unavailable; no original file was released' }); }
  finally { req.file?.buffer.fill(0); }
});
module.exports = router;
module.exports.validRegion = validRegion;
