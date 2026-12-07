const express = require('express');
const Policy = require('../models/Policy');
const AuditLog = require('../models/AuditLog');
const { authenticateJWT } = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/rbac');
const { apiLimiter } = require('../middleware/rateLimiter');
const rules = require('../services/policyRules');
const ai = require('../services/aiServiceClient');
const contract = require('../services/aiContract');
const { checkedDlp } = require('../services/gatewayService');
const risk = require('../services/riskEngine');
const router = express.Router();
router.use(authenticateJWT, apiLimiter, authorizeRoles('Analyst', 'Administrator'));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/', async (req, res) => {
  try { res.json({ status: 'success', data: { policies: await Policy.find().sort({ priority: 1, name: 1 }) } }); }
  catch { res.status(503).json({ status: 'error', error: 'Policy store unavailable' }); }
});

router.post('/simulate', async (req, res) => {
  const { text, role = 'Employee', source = 'CHAT', destination = 'local', draft, replacingId } = req.body;
  let validated = false;
  try {
    if (typeof text !== 'string' || !text.trim() || text.length > 20000 || !rules.ROLES.slice(1).includes(role) || !rules.SOURCES.slice(1).includes(source) || !rules.DESTINATIONS.slice(1).includes(destination) ||
        Object.keys(req.body).some(key => !['text', 'role', 'source', 'destination', 'draft', 'applicationId', 'replacingId'].includes(key)) ||
        (replacingId !== undefined && (typeof replacingId !== 'string' || !/^[a-f\d]{24}$/i.test(replacingId)))) throw new Error('Invalid simulation settings');
    const candidate = draft ? rules.validateRule(draft) : null;
    validated = true;
    const dlp = checkedDlp(await ai.scanDlp(text, req.user.id), text);
    const confidentialHits = await require('../services/confidentialDetection').inspect(text);
    if (confidentialHits.length) return res.json({ status: 'success', data: { action: 'BLOCK', policyName: 'Confidential content protection', riskScore: 1,
      reason: 'Registered confidential content cannot be shared.', entityTypes: [...new Set(confidentialHits.map(h => h.entity_type))], protectedText: null, persisted: false, forwarded: false } });
    let assessment = { fusedRisk: dlp.sensitivity_score, level: 'LOW' };
    if (!dlp.entities.some(e => e.category === 'CREDENTIAL')) {
      const nlp = await ai.classifyNlp(text);
      if (!nlp.success || !contract.nlp(nlp.data)) return res.status(503).json({ status: 'error', error: 'Inspection unavailable' });
      assessment = risk.calculateRisk({ socialScore: nlp.data.social_engineering_score, dlpScore: dlp.sensitivity_score, isVoiceApplicable: false });
    }
    const policies = await Policy.find().sort({ priority: 1 });
    const simulated = policies.filter(p => !(candidate && (p._id?.toString() === replacingId || p.name === candidate.name)));
    if (candidate) simulated.push(candidate);
    const decision = rules.decide(simulated, { applicationId: req.body.applicationId, userRole: role, source, destination, riskScore: assessment.fusedRisk, dlpFindings: dlp.entities });
    res.json({ status: 'success', data: { ...decision, riskScore: assessment.fusedRisk, entityTypes: [...new Set(dlp.entities.map(e => e.entity_type))],
      protectedText: ['BLOCK', 'ESCALATE'].includes(decision.action) ? null : dlp.redacted_text, persisted: false, forwarded: false } });
  } catch (error) {
    res.status(error.statusCode || (validated ? 503 : 400)).json({ status: 'error', error: validated ? 'Inspection or policy store unavailable' : 'Invalid simulation or policy settings' });
  }
});

async function save(req, res) {
  let data;
  try { data = rules.validateRule(req.body); } catch { return res.status(400).json({ status: 'error', error: 'Invalid policy fields or risk range' }); }
  try {
    if (req.params.id && !/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(400).json({ status: 'error', error: 'Invalid policy ID' });
    const previous = req.params.id ? await Policy.findById(req.params.id) : null;
    if (req.params.id && !previous) return res.status(404).json({ status: 'error', error: 'Policy not found' });
    if (previous?.deskSimulation) return res.status(409).json({error:'Manage this policy from Support policy simulation.'});
    // Record the change intent before changing enforcement. No sample text is logged.
    await AuditLog.logEvent({ eventType: 'POLICY_DECISION', userId: req.user.id, username: req.user.username, userRole: req.user.role,
      actionTaken: 'INFO', details: { action: previous ? 'POLICY_UPDATE_REQUESTED' : 'POLICY_CREATE_REQUESTED', policyName: data.name, settings: data } });
    const policy = previous ? await Policy.findByIdAndUpdate(req.params.id, { $set: data }, { new: true, runValidators: true }) : await Policy.create(data);
    res.status(previous ? 200 : 201).json({ status: 'success', data: policy });
  } catch (error) { res.status(error.code === 11000 ? 409 : 503).json({ status: 'error', error: error.code === 11000 ? 'Policy name already exists' : 'Policy update unavailable' }); }
}
router.post('/', authorizeRoles('Administrator'), save);
router.put('/:id', authorizeRoles('Administrator'), save);
// Disable rules through validated updates; retain their history instead of deleting them.
module.exports = router;
