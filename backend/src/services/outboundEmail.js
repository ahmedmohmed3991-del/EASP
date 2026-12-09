// Outbound email DLP for a controlled local submission gateway.
//
// This is NOT mail interception. Nothing here reads Outlook, Gmail or any other mailbox, and no mail
// client is connected. The sender submits a message they are about to send to this gateway, the gateway
// inspects it, and it answers with a decision and a receipt. Sending stays with the sender.

const RANK = { ALLOW: 0, REDACT: 1, ESCALATE: 2, BLOCK: 3 };
const MODE = 'LOCAL_SUBMISSION';
const INTERCEPTION = 'NONE';
const MAX_RECIPIENTS = 20;
const MAX_SUBJECT = 200;
const MAX_BODY = 20000;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

function addresses(value, field) {
  if (value === undefined || value === null || value === '') return [];
  const list = Array.isArray(value) ? value : String(value).split(',');
  const cleaned = list.map(item => String(item).trim()).filter(Boolean);
  if (cleaned.length > MAX_RECIPIENTS) throw new Error(`Use at most ${MAX_RECIPIENTS} ${field} recipients`);
  for (const address of cleaned) if (address.length > 254 || !EMAIL.test(address)) throw new Error(`One of the ${field} addresses is not a valid email address`);
  return cleaned;
}

function validate(input = {}) {
  const keys = Object.keys(input);
  if (keys.some(key => !['to', 'cc', 'subject', 'body', 'justification'].includes(key))) throw new Error('Unsupported field in the submission');
  const to = addresses(input.to, 'to');
  if (!to.length) throw new Error('Add at least one recipient');
  const cc = addresses(input.cc, 'cc');
  if (typeof input.subject !== 'string' || input.subject.length > MAX_SUBJECT) throw new Error(`Use a subject up to ${MAX_SUBJECT} characters`);
  if (typeof input.body !== 'string' || !input.body.trim()) throw new Error('Add the message body');
  if (input.body.length > MAX_BODY) throw new Error(`Keep the body under ${MAX_BODY} characters`);
  return { to, cc, subject: input.subject, body: input.body, justification: input.justification };
}

function domains(addresses) {
  return [...new Set(addresses.map(address => address.slice(address.lastIndexOf('@') + 1).toLowerCase()))];
}

// The decision the sender is shown. The destination is always external because email leaves the
// organisation; the content classification supplies a floor that the rules may tighten, never weaken.
function assess({ entities = [], confidentialHits = [], floor = null, destination = 'external' } = {}) {
  const reasons = [];
  let action = 'ALLOW';
  const raise = (next, reason) => {
    if (RANK[next] > RANK[action]) action = next;
    if (reason) reasons.push(reason);
  };
  if (confidentialHits.length) {
    const named = confidentialHits.filter(hit => hit.ruleName).map(hit => hit.ruleName);
    raise('BLOCK', `The message reproduces registered confidential content${named.length ? ` from ${named.join(', ')}` : ''}.`);
  }
  const credentials = entities.filter(entity => entity.category === 'CREDENTIAL');
  if (credentials.length) raise('BLOCK', `${credentials.length} credential value${credentials.length === 1 ? '' : 's'} in the message.`);
  const personal = entities.filter(entity => entity.category !== 'CREDENTIAL');
  if (personal.length) raise('REDACT', `${personal.length} personal or financial value${personal.length === 1 ? '' : 's'} in the message.`);
  if (floor) raise(floor, null);
  if (action === 'ALLOW') reasons.push('No sensitive or confidential content was found in the message.');
  return { action, reasons, destination };
}

function receipt({ submissionId, user, recipients, cc, decision, entities, confidentialHits, sensitivityScore, policyName, bodyHash, subjectHash, exposure }) {
  return {
    submissionId,
    mode: MODE,
    interception: INTERCEPTION,
    statement: 'Submitted to the local gateway by the sender. Mailboxes are not read and nothing is sent by the platform.',
    decision,
    reasons: decision.reasons,
    recipientDomains: domains([...recipients, ...cc]),
    recipientCount: recipients.length + cc.length,
    entityCount: entities.length,
    entityTypes: [...new Set(entities.map(entity => entity.entity_type))],
    confidentialSources: confidentialHits.map(hit => ({ name: hit.ruleName || null, coverage: hit.coverage ?? null })),
    sensitivityScore,
    policyName: policyName || null,
    subjectHash,
    bodyHash,
    exposure: exposure || null,
    submittedBy: user.username,
    submittedAt: new Date().toISOString()
  };
}

module.exports = { RANK, MODE, INTERCEPTION, MAX_RECIPIENTS, validate, domains, assess, receipt };
