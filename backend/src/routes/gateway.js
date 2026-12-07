const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { validateBody } = require('../middleware/validate');
const gateway = require('../services/gatewayService');
const provider = require('../services/llmProvider');
const GatewayEvent = require('../models/GatewayEvent');
const multer = require('multer');
const path = require('path');
const ai = require('../services/aiServiceClient');
const router = express.Router();
router.use(authenticateJWT);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const deliveryLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30,
  keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { status: 'error', error: 'Too many protected requests. Try again later.' } });

router.get('/status', async (req, res) => {
  try { res.json({ status: 'success', data: await provider.status() }); }
  catch { res.status(503).json({ status: 'error', error: 'Gateway configuration is invalid' }); }
});

const voiceUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1920044, files: 1, fields: 0, parts: 1 } }).single('file');
router.post('/voice/transcribe', deliveryLimit, (req, res, next) => {
  voiceUpload(req, res, error => {
    if (!error) return next();
    req.file?.buffer?.fill(0);
    res.status(400).json({ status: 'error', error: 'Record between half a second and 60 seconds of audio.' });
  });
}, async (req, res) => {
  try {
    if (!require('../services/voiceDraft').validRecording(req.file?.buffer)) return res.status(400).json({ status: 'error', error: 'Invalid recording. Please record again.' });
    const result = await ai.transcribeDraft(req.file.buffer);
    if (!result.success) return res.status(503).json({ status: 'error', error: 'Transcription unavailable or no speech recognized. Check that Nuvora was started with voice enabled, or type your message.' });
    // Draft only: no model delivery, database writes or transcript logging.
    res.json({ status: 'success', data: { transcript: result.data.transcript, language: result.data.language } });
  } catch {
    res.status(503).json({ status: 'error', error: 'Transcription unavailable. Please try again or type your message.' });
  } finally { req.file?.buffer?.fill(0); }
});

router.post('/browser/inspect', deliveryLimit, validateBody({ message: { required: true, type: 'string', min: 1, max: 20000 } }), async (req, res) => {
  if (Object.keys(req.body).some(k => k !== 'message') || !req.body.message.trim()) return res.status(400).json({ status: 'error', error: 'Enter only the text to inspect' });
  try {
    const data = await gateway.chat({ message: req.body.message, user: req.user, ipAddress: req.ip, preview: true, source: 'BROWSER_EXTENSION', inspectionDestination: 'external' });
    res.json({ status: 'success', data });
  } catch (error) { res.status(error.statusCode || 503).json({ status: 'error', error: 'Website inspection unavailable. Submission remains stopped.' }); }
});

router.use('/protected-records', require('./protectedRecords'));
router.use('/support-simulation', require('./supportSimulation'));
router.use('/applications', require('./approvedApplications'));
router.post('/support/chat', async (req, res, next) => {
  const key = req.get('X-Support-App-Key') || '';
  try {
    const digest = require('node:crypto').createHash('sha256').update(key).digest('hex');
    const application = /^[a-f0-9]{64}$/.test(key) &&
      await require('../models/ApprovedApplication').findOne({ digest, revoked: false }, '_id records');
    if (!application) return res.status(403).json({ error: 'Support application authentication required' });
    req.protectedRecords = application.records;
    req.applicationId = String(application._id);
    next();
  } catch { res.status(503).json({error:'Application registry unavailable'}); }
});

router.post(['/chat', '/support/chat', '/browser/chat', '/chat/preview', '/browser/preview'], deliveryLimit,
validateBody({ message: { required: true, type: 'string', min: 1, max: 20000 } }), async (req, res) => {
  if (!req.body.message.trim()) return res.status(400).json({ status: 'error', error: 'Enter a message' });
  if (req.body.answerStyle !== undefined && !['balanced', 'brief', 'detailed'].includes(req.body.answerStyle)) {
    return res.status(400).json({ status: 'error', error: 'Choose a supported response style' });
  }
  try {
    const data = await gateway.chat({ message: req.body.message, user: req.user, ipAddress: req.ip,
      answerStyle: req.body.answerStyle || 'balanced',
      preview: req.path.endsWith('/preview'),
      protectedRecords: req.protectedRecords, applicationId: req.applicationId, source: req.path === '/support/chat' ? 'SUPPORT_DESK' : req.path.startsWith('/browser/') ? 'BROWSER_EXTENSION' : 'CHAT' });
    res.json({ status: 'success', data });
  } catch (error) {
    res.status(error.statusCode || 503).json({ status: 'error', error: error.statusCode ? error.message : 'Gateway unavailable',
      requestId: error.requestId, forwarded: error.forwarded || false });
  }
});

const documentUpload = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 4000, fieldNameSize: 30
} }).single('file');
router.post(['/documents/scan', '/documents/chat'], deliveryLimit, (req, res, next) => {
  documentUpload(req, res, error => error
    ? res.status(400).json({ status: 'error', error: 'Upload one supported file up to 2 MB with an optional instruction.' }) : next());
}, async (req, res) => {
  try {
    const format = path.extname(req.file?.originalname || '').slice(1).toLowerCase();
    if (!req.file || !['txt', 'csv', 'pdf', 'docx', 'pptx', 'png', 'jpg', 'jpeg'].includes(format) ||
        Object.keys(req.body).some(key => key !== 'instruction') ||
        (req.body.instruction !== undefined && (typeof req.body.instruction !== 'string' || req.body.instruction.length > 1500))) {
      return res.status(400).json({ status: 'error', error: 'Choose TXT, CSV, PDF, DOCX, PPTX, PNG or JPEG and an instruction up to 1,500 characters.' });
    }
    const extracted = await ai.extractDocument(req.file.buffer, format);
    if (!extracted.success) return res.status(422).json({ status: 'error', error:
      'Complete inspection unavailable. Maximum 18,000 characters, 2 MB, 6 OCR pages. Encrypted/interactive files, embedded attachments and low-confidence OCR are rejected.' });
    const preview = req.path.endsWith('/scan');
    if (!preview && extracted.data.partial) return res.status(422).json({
      status: 'error', error: 'Partial document inspection supports scanning only.'
    });
    const message = preview ? extracted.data.text : `${req.body.instruction?.trim() || 'Summarize this document.'}\n\nDocument text:\n${extracted.data.text}`;
    const data = await gateway.chat({ message, preview, source: 'DOCUMENT', user: req.user, ipAddress: req.ip });
    const prefixLength = preview ? 0 : Array.from(message).length - Array.from(extracted.data.text).length;
    const regions = (extracted.data.boxes || []).map(box => ({ page: box.page, left: box.left, top: box.top, width: box.width, height: box.height,
      entityTypes: (data.inputEntities || []).filter(e => e.start - prefixLength < box.end && e.end - prefixLength > box.start).map(e => e.type) })).filter(box => box.entityTypes.length);
    res.json({ status: 'success', data: { ...data, regions, pages: extracted.data.pages || [], extractionMethod: extracted.data.method || 'text', documentFormat: format,
      documentFindings: extracted.data.findings || [], partialInspection: extracted.data.partial === true, textCharacters: Array.from(extracted.data.text).length } });
  } catch (error) {
    res.status(error.statusCode || 503).json({ status: 'error', error: error.statusCode ? error.message : 'Document inspection unavailable',
      requestId: error.requestId, forwarded: error.forwarded || false });
  } finally { if (req.file?.buffer) req.file.buffer.fill(0); }
});

router.get('/events', authorizeRoles('Analyst', 'Administrator'), async (req, res) => {
  try {
    const events = await GatewayEvent.find().sort({ timestamp: -1, _id: -1 }).limit(100).lean();
    res.set('Cache-Control', 'no-store').json({ status: 'success', data: { events, refreshSeconds: 3 } });
  } catch { res.status(503).json({ status: 'error', error: 'Live activity is unavailable' }); }
});
module.exports = router;
