const express = require('express');
const multer = require('multer');
const path = require('node:path');
const Rule = require('../models/ConfidentialRule');
const Audit = require('../models/AuditLog');
const detection = require('../services/confidentialDetection');
const ai = require('../services/aiServiceClient');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { apiLimiter } = require('../middleware/rateLimiter');
const router = express.Router();
router.use(authenticateJWT, authorizeRoles('Administrator'), apiLimiter);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
async function audit(req, action, details) { await Audit.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role, actionTaken: 'INFO', details: { action, ...details } }); }
router.get('/', async (req, res) => {
  try { const rules = await Rule.find().sort({ createdAt: -1 }).limit(200).lean(); res.json({ status: 'success', data: rules.map(detection.view) }); }
  catch { res.status(503).json({ status: 'error', error: 'Confidential references unavailable' }); }
});
async function create(req, res, input) {
  let data;
  try { data = detection.prepare(input); } catch (error) { return res.status(400).json({ status: 'error', error: error.message }); }
  try {
    if (await Rule.countDocuments({ isActive: true }) >= 20) return res.status(409).json({ status: 'error', error: 'Maximum 20 active confidential references' });
    await audit(req, 'CONFIDENTIAL_REFERENCE_CREATE_REQUESTED', { kind: data.kind, fingerprintCount: data.fingerprintCount });
    const rule = await Rule.create({ ...data, createdBy: req.user.id });
    res.status(201).json({ status: 'success', data: detection.view(rule) });
  } catch { res.status(503).json({ status: 'error', error: 'Confidential reference registration unavailable' }); }
}
router.post('/', async (req, res) => {
  if (Object.keys(req.body).some(k => !['name', 'kind', 'text'].includes(k))) return res.status(400).json({ status: 'error', error: 'Unknown confidential reference field' });
  try { await create(req, res, req.body); } finally { req.body.text = ''; }
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 200 } }).single('file');
router.post('/documents', (req, res, next) => upload(req, res, error => error ? res.status(400).json({ status: 'error', error: 'Choose one reference document up to 2 MB and a label' }) : next()), async (req, res) => {
  try {
    const format = path.extname(req.file?.originalname || '').slice(1).toLowerCase();
    if (!req.file || !['txt', 'csv', 'pdf', 'docx', 'png', 'jpg', 'jpeg'].includes(format) || Object.keys(req.body).some(k => k !== 'name')) return res.status(400).json({ status: 'error', error: 'Unsupported reference document' });
    const result = await ai.extractDocument(req.file.buffer, format);
    if (!result.success) return res.status(422).json({ status: 'error', error: 'Reference extraction unavailable or document unsupported' });
    await create(req, res, { name: req.body.name, kind: 'DOCUMENT', text: result.data.text });
  } catch { res.status(503).json({ status: 'error', error: 'Reference registration unavailable' }); }
  finally { req.file?.buffer?.fill(0); }
});
router.patch('/:id', async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id) || Object.keys(req.body).length !== 1 || typeof req.body.isActive !== 'boolean') return res.status(400).json({ status: 'error', error: 'Enter a reference ID and enabled/disabled state' });
  try {
    if (req.body.isActive && await Rule.countDocuments({ isActive: true, _id: { $ne: req.params.id } }) >= 20) return res.status(409).json({ status: 'error', error: 'Maximum 20 active references' });
    await audit(req, 'CONFIDENTIAL_REFERENCE_STATE_REQUESTED', { referenceId: req.params.id, isActive: req.body.isActive });
    const rule = await Rule.findByIdAndUpdate(req.params.id, { $set: { isActive: req.body.isActive } }, { new: true, runValidators: true });
    if (!rule) return res.status(404).json({ status: 'error', error: 'Reference not found' });
    res.json({ status: 'success', data: detection.view(rule) });
  } catch { res.status(503).json({ status: 'error', error: 'Reference update unavailable' }); }
});
module.exports = router;
