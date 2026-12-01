const express = require('express');
const multer = require('multer');
const Run = require('../models/EvaluationRun');
const Audit = require('../models/AuditLog');
const ai = require('../services/aiServiceClient');
const lab = require('../services/evaluationLab');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();
router.use(authenticateJWT, authorizeRoles('Analyst', 'Administrator'));
router.use(async (req, res, next) => {
  try { await require('../services/evaluationRecovery').recover(); next(); }
  catch { res.status(503).json({ error: 'Evaluation recovery unavailable' }); }
});
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const runLimit = rateLimit({ windowMs: 15 * 60000, limit: 5, keyGenerator: req => req.user.id, standardHeaders: 'draft-8', legacyHeaders: false });
router.get('/', async (req, res) => {
  try { res.json({ data: await Run.find().sort({ createdAt: -1 }).limit(10).lean() }); }
  catch { res.status(503).json({ error: 'Evaluation history unavailable' }); }
});
router.get('/compare', async (req, res) => {
  if (![req.query.current, req.query.baseline].every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id))) return res.status(400).json({ error: 'Choose two runs' });
  try {
    const current = await Run.findOne({ _id: req.query.current, status: 'COMPLETED' }).lean();
    const baseline = await Run.findOne({ _id: req.query.baseline, status: 'COMPLETED' }).lean();
    res.json({ data: require('../services/evaluationComparison').compare(current, baseline) });
  } catch { res.status(503).json({ error: 'Comparison unavailable' }); }
});
router.post('/run', runLimit, async (req, res) => {
  let row;
  try {
    let fixtures = req.body.fixtures;
    if (Object.keys(req.body).some(k => k !== 'fixtures')) return res.status(400).json({ error: 'Unknown evaluation field' });
    if (fixtures !== undefined) {
      if (!Array.isArray(fixtures) || fixtures.length < 2 || fixtures.length > 100 || JSON.stringify(fixtures).length > 100000 || fixtures.some(f => !f || typeof f.text !== 'string' || !f.text.trim() || f.text.length > 4000 || !Array.isArray(f.entities) || f.entities.length > 50 || f.entities.some(e => !Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string' || !/^[A-Z_0-9]{1,60}$/.test(e[0]) || typeof e[1] !== 'string' || !e[1] || !f.text.includes(e[1]) || f.text.indexOf(e[1]) !== f.text.lastIndexOf(e[1])))) return res.status(400).json({ error: 'Upload 2–100 cases with text and unique [ENTITY_TYPE, exact value] labels; maximum 100 KB.' });
      fixtures = fixtures.map((f, index) => ({ id: `heldout-${index + 1}`, text: f.text, entities: f.entities }));
    }
    await Run.init();
    row = await Run.create({ userId: req.user.id, datasetVersion: fixtures ? 'user-labeled-v1' : 'synthetic-security-regression-v2-regional' });
    await Audit.logEvent({ eventType: 'EVALUATION_RUN', userId: req.user.id, username: req.user.username, userRole: req.user.role, details: { runId: String(row._id), datasetVersion: row.datasetVersion } });
    lab.execute(row, fixtures).catch(() => {});
    res.status(202).json({ data: row });
  } catch (error) {
    if (row) { try { await Run.updateOne({ _id: row._id }, { $set: { status: 'FAILED', completedAt: new Date(), error: 'Evaluation authorization could not be recorded.' } }); } catch {} }
    res.status(error.code === 11000 ? 409 : 503).json({ error: error.code === 11000 ? 'An evaluation is already running' : 'Evaluation could not start' });
  }
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 20 } }).single('file');
router.post('/voice', runLimit, (req, res, next) => upload(req, res, error => error ? res.status(400).json({ error: 'Upload one WAV sample up to 25 MB' }) : next()), async (req, res) => {
  try {
    if (!req.file || !['spoof', 'genuine'].includes(req.body.expected) || Object.keys(req.body).some(k => k !== 'expected') ||
        req.file.buffer.toString('ascii', 0, 4) !== 'RIFF' || req.file.buffer.toString('ascii', 8, 12) !== 'WAVE') return res.status(400).json({ error: 'Choose a WAV recording and its known label' });
    const row = await lab.measured('user-labeled-audio', req.body.expected === 'spoof', async () => {
      const result = await ai.analyzeAudioPipeline(req.file.buffer, 'evaluation.wav');
      return result.success ? result.data.voice_deepfake.is_deepfake : null;
    });
    await Audit.logEvent({ eventType: 'EVALUATION_RUN', userId: req.user.id, username: req.user.username, userRole: req.user.role, details: { kind: 'VOICE', measured: row.actual !== null } });
    res.json({ data: { ...lab.summarize([row]), scope: 'One user-labeled sample; not a validated benchmark. Audio and transcript are not retained.' } });
  } catch { res.status(503).json({ error: 'Voice evaluation unavailable' }); }
  finally { req.file?.buffer.fill(0); }
});
async function executeVoiceBatch(run, files, labels) {
  try {
    const fingerprint = require('crypto').createHash('sha256').update(JSON.stringify(labels));
    const rows = [];
    for (let index = 0; index < files.length; index++) {
      fingerprint.update(files[index].buffer);
      rows.push(await lab.measured(`voice-${index + 1}`, labels[index] === 'spoof', async () => {
        const result = await ai.analyzeAudioPipeline(files[index].buffer, 'evaluation.wav');
        return result.success ? result.data.voice_deepfake.is_deepfake : null;
      }));
    }
    const results = { datasetHash: fingerprint.digest('hex'), scope: 'User-labeled batch; labels are not independently verified. Audio, filenames and transcripts are not retained.', groups: { voice: lab.summarize(rows) } };
    await Run.updateOne({ _id: run._id, status: 'RUNNING' }, { $set: { status: 'COMPLETED', completedAt: new Date(), results } });
  } catch {
    await Run.updateOne({ _id: run._id, status: 'RUNNING' }, { $set: { status: 'FAILED', completedAt: new Date(), error: 'Voice batch could not finish' } });
  } finally { for (const file of files) file.buffer.fill(0); }
}
const batchUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 10, fields: 1, parts: 11, fieldSize: 300 } }).array('files', 10);
router.post('/voice-batch', runLimit, (req, res, next) => batchUpload(req, res, error => error ? res.status(400).json({ error: 'Upload up to ten WAV files, each up to 5 MB' }) : next()), async (req, res) => {
  let queued = false, run;
  try {
    let labels;
    try { labels = JSON.parse(req.body.labels); } catch { return res.status(400).json({ error: 'Provide one known label per recording' }); }
    if (!req.files?.length || req.files.reduce((s, f) => s + f.size, 0) > 25 * 1024 * 1024 || Object.keys(req.body).length !== 1 || !Array.isArray(labels) || labels.length !== req.files.length || labels.some(l => !['genuine', 'spoof'].includes(l)) || req.files.some(f => f.buffer.toString('ascii', 0, 4) !== 'RIFF' || f.buffer.toString('ascii', 8, 12) !== 'WAVE')) return res.status(400).json({ error: 'Use matching genuine/spoof labels and WAV files up to 25 MB combined' });
    await Run.init();
    run = await Run.create({ userId: req.user.id, datasetVersion: 'user-labeled-voice-v1' });
    await Audit.logEvent({ eventType: 'EVALUATION_RUN', userId: req.user.id, username: req.user.username, userRole: req.user.role, details: { kind: 'VOICE_BATCH', samples: req.files.length, runId: String(run._id) } });
    queued = true; require('../services/evaluationRecovery').execute(run, () => executeVoiceBatch(run, req.files, labels)).catch(() => {});
    res.status(202).json({ data: run });
  } catch (error) {
    if (run) { try { await Run.updateOne({ _id: run._id, status: 'RUNNING' }, { $set: { status: 'FAILED', completedAt: new Date(), error: 'Voice batch authorization unavailable' } }); } catch {} }
    res.status(error.code === 11000 ? 409 : 503).json({ error: error.code === 11000 ? 'An evaluation is already running' : 'Voice batch could not start' });
  } finally { if (!queued) for (const file of req.files || []) file.buffer.fill(0); }
});
module.exports = router;
