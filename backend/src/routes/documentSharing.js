const router = require('express').Router();
const multer = require('multer');
const { randomUUID } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT, requireFreshMfa } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const Audit = require('../models/AuditLog');
const { SharingPolicy, SharingException } = require('../models/DocumentSharing');
const ai = require('../services/aiServiceClient');
const { DEFAULT_POLICIES, FIELDS, SharingError, buildDecision, scanWorkbook } = require('../services/documentSharing');
const { fingerprint, validDigest, validReference, signingKey, publicKeyFor, signReceipt } = require('../services/exportReceipt');

const rootAction = 'XLSX_SHARING_';
const reviewers = ['Analyst', 'Administrator'];
const upload = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 2 * 1024 * 1024, files: 1, fields: 6, parts: 7, fieldSize: 1200
} }).single('file');
const permissions = req => reviewers.includes(req.user.role);
const queryOwner = req => permissions(req) ? {} : { owner: req.user.id };
const policyView = ({ id, version, name, recipient, purpose, fields }) => ({ id, version, name, recipient, purpose, fields });
const nonempty = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const handler = work => async (req, res) => {
  try { await work(req, res); }
  catch (error) {
    if (error instanceof SharingError) return res.status(error.status).json({ error: error.message });
    return res.status(503).json({ error: 'Document sharing is temporarily unavailable.' });
  } finally { req.file?.buffer.fill(0); }
};

async function activePolicy(id) {
  const fallback = DEFAULT_POLICIES.find(policy => policy.id === id);
  if (!fallback) throw new SharingError('Choose a sharing policy.', 400);
  const revision = await SharingPolicy.findOne({ id }).sort({ version: -1 }).lean();
  return policyView(revision || fallback);
}

const listSharingPolicies = () => Promise.all(DEFAULT_POLICIES.map(policy => activePolicy(policy.id)));

const log = (req, suffix, actionTaken, details) => Audit.logEvent({
  eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username,
  userRole: req.user.role, actionTaken, details: { action: rootAction + suffix, ...details }
});

router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(authenticateJWT);
router.use(rateLimit({ windowMs: 15 * 60000, limit: 90, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }));
router.get('/policies', handler(async (_req, res) => {
  res.json({ data: await listSharingPolicies() });
}));
router.put('/policies/:id', authorizeRoles('Administrator'), requireFreshMfa, handler(async (req, res) => {
  const { name, recipient, purpose, fields, version } = req.body || {};
  if (![name, recipient, purpose].every(value => nonempty(value, 100)) || !Array.isArray(fields) ||
    fields.length < 1 || fields.length > Object.keys(FIELDS).length || new Set(fields).size !== fields.length ||
    !fields.every(field => typeof field === 'string' && Object.hasOwn(FIELDS, field))) {
    throw new SharingError('Enter a policy name, recipient, purpose and at least one supported field.', 400);
  }
  const current = await activePolicy(req.params.id);
  if (current.version !== version) throw new SharingError('The policy changed. Reload it before editing.', 409);
  await SharingPolicy.init();
  let saved;
  try {
    saved = await SharingPolicy.create({ id: current.id, version: version + 1, name: name.trim(),
      recipient: recipient.trim(), purpose: purpose.trim(), fields, editedBy: req.user.id });
  } catch (error) {
    if (error.code === 11000) throw new SharingError('The policy changed. Reload it before editing.', 409);
    throw error;
  }
  res.json({ data: policyView(saved.toObject()) });
}));

router.get('/public-key', handler(async (_req, res) => {
  const key = signingKey();
  if (!key) throw new SharingError('No university signing key is configured.', 503);
  res.json({ data: { publicKey: publicKeyFor(key) } });
}));

router.get('/history', handler(async (req, res) => {
  const records = await Audit.find({ ...(permissions(req) ? {} : { userId: req.user.id }),
    'details.action': { $in: [rootAction + 'EXPORTED', rootAction + 'BLOCKED'] }
  }).sort({ timestamp: -1, _id: -1 }).limit(50).select('username timestamp actionTaken details').lean();
  const exceptions = await SharingException.find(queryOwner(req)).sort({ updatedAt: -1, _id: -1 }).limit(50).select('-_id -__v -findingSha256').lean();
  res.json({ data: { records, exceptions } });
}));

router.post('/exceptions/:reference/review', authorizeRoles(...reviewers), requireFreshMfa, handler(async (req, res) => {
  const { reference } = req.params;
  const { state, reason } = req.body || {};
  if (!validReference(reference) || !['approved', 'denied'].includes(state) || !nonempty(reason, 1000)) {
    throw new SharingError('Provide a decision and a reason.', 400);
  }
  const reviewed = await SharingException.findOneAndUpdate({ reference, state: 'pending', owner: { $ne: req.user.id } },
    { $set: { state, reviewer: req.user.username, reviewReason: reason.trim(), reviewedAt: new Date() } }, { new: true }).lean();
  if (!reviewed) throw new SharingError('The request is unavailable for independent review.', 409);
  res.json({ data: { reference, state: reviewed.state } });
}));

router.post('/verify', handler(async (req, res) => {
  const { requestId, exportSha256 } = req.body || {};
  if (!validReference(requestId) || !validDigest(exportSha256)) throw new SharingError('Invalid export reference or fingerprint.', 400);
  const record = await Audit.findOne({ userId: req.user.id, 'details.action': rootAction + 'EXPORTED',
    'details.requestId': requestId }).select('details.exportSha256').lean();
  res.json({ data: { status: !record ? 'unavailable' : record.details.exportSha256 === exportSha256 ? 'match' : 'different' } });
}));

function receiveWorkbook(req, res, next) {
  upload(req, res, error => {
    if (!error) return next();
    req.file?.buffer.fill(0);
    return res.status(400).json({ error: 'Choose one XLSX workbook up to 2 MB.' });
  });
}

async function inspect(buffer) {
  const result = await ai.workbook({ mode: 'inspect', content: buffer.toString('base64') });
  if (!result.success) throw new SharingError('Workbook inspection failed. Use a supported XLSX up to 2 MB.');
  return result.data;
}

router.post(['/scan', '/preview', '/export', '/exceptions'], receiveWorkbook, handler(async (req, res) => {
  if (!req.file || !/\.xlsx$/i.test(req.file.originalname)) throw new SharingError('Choose an XLSX workbook.', 400);
  const book = await inspect(req.file.buffer);
  if (req.path === '/scan') {
    const findings = await scanWorkbook(book, req.user.id, 0, true);
    const sheets = book.sheets.map(({ name, state, hiddenRows, hiddenColumns }) => ({ name, state, hiddenRows, hiddenColumns }));
    return res.json({ data: { sheets, findings } });
  }

  const { policyId, policyVersion, sheet, candidateHash, justification, exceptionRef } = req.body;
  const policy = await activePolicy(policyId);
  if (String(policy.version) !== policyVersion) throw new SharingError('The policy changed. Reload and preview again.', 409);
  const { rows, sourceRows, sourceColumns, decision } = buildDecision(book, sheet, policy);
  if (rows.length < 2) throw new SharingError('No visible data rows contain allowed values.');
  const built = await ai.workbook({ mode: 'build', rows });
  if (!built.success) throw new SharingError('Recipient workbook could not be built.');
  const bytes = Buffer.from(built.data.content, 'base64');
  try {
    const checked = await inspect(bytes);
    const recipient = checked.sheets[0];
    const expected = rows.flatMap((row, r) => row.flatMap((value, c) => value === null ? [] : [[r + 1, c + 1, value]]));
    const reopened = recipient?.cells.map(cell => [cell.row, cell.column, cell.value]);
    if (checked.sheets.length !== 1 || recipient.name !== 'Recipient' || recipient.state !== 'visible' ||
      recipient.hiddenRows.length || recipient.hiddenColumns.length ||
      recipient.cells.some(cell => cell.formula || cell.error || cell.comment) || JSON.stringify(reopened) !== JSON.stringify(expected)) {
      throw new SharingError('Reopened recipient workbook did not match the selected values.');
    }
    const findings = await scanWorkbook(checked, req.user.id, policy.fields.indexOf('name') + 1);
    const mapping = findings.map(finding => ({ ...finding, sourceSheet: sheet, sourceRow: sourceRows[finding.row - 1],
      sourceColumn: sourceColumns[finding.column - 1], field: policy.fields[finding.column - 1] }));
    decision.affectedFields.push(...mapping.map(finding => ({ sheet: finding.sheet, address: finding.address,
      field: finding.field, action: 'review', reason: finding.type })));
    decision.reasons.push(mapping.length ? 'sensitive_content_found' : 'recipient_scan_clear');
    const sourceSha256 = fingerprint(req.file.buffer);
    const exportSha256 = fingerprint(bytes);
    const findingSha256 = fingerprint(JSON.stringify(mapping));
    const context = { owner: req.user.id, sourceSha256, exportSha256, findingSha256,
      'decision.policy.id': policy.id, 'decision.policy.version': policy.version, 'decision.sheet': sheet };
    const binding = fingerprint(JSON.stringify({ sourceSha256, exportSha256, findingSha256, policyId, policyVersion, sheet }));
    const previewRows = rows.slice(1, 21).map((row, index) => row.map((value, column) =>
      findings.some(finding => finding.row === index + 2 && finding.column === column + 1) ? null : value));
    const preview = { decision, findings: mapping, sourceSha256, exportSha256, candidateHash: binding, headers: rows[0],
      previewRows, dataRowCount: rows.length - 1, status: mapping.length ? 'blocked' : 'ready' };
    if (req.path === '/preview') {
      if (mapping.length) await log(req, 'BLOCKED', 'BLOCK', { requestId: randomUUID(), decision, sourceSha256, exportSha256 });
      return res.json({ data: preview });
    }
    if (!validDigest(candidateHash) || candidateHash !== binding) {
      throw new SharingError('The workbook, findings or policy changed. Preview again.', 409);
    }

    if (req.path === '/exceptions') {
      if (!mapping.length || !nonempty(justification, 1000)) throw new SharingError('A flagged workbook and justification are required.', 400);
      await SharingException.init();
      const request = { reference: randomUUID(), owner: req.user.id, requester: req.user.username, sourceSha256,
        exportSha256, findingSha256, decision, justification: justification.trim() };
      let saved;
      try { saved = await SharingException.create(request); }
      catch (error) {
        if (error.code !== 11000) throw error;
        saved = await SharingException.findOne({ ...context, state: 'pending' });
        if (!saved) throw new SharingError('The exception state changed. Try again.', 409);
      }
      return res.json({ data: { reference: saved.reference, state: saved.state } });
    }

    const exception = mapping.length && validReference(exceptionRef)
      ? await SharingException.findOne({ ...context, reference: exceptionRef, state: 'approved' }).lean() : null;
    if (mapping.length && !exception) {
      await log(req, 'BLOCKED', 'BLOCK', { requestId: randomUUID(), decision, sourceSha256, exportSha256 });
      return res.status(422).json({ error: 'Sensitive content in the recipient workbook blocks export. Correct the source or use a matching approved exception.' });
    }
    if ((await activePolicy(policy.id)).version !== policy.version) throw new SharingError('The policy changed. Reload and preview again.', 409);
    const key = signingKey();
    if (!key) throw new SharingError('University signing key is not configured.', 503);
    if (exception) decision.reasons.push('approved_exception');
    const requestId = randomUUID();
    const receipt = signReceipt({ requestId, format: 'xlsx', recordedAt: new Date().toISOString(), sourceSha256,
      exportSha256, policy, ...(exception && { exceptionRef: exception.reference }) }, key);
    await log(req, 'EXPORTED', 'ALLOW', { requestId, decision, sourceSha256, exportSha256,
      recordedAt: receipt.recordedAt, keyId: receipt.proof.keyId, ...(exception && { exceptionRef: exception.reference }) });
    res.json({ data: { content: built.data.content, filename: 'nuvora-' + policy.id + '.xlsx', receipt } });
  } finally { bytes.fill(0); }
}));

module.exports = router;
module.exports.listSharingPolicies = listSharingPolicies;

