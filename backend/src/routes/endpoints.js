const express = require('express');
const multer = require('multer');
const path = require('node:path');
const { randomBytes, createHash, createHmac, timingSafeEqual } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const Device = require('../models/EndpointDevice');
const Scan = require('../models/EndpointScan');
const Policy = require('../models/ClassificationPolicy');
const User = require('../models/User');
const Audit = require('../models/AuditLog');
const inspection = require('../services/endpointInspection');
const classification = require('../services/documentClassification');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const router = express.Router();
const digest = value => createHash('sha256').update(value).digest('hex');
const env = require('../config/env');
const contentFingerprint = buffer => createHmac('sha256', Buffer.from(env.ENCRYPTION_SECRET_KEY, 'hex')).update('EASP endpoint content v1\0').update(buffer).digest('hex');
function scanView(scan) { const d = scan.toObject ? scan.toObject() : scan; return Object.fromEntries(['_id', 'deviceId', 'scanId', 'requestId', 'fileRef', 'format', 'status', 'classification', 'action', 'reason', 'entityTypes', 'entityCount', 'incidentId', 'durationMs', 'createdAt', 'completedAt'].map(k => [k, d[k]])); }
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const claimLimit = rateLimit({ windowMs: 15 * 60000, limit: 30, standardHeaders: true, legacyHeaders: false });
async function audit(user, action, details) { return Audit.logEvent({ eventType: 'POLICY_DECISION', userId: user.id || user._id, username: user.username, userRole: user.role, actionTaken: 'INFO', details: { action, ...details } }); }
function view(device) {
  const d = device.toObject ? device.toObject() : device;
  return { _id: d._id, name: d.name, enrolledAt: d.enrolledAt, revokedAt: d.revokedAt, lastSeenAt: d.lastSeenAt, health: d.health,
    state: d.revokedAt ? 'REVOKED' : !d.enrolledAt ? 'AWAITING_ENROLLMENT' : Date.now() - new Date(d.lastSeenAt || 0).getTime() < 90000 ? 'ONLINE' : 'OFFLINE',
    monitoredFiles: d.monitoredFiles, queuedFiles: d.queuedFiles || 0, scanCount: d.scanCount, flaggedCount: d.flaggedCount, failureCount: d.failureCount };
}
router.post('/claim', claimLimit, async (req, res) => {
  try {
    const { deviceId, enrollmentToken } = req.body;
    if (Object.keys(req.body).length !== 2 || !/^[a-f\d]{24}$/i.test(deviceId || '') || !/^[a-f\d]{64}$/.test(enrollmentToken || '')) return res.status(400).json({ error: 'Invalid enrollment' });
    const filter = { _id: deviceId, enrollmentHash: digest(enrollmentToken), enrollmentExpiresAt: { $gt: new Date() }, revokedAt: { $exists: false }, enrolledAt: { $exists: false } };
    const pending = await Device.findOne(filter).lean();
    if (!pending) return res.status(400).json({ error: 'Enrollment expired, invalid or already used' });
    const owner = await User.findById(pending.ownerId);
    if (!owner?.isActive) return res.status(400).json({ error: 'Enrollment unavailable' });
    await audit(owner, 'ENDPOINT_ENROLLMENT_CLAIM_REQUESTED', { deviceId });
    const raw = randomBytes(32).toString('hex');
    const device = await Device.findOneAndUpdate(filter, { $set: { credentialHash: digest(raw), enrolledAt: new Date(), lastSeenAt: new Date() }, $unset: { enrollmentHash: 1, enrollmentExpiresAt: 1 } }, { new: true });
    if (!device) return res.status(400).json({ error: 'Enrollment already used' });
    return res.status(201).json({ status: 'success', data: { device: view(device), credential: 'ep_' + deviceId + '.' + raw } });
  } catch { res.status(503).json({ error: 'Enrollment unavailable' }); }
});
async function deviceAuth(req, res, next) {
  try {
    const parts = /^Bearer ep_([a-f\d]{24})\.([a-f\d]{64})$/.exec(req.headers.authorization || '');
    if (!parts) return res.status(401).json({ error: 'Device credential required' });
    const device = await Device.findById(parts[1]).select('+credentialHash');
    const owner = device ? await User.findById(device.ownerId) : null;
    if (!device?.credentialHash || device.revokedAt || !owner?.isActive || !timingSafeEqual(Buffer.from(digest(parts[2]), 'hex'), Buffer.from(device.credentialHash, 'hex'))) return res.status(401).json({ error: 'Device credential invalid or revoked' });
    req.device = device; next();
  } catch { res.status(503).json({ error: 'Device authentication unavailable' }); }
}
const agentLimit = rateLimit({ windowMs: 60000, limit: 60, keyGenerator: req => String(req.device._id), standardHeaders: true, legacyHeaders: false });
const failedAuthLimit = rateLimit({ windowMs: 60000, limit: 60, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false });
router.post('/heartbeat', failedAuthLimit, deviceAuth, agentLimit, async (req, res) => {
  const { health, monitoredFiles, queuedFiles = 0 } = req.body;
  if (Object.keys(req.body).some(k => !['health', 'monitoredFiles', 'queuedFiles'].includes(k)) || !Number.isInteger(queuedFiles) || queuedFiles < 0 || queuedFiles > 1000 || !['READY', 'GATEWAY_UNAVAILABLE', 'INSPECTION_UNAVAILABLE', 'FOLDER_UNAVAILABLE'].includes(health) || !Number.isInteger(monitoredFiles) || monitoredFiles < 0 || monitoredFiles > 10000) return res.status(400).json({ error: 'Invalid heartbeat' });
  try {
    const policy = await Policy.findOne({ key: 'endpoint' }).lean();
    const references = await require('../models/ConfidentialRule').find({ isActive: true }).select('_id hashes').sort({ _id: 1 }).lean();
    const policyRevision = digest(JSON.stringify({ detectorVersion: 'regional-v2', policy, references }));
    await Device.updateOne({ _id: req.device._id, revokedAt: { $exists: false } }, { $set: { lastSeenAt: new Date(), health, monitoredFiles, queuedFiles } });
    res.json({ status: 'success', policyRevision });
  }
  catch { res.status(503).json({ error: 'Heartbeat unavailable' }); }
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 2, parts: 3, fieldSize: 80 } }).single('file');
router.post('/scan', failedAuthLimit, deviceAuth, agentLimit, (req, res, next) => upload(req, res, error => error ? res.status(400).json({ error: 'Upload one supported document up to 2 MB with scan and file references' }) : next()), async (req, res) => {
  let scan;
  try {
    const { scanId, fileRef } = req.body;
    const format = path.extname(req.file?.originalname || '').slice(1).toLowerCase();
    if (!req.file || !['txt', 'csv', 'pdf', 'docx', 'png', 'jpg', 'jpeg'].includes(format) || Object.keys(req.body).length !== 2 || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(scanId || '') || !/^[a-f\d]{64}$/.test(fileRef || '')) return res.status(400).json({ error: 'Invalid scan metadata or document format' });
    const fingerprint = contentFingerprint(req.file.buffer);
    const previous = await Scan.findOne({ deviceId: req.device._id, scanId }).select('+contentFingerprint').lean();
    if (previous && (previous.fileRef !== fileRef || previous.format !== format || previous.contentFingerprint !== fingerprint)) return res.status(409).json({ error: 'A scan ID cannot be reused for changed content' });
    if (previous) return res.status(previous.status === 'COMPLETED' ? 200 : 409).json({ status: previous.status === 'COMPLETED' ? 'success' : 'error', ...(previous.status === 'COMPLETED' ? { data: scanView(previous) } : { error: 'Inspection pending or unsuccessful; retry later with a new scan ID' }) });
    scan = await Scan.create({ deviceId: req.device._id, scanId, fileRef, format, contentFingerprint: fingerprint });
    const result = await inspection.inspect({ device: req.device, scan, buffer: req.file.buffer, format });
    const completed = await Scan.findByIdAndUpdate(scan._id, { $set: { ...result, status: 'COMPLETED', completedAt: new Date() } }, { new: true });
    await Device.updateOne({ _id: req.device._id }, { $inc: { scanCount: 1, flaggedCount: result.action === 'ALLOW' ? 0 : 1 }, $set: { lastSeenAt: new Date(), health: 'READY' } });
    res.json({ status: 'success', data: scanView(completed) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Scan already registered' });
    if (scan) { try { await Scan.updateOne({ _id: scan._id }, { $set: { status: 'ERROR', reason: 'Complete inspection unavailable; sharing verdict withheld' } }); await Device.updateOne({ _id: req.device._id }, { $inc: { failureCount: 1 }, $set: { health: 'INSPECTION_UNAVAILABLE' } }); } catch {} }
    res.status(503).json({ error: 'File inspection unavailable. No AI delivery or file modification occurred.' });
  } finally { req.file?.buffer?.fill(0); }
});
router.use(authenticateJWT, authorizeRoles('Analyst', 'Administrator'));
router.get('/quality', (req, res) => {
  try { res.json({ status: 'success', data: require('../data/dlp-evaluation.json') }); }
  catch { res.status(503).json({ error: 'Evaluation report not prepared' }); }
});
router.get('/devices', async (req, res) => { try { const devices = await Device.find().sort({ createdAt: -1 }).limit(200).lean(); res.json({ status: 'success', data: devices.map(view) }); } catch { res.status(503).json({ error: 'Device list unavailable' }); } });
router.get('/scans', async (req, res) => {
  if (req.query.deviceId && !/^[a-f\d]{24}$/i.test(req.query.deviceId)) return res.status(400).json({ error: 'Invalid device ID' });
  try { res.json({ status: 'success', data: await Scan.find(req.query.deviceId ? { deviceId: req.query.deviceId } : {}).sort({ createdAt: -1 }).limit(100).lean() }); } catch { res.status(503).json({ error: 'Scan history unavailable' }); }
});
router.get('/classification', async (req, res) => { try { const policy = await Policy.findOne({ key: 'endpoint' }).lean(); res.json({ status: 'success', data: policy ? classification.validate({ PUBLIC: policy.PUBLIC, INTERNAL: policy.INTERNAL, CONFIDENTIAL: policy.CONFIDENTIAL }) : classification.defaults }); } catch { res.status(503).json({ error: 'Classification policy unavailable' }); } });
router.put('/classification', authorizeRoles('Administrator'), async (req, res) => {
  let data; try { data = classification.validate(req.body); } catch { return res.status(400).json({ error: 'Invalid classification actions' }); }
  try { await audit(req.user, 'ENDPOINT_CLASSIFICATION_POLICY_REQUESTED', data); await Policy.findOneAndUpdate({ key: 'endpoint' }, { $set: data }, { upsert: true, runValidators: true }); res.json({ status: 'success', data }); } catch { res.status(503).json({ error: 'Classification update unavailable' }); }
});
router.post('/devices', authorizeRoles('Administrator'), async (req, res) => {
  if (Object.keys(req.body).length !== 1 || typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.length > 80) return res.status(400).json({ error: 'Enter a non-sensitive device label up to 80 characters' });
  try {
    await audit(req.user, 'ENDPOINT_ENROLLMENT_CREATED', {});
    const token = randomBytes(32).toString('hex');
    const device = await Device.create({ name: req.body.name.trim(), ownerId: req.user.id, enrollmentHash: digest(token), enrollmentExpiresAt: new Date(Date.now() + 10 * 60000) });
    res.status(201).json({ status: 'success', data: { device: view(device), enrollmentToken: token, expiresInMinutes: 10 } });
  } catch { res.status(503).json({ error: 'Device enrollment unavailable' }); }
});
router.post('/devices/:id/revoke', authorizeRoles('Administrator'), async (req, res) => {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Invalid device ID' });
  try { await audit(req.user, 'ENDPOINT_REVOKE_REQUESTED', { deviceId: req.params.id }); const device = await Device.findByIdAndUpdate(req.params.id, { $set: { revokedAt: new Date() }, $unset: { credentialHash: 1, enrollmentHash: 1, enrollmentExpiresAt: 1 } }, { new: true }); if (!device) return res.status(404).json({ error: 'Device not found' }); res.json({ status: 'success', data: view(device) }); } catch { res.status(503).json({ error: 'Device revocation unavailable' }); }
});
module.exports = router;
