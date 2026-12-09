// Interactive coaching: what the platform tells the person who was stopped, and the justification it
// records when they choose to continue. Nothing here decides anything; it explains a decision that was
// already made and writes the person's own words into the audit chain.

const crypto = require('node:crypto');

const MIN_JUSTIFICATION = 20;
const MAX_JUSTIFICATION = 1000;

function plan({ decision = 'ALLOW', reasons = [], entityTypes = [], confidentialSources = [], channel = 'chat' } = {}) {
  const named = confidentialSources.filter(source => source?.name)
    .map(source => `${source.name}${source.coverage ? ` (${Math.round(source.coverage * 100)}% of it)` : ''}`);
  const types = [...new Set(entityTypes)].filter(Boolean);
  const why = [...reasons];
  if (named.length) why.push(`The passage comes from a registered document: ${named.join(', ')}.`);
  if (types.length) why.push(`Values found: ${types.join(', ')}.`);
  const whatToDo = [];
  const safer = [];
  if (decision === 'BLOCK') {
    whatToDo.push('Remove the registered content or the credential from the message.');
    whatToDo.push('Check it again before it leaves; a blocked message is never returned to you.');
    safer.push('Send a summary in your own words instead of the document text.');
    safer.push('Share the document through a channel your administrator has approved.');
  } else if (decision === 'REDACT') {
    whatToDo.push('Send the version with the replaced values, which is shown below the decision.');
    whatToDo.push('If the recipient needs the real values, use a channel your administrator has approved.');
    safer.push('Replace a national ID or account number with the last four digits.');
  } else if (decision === 'ESCALATE') {
    whatToDo.push('A reviewer will look at this before it goes out.');
    whatToDo.push('Add a justification so the reviewer knows why the message is needed.');
    safer.push('Narrow the message to what the recipient actually needs.');
  } else {
    whatToDo.push('Nothing was found that needs changing.');
    safer.push('Keep the message free of credentials and registered documents.');
  }
  const requiresJustification = decision === 'BLOCK' || decision === 'ESCALATE';
  return { decision, channel, why, whatToDo, safer, requiresJustification,
    justificationPrompt: requiresJustification
      ? 'Explain in one or two sentences why this message has to go out with this content.'
      : null,
    limits: { min: MIN_JUSTIFICATION, max: MAX_JUSTIFICATION } };
}

function validateJustification(value) {
  if (typeof value !== 'string') throw new Error('Write a justification as text');
  const text = value.trim();
  if (text.length < MIN_JUSTIFICATION) throw new Error(`A justification needs at least ${MIN_JUSTIFICATION} characters`);
  if (text.length > MAX_JUSTIFICATION) throw new Error(`Keep the justification under ${MAX_JUSTIFICATION} characters`);
  return text;
}

// The person's own words, hashed and appended to the audit chain with the decision they explain.
async function record({ user, ipAddress = 'unknown', submissionType = 'MESSAGE', submissionId, decision, justification, riskScore = 0 }) {
  const text = validateJustification(justification);
  const digest = crypto.createHash('sha256').update(text).digest('hex');
  const Audit = require('../models/AuditLog');
  const entry = await Audit.logEvent({ eventType: 'COACHING_JUSTIFICATION', userId: user.id, username: user.username,
    userRole: user.role, ipAddress, actionTaken: decision, riskScore,
    details: { submissionType, submissionId, decision, justificationLength: text.length,
      justificationSha256: digest, justification: text } });
  return { id: String(entry._id), hash: entry.hash ?? null, justificationSha256: digest,
    recordedAt: entry.timestamp ? new Date(entry.timestamp).toISOString() : new Date().toISOString() };
}

module.exports = { plan, validateJustification, record, MIN_JUSTIFICATION, MAX_JUSTIFICATION };
