const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { authenticateJWT } = require('../middleware/auth');
const { routeQuestion } = require('../services/assistantRouting');
const { listSharingPolicies } = require('./documentSharing');
const ai = require('../services/aiServiceClient');
const gateway = require('../services/gatewayService');
const provider = require('../services/llmProvider');
const Device = require('../models/EndpointDevice');
const injection = require('../services/promptInjection');

router.use(authenticateJWT, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(rateLimit({ windowMs: 15 * 60000, limit: 90, keyGenerator: req => req.user.id, standardHeaders: true, legacyHeaders: false }));

async function protectedReply(req, message) {
  if (provider.configuration().destination !== 'local') return { action: 'BLOCK', reason: 'A local Ollama model is required.' };
  const reply = await gateway.chat({ message, user: req.user, ipAddress: req.ip, source: 'CHAT', answerStyle: 'brief', assistant: req.body.language });
  return { reply: reply.reply, action: reply.action, reason: reply.reason, model: reply.model };
}

router.post('/ask', async (req, res) => {
  const { question, policyId, priorPolicyId, language } = req.body || {};
  if (typeof question !== 'string' || !question.trim() || question.length > 1500 ||
      !['ar', 'en'].includes(language) || [policyId,priorPolicyId].some(id => id && !['training','exams'].includes(id))) {
    return res.status(400).json({ error: 'Enter a question up to 1,500 characters.' });
  }
  const send = data => res.json({ data });
  try {
    if (injection.inspect(question).blocked) return send({ tool: 'denied' });
    const first = routeQuestion(question, []);
    const policies = ['health','verify','devices','denied','unsupported','general','document'].includes(first.tool) ? [] : await listSharingPolicies();
    const plan = routeQuestion(question, policies, policyId, priorPolicyId);
    if (plan.tool === 'health') {
      // Exercise the actual DLP endpoint rather than relying only on a process health response.
      const probe = 'Nuvora inspection service check.';
      try {
        gateway.checkedDlp(await ai.probeDlp(probe, req.user.id), probe);
        return send({ tool: 'health', status: 'ready' });
      } catch { return send({ tool: 'health', status: 'unavailable' }); }
    }
    if (plan.tool === 'devices') {
      if (!['Analyst', 'Administrator'].includes(req.user.role)) return send({ tool: 'denied', scope: 'devices' });
      const devices = await Device.find({}, 'name enrolledAt lastSeenAt health revokedAt').sort({ lastSeenAt: -1 }).limit(20).lean();
      return send({ tool: 'devices', devices: devices.map(({name, lastSeenAt, health, revokedAt, enrolledAt}) => ({
        name, lastSeenAt, health, state: revokedAt ? 'REVOKED' : !enrolledAt ? 'AWAITING_ENROLLMENT' :
          Date.now() - new Date(lastSeenAt || 0).getTime() < 90000 ? 'ONLINE' : 'OFFLINE' })) });
    }
    if (plan.tool === 'general') {
      return send({ ...plan, ...await protectedReply(req, question) });
    }
    if (plan.tool === 'draft') {
      const locale = language === 'ar' ? 'natural Egyptian Arabic' : 'English';
      const { policy } = plan;
      const prompt = 'Write one friendly sentence for an unsent email in ' + locale + '. ' +
        'Ask the recipient to review the proposed scope before sharing the workbook. ' +
        'Use only the request, no subject, names, links, invented details or claims about attachments, approval, exports or sending.';
      const result = await protectedReply(req, prompt);
      const arabic = language === 'ar';
      const proposed = result.reply?.trim();
      const suitable = proposed && proposed.length <= 300 && !proposed.includes('\n') &&
        (arabic ? /[\u0600-\u06ff]/.test(proposed) : !/[\u0600-\u06ff]/.test(proposed)) &&
        /راجع|مراجع|تراجع|review|check/i.test(proposed) &&
        !/attach|approve|sent|https?:|password|مرفق|اعتماد|موافق|تم إرسال|تم التصدير|كلمة المرور/i.test(proposed);
      const body = suitable ? proposed : arabic ? 'ياريت تراجعوا نطاق المشاركة قبل ما نشارك الكشف.' :
        'Please review the proposed scope before we share the workbook.';
      const shownRecipient = arabic && policy.recipient === 'Training company' ? 'شركة التدريب' :
        arabic && policy.recipient === 'Examination committee' ? 'لجنة الامتحانات' : policy.recipient;
      const shownPurpose = arabic && policy.purpose === 'Training placement' ? 'تنسيق التدريب' :
        arabic && policy.purpose === 'Review examination results' ? 'مراجعة نتائج الامتحانات' : policy.purpose;
      const reply = [arabic ? 'الموضوع: مراجعة نطاق مشاركة الكشف' : 'Subject: Review the workbook sharing scope',
        (arabic ? 'إلى: ' : 'To: ') + shownRecipient, (arabic ? 'الغرض: ' : 'Purpose: ') + shownPurpose, body].join('\n\n');
      // The final draft contains exact policy metadata as well as the reviewed model sentence.
      const inspected = gateway.checkedDlp(await ai.scanDlp(reply, req.user.id), reply);
      const confidential = await require('../services/confidentialDetection').inspect(reply);
      if (confidential.length || inspected.entities.some(entity => entity.category === 'CREDENTIAL')) {
        return send({ ...plan, action: 'BLOCK', reason: 'Draft withheld by data protection.' });
      }
      return send({ ...plan, ...result, reply: inspected.redacted_text,
        draftMode: suitable ? 'model' : 'template' });
    }
    return send(plan);
  } catch (error) {
    return res.status(error.statusCode || 503).json({ error: error.statusCode ? error.message : 'Assistant unavailable. Check local services and try again.' });
  }
});
module.exports = router;

