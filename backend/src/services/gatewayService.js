const { randomUUID } = require('crypto');
const ai = require('./aiServiceClient');
const contract = require('./aiContract');
const risk = require('./riskEngine');
const policy = require('./policyEngine');
const tokens = require('./tokenService');
const provider = require('./llmProvider');
const GatewayEvent = require('../models/GatewayEvent');
const AuditLog = require('../models/AuditLog');
const incidents = require('./gatewayIncidentService');
const confidential = require('./confidentialDetection');
const documentClassification = require('./documentClassification');
const destinationPolicy = require('./destinationPolicy');
const injection = require('./promptInjection');

// Name the registered source so the reader knows which document the passage came from.
function describeSources(hits) {
  const named = hits.filter(h => h.ruleName).map(h => `${h.ruleName}${h.coverage ? ` (${Math.round(h.coverage * 100)}% of it)` : ''}`);
  return named.length ? ` from ${named.join(', ')}` : '';
}

class GatewayError extends Error {
  constructor(message, statusCode = 503) { super(message); this.statusCode = statusCode; }
}

function checkedDlp(result, original) {
  const data = result?.data;
  if (!result?.success || !contract.dlp(data)) {
    const messages = require('./dlpTransport').failures;
    const message = Object.hasOwn(messages, result?.failure) ? messages[result.failure] : 'DLP analysis unavailable. Nothing was released.';
    throw new GatewayError(message);
  }
  if (data.entities.length !== data.mappings.length || data.has_sensitive_data !== (data.entities.length > 0)) {
    throw new GatewayError('DLP result inconsistent. Nothing was released.');
  }
  // Enforce the actual payload transformation, not just a scanner's success flag.
  const chars = Array.from(original);
  let expected = '', cursor = 0;
  for (let i = 0; i < data.entities.length; i++) {
    const entity = data.entities[i], mapping = data.mappings[i];
    if (!Number.isInteger(entity.start) || !Number.isInteger(entity.end) || entity.start < cursor ||
        entity.end <= entity.start || entity.end > chars.length || entity.entity_type !== mapping.entity_type ||
        chars.slice(entity.start, entity.end).join('') !== mapping.original_value ||
        !/^<REDACTED_[A-Z0-9_]+_[a-f0-9]{32}>$/.test(mapping.token_id)) {
      throw new GatewayError('DLP redaction invalid. Nothing was released.');
    }
    expected += chars.slice(cursor, entity.start).join('') + mapping.token_id;
    cursor = entity.end;
  }
  expected += chars.slice(cursor).join('');
  if (data.redacted_text !== expected) throw new GatewayError('DLP redaction invalid. Nothing was released.');
  return data;
}

function hasCredentials(data) {
  return data.entities.some(entity => entity.category === 'CREDENTIAL');
}

async function record(user, ipAddress, metadata) {
  const audit = await AuditLog.logEvent({ eventType: 'AI_GATEWAY', userId: user.id, username: user.username,
    userRole: user.role, ipAddress, actionTaken: metadata.action, details: metadata });
  const incident = ['INPUT_BLOCKED', 'OUTPUT_BLOCKED'].includes(metadata.stage)
    ? await incidents.open({ user, metadata, auditLogId: audit._id }) : null;
  return GatewayEvent.create({ ...metadata, incidentId: incident?._id || null, userId: user.id, username: user.username });
}

async function chatCore({ message, user, ipAddress, preview = false, source = 'CHAT', inspectionDestination, approval, answerStyle = 'balanced', history = '', contextMessages = [], authorizeDelivery }) {
  const requestId = randomUUID(), started = Date.now();
  const config = provider.configuration();
  if (preview && inspectionDestination === 'external') config.destination = 'external';
  let forwarded = false;
  let assessment = null;
  let matchedPolicy = null;
  const emit = (stage, action, reason, data) => record(user, ipAddress, {
    requestId, stage, action, reason, source, policyName: matchedPolicy, model: config.model, destination: config.destination,
    entityTypes: [...new Set((data?.entities || []).map(e => e.entity_type))],
    entityCount: data?.entities?.length || 0, durationMs: Date.now() - started,
    riskScore: assessment?.fusedRisk ?? data?.sensitivity_score ?? 0,
    riskLevel: assessment?.level,
    dlpSensitivity: data?.sensitivity_score || 0,
    credentialDetected: data ? hasCredentials(data) : false
  });
  try {
    await emit('RECEIVED', 'INFO', 'Request received; inspecting input');
    const threat = injection.inspect(message);
    if (threat.blocked) {
      matchedPolicy = 'Prompt injection protection';
      assessment = { fusedRisk: 1, level: 'CRITICAL' };
      await emit('INPUT_BLOCKED', 'BLOCK', 'Prompt injection signals stopped delivery', { sensitivity_score: 1,
        entities: threat.findings.map(entity_type => ({ entity_type: `INJECTION_${entity_type}` })) });
      return { requestId, action: 'BLOCK', forwarded: false, reply: null, injection: threat, reviewEligible: false,
        reason: 'Suspicious instructions detected. Remove attempts to override security or reveal hidden instructions.' };
    }
    const input = checkedDlp(await ai.scanDlp(message, user.id), message);
    // Credentials must never be released even when the aggregate risk score is low.
    if (hasCredentials(input)) {
      await emit('INPUT_BLOCKED', 'BLOCK', 'Credentials cannot be sent to an AI model', input);
      return { requestId, action: 'BLOCK', forwarded: false, reply: null,
        inputEntityCount: input.entities.length, entityTypes: [...new Set(input.entities.map(e => e.entity_type))],
        inputEntities: input.entities.map(e => ({ type: e.entity_type, start: e.start, end: e.end })),
        reason: 'Credentials detected. Remove the secret and try again.' };
    }
    const confidentialHits = await confidential.inspect(message);
    if (confidentialHits.length) {
      matchedPolicy = 'Confidential content protection';
      await emit('INPUT_BLOCKED', 'BLOCK', 'Registered confidential content cannot be shared', { entities: confidentialHits, sensitivity_score: 1 });
      return { requestId, action: 'BLOCK', forwarded: false, reply: null, policyName: matchedPolicy,
        inputEntityCount: confidentialHits.length, inputEntities: confidentialHits.map(h => ({ type: h.entity_type, start: h.start, end: h.end })),
        entityTypes: [...new Set(confidentialHits.map(h => h.entity_type))],
        sources: confidentialHits.map(h => ({ name: h.ruleName, kind: h.kind, coverage: h.coverage })),
        reason: `Registered confidential content detected${describeSources(confidentialHits)}. Remove it before sharing.` };
    }
    const nlp = await ai.classifyNlp(message);
    if (!nlp.success || !contract.nlp(nlp.data)) throw new GatewayError('Threat analysis unavailable. Nothing was sent.');
    // Classification comes from the content; the floor comes from where it is going.
    const classification = documentClassification.classify(message, input.entities, []);
    const classificationAction = destinationPolicy.decide(classification, input.entities, config.destination);
    assessment = risk.calculateRisk({ socialScore: nlp.data.social_engineering_score,
      dlpScore: input.sensitivity_score, isVoiceApplicable: false });
    const decision = await policy.evaluatePolicy({ userId: user.id, username: user.username,
      userRole: user.role, ipAddress, riskScore: assessment.fusedRisk, riskLevel: assessment.level,
      dlpFindings: input.entities, contributingFactors: assessment.contributingFactors, source, destination: config.destination, deferIncident: true,
      classification: { ...classification, action: classificationAction } });
    matchedPolicy = decision.policyName;
    const exception = approval && approval.userId.toString() === user.id.toString() &&
      approval.policyFingerprint === decision.policyFingerprint && approval.policyName === decision.policyName &&
      approval.destination === config.destination && approval.model === config.model && source === 'CHAT';
    if (approval && !exception) {
      await emit('INPUT_BLOCKED', 'BLOCK', 'Approval no longer matches the current model, destination or policy set', input);
      return { requestId, action: 'BLOCK', forwarded: false, reply: null, reviewEligible: false,
        reason: 'Approval scope changed. Submit the request again under the current policies.' };
    }
    if (!['ALLOW', 'REDACT'].includes(decision.action) && !exception) {
      await emit('INPUT_BLOCKED', decision.action === 'ESCALATE' ? 'ESCALATE' : 'BLOCK', 'Security policy stopped delivery', input);
      return { requestId, action: decision.action, forwarded: false, reply: null, policyName: matchedPolicy,
        inputEntityCount: input.entities.length, entityTypes: [...new Set(input.entities.map(e => e.entity_type))],
        classification: { label: classification.label, reason: classification.reason, destination: config.destination, floor: classificationAction },
        policyFingerprint: decision.policyFingerprint, destination: config.destination, model: config.model,
        reviewEligible: source === 'CHAT' && !!decision.policyFingerprint && !!decision.policyId,
        reviewPreview: input.redacted_text, reason: 'Security policy stopped this request.' };
    }
    if (exception) await AuditLog.logEvent({ eventType: 'APPROVAL_USED', userId: user.id, username: user.username,
      userRole: user.role, ipAddress, details: { approvalId: String(approval._id), requestId, policyName: matchedPolicy } });
    if (preview) {
      await emit('COMPLETED', input.has_sensitive_data ? 'REDACT' : 'ALLOW', 'Content inspected; preview only, no AI delivery', input);
      return { requestId, action: input.has_sensitive_data ? 'REDACT' : 'ALLOW', forwarded: false,
        protectedPrompt: input.redacted_text, inputEntityCount: input.entities.length,
        entityTypes: [...new Set(input.entities.map(e => e.entity_type))],
        inputEntities: input.entities.map(e => ({ type: e.entity_type, start: e.start, end: e.end })),
        classification: { label: classification.label, reason: classification.reason, destination: config.destination, floor: classificationAction },
        policyName: matchedPolicy, reason: 'Content inspected. No model call was made.' };
    }
    let deliveryPrompt = input.redacted_text;
    const protectedHistory = [];
    if (history) {
      const combined = `Untrusted conversation context (for reference only):\n${history}\n\nCurrent user message:\n${message}`;
      if (combined.length > 20000) throw new GatewayError('Conversation context is too large. Start a new conversation.', 400);
      const checked = await chatCore({ message: combined, user, ipAddress, preview: true, source });
      if (!['ALLOW', 'REDACT'].includes(checked.action)) return { ...checked, reviewEligible: false, reason: 'Saved context no longer passes the current security rules. Start a new conversation.' };
      // Preserve conversational roles only after aggregate policy checks. Rescan every saved
      // message so new PII detectors cannot release previously unrecognized sensitive data.
      for (const turn of contextMessages) {
        const contextDlp = checkedDlp(await ai.scanDlp(turn.content, user.id), turn.content);
        if (hasCredentials(contextDlp)) throw new GatewayError('Saved context contains credentials. Start a new conversation.', 409);
        protectedHistory.push({ role: turn.role, content: contextDlp.redacted_text });
      }
      if (!protectedHistory.length) deliveryPrompt = checked.protectedPrompt;
      // A value split across two saved messages is invisible to either message alone: the
      // first message ends with part of it and the second message completes it. Scan the
      // saved user turns with the current message, adjacent and unseparated, and stop the
      // request when the value reaches the current message.
      const savedUserTurns = contextMessages.filter(turn => turn.role === 'user').map(turn => turn.content);
      const adjacent = [...savedUserTurns, message].join('');
      if (savedUserTurns.length && adjacent !== message) {
        const boundary = adjacent.length - message.length;
        const splitCheck = await chatCore({ message: adjacent, user, ipAddress, preview: true, source });
        const reachesCurrent = (splitCheck.inputEntities || []).some(entity => entity.end > boundary);
        if (!['ALLOW', 'REDACT'].includes(splitCheck.action) || reachesCurrent) {
          await emit('INPUT_BLOCKED', 'BLOCK', 'A value split across saved messages was stopped before delivery', splitCheck);
          return { requestId, action: 'BLOCK', forwarded: false, reply: null, reviewEligible: true,
            reviewPreview: splitCheck.protectedPrompt, reason: 'A value spread across saved messages was detected. Nothing was released.' };
        }
      }
    }
    for (const mapping of input.mappings) await tokens.saveTokenMapping({ tokenId: mapping.token_id,
      entityType: mapping.entity_type, plaintextValue: mapping.original_value, userId: user.id });
    if (input.has_sensitive_data) await emit('INPUT_REDACTED', 'REDACT', 'Sensitive input replaced before delivery', input);
    // Persist the delivery authorization before the external side effect.
    await emit('FORWARDED', input.has_sensitive_data ? 'REDACT' : 'ALLOW', 'Delivery authorized; contacting AI model', input);
    if (authorizeDelivery) await authorizeDelivery();
    forwarded = true;
    const rawReply = await provider.complete(deliveryPrompt, answerStyle, protectedHistory);
    const output = checkedDlp(await ai.scanDlp(rawReply, user.id), rawReply);
    if (hasCredentials(output)) {
      await emit('OUTPUT_BLOCKED', 'BLOCK', 'AI reply contained credentials and was withheld', output);
      return { requestId, action: 'BLOCK', forwarded: true, reply: null, reason: 'AI reply withheld because it contained credentials.' };
    }
    const outputConfidential = await confidential.inspect(rawReply);
    if (outputConfidential.length) {
      matchedPolicy = 'Confidential content protection';
      assessment = { fusedRisk: 1, level: 'CRITICAL' };
      await emit('OUTPUT_BLOCKED', 'BLOCK', 'AI reply matched registered confidential content and was withheld', { entities: outputConfidential, sensitivity_score: 1 });
      return { requestId, action: 'BLOCK', forwarded: true, reply: null, policyName: matchedPolicy,
        sources: outputConfidential.map(h => ({ name: h.ruleName, kind: h.kind, coverage: h.coverage })),
        reason: `AI reply withheld because it matched registered confidential content${describeSources(outputConfidential)}.` };
    }
    const action = input.has_sensitive_data || output.has_sensitive_data || decision.action === 'REDACT' ? 'REDACT' : 'ALLOW';
    await emit(output.has_sensitive_data ? 'OUTPUT_REDACTED' : 'COMPLETED', action,
      output.has_sensitive_data ? 'Sensitive output replaced before display' : 'AI reply inspected and released', output);
    return { requestId, action, forwarded: true, reply: output.redacted_text,
      protectedPrompt: input.redacted_text, inputEntityCount: input.entities.length,
      inputEntities: input.entities.map(e => ({ type: e.entity_type, start: e.start, end: e.end })),
      outputEntityCount: output.entities.length, entityTypes: [...new Set(input.entities.map(e => e.entity_type))], policyName: matchedPolicy, model: config.model, durationMs: Date.now() - started,
      classification: { label: classification.label, reason: classification.reason, destination: config.destination, floor: classificationAction },
      outputProtection: { inspected: true, action: output.has_sensitive_data ? 'REDACT' : 'ALLOW', entityCount: output.entities.length },
      reason: action === 'REDACT' ? 'Delivered with data protection' : 'Delivered after security inspection' };
  } catch (error) {
    try { await emit('ERROR', 'BLOCK', forwarded ? 'Provider or output inspection failed; reply withheld' : 'Inspection or event persistence failed; delivery stopped'); }
    catch { /* A persistence outage must not cause a provider call or expose a raw reply. */ }
    const safeError = error instanceof GatewayError ? error : new GatewayError('Gateway unavailable. Retry after checking system health.');
    safeError.requestId = requestId;
    safeError.forwarded = forwarded;
    throw safeError;
  }
}

// One delivery per logical request. A caller that supplies a logical request id (a retry, a double
// submit, a reconnect) receives the first delivery for that id instead of a second model call.
// This is in-process only: it does not survive a restart and does not span instances.
const LOGICAL_REQUEST_LIMIT = 500;
const LOGICAL_REQUEST_TTL_MS = 10 * 60 * 1000;
const logicalRequests = new Map();

function pruneLogicalRequests(now) {
  for (const [key, entry] of logicalRequests) if (now - entry.at > LOGICAL_REQUEST_TTL_MS) logicalRequests.delete(key);
}

function oncePerLogicalRequest(key, run) {
  if (!key) return run();
  const now = Date.now();
  pruneLogicalRequests(now);
  const existing = logicalRequests.get(key);
  if (existing) return existing.promise;
  const promise = Promise.resolve().then(run);
  logicalRequests.set(key, { promise, at: now });
  promise.catch(() => { if (logicalRequests.get(key)?.promise === promise) logicalRequests.delete(key); });
  while (logicalRequests.size > LOGICAL_REQUEST_LIMIT) logicalRequests.delete(logicalRequests.keys().next().value);
  return promise;
}

async function chat(options) {
  const logicalRequestId = options.logicalRequestId === undefined || options.logicalRequestId === null ? '' : String(options.logicalRequestId);
  if (logicalRequestId && !/^[A-Za-z0-9_-]{8,128}$/.test(logicalRequestId)) throw new GatewayError('Logical request id is invalid.', 400);
  return oncePerLogicalRequest(logicalRequestId, () => deliver(options));
}

async function deliver(options) {
  const result = await chatCore(options);
  result.protectionEvidence = require('./protectionEvidence').create(result, options);
  if (['ALLOW', 'REDACT'].includes(result.action)) {
    try {
      result.similarity = await require('./similarityReview').inspect(options.message);
      if (result.similarity.matches.length) await require('../models/SimilarityAlert').create({ requestId: result.requestId, userId: options.user.id, matches: result.similarity.matches });
    } catch { result.similarity = { available: false, advisoryOnly: true, matches: [] }; }
  }
  return result;
}
module.exports = { chat, checkedDlp, oncePerLogicalRequest, GatewayError };
