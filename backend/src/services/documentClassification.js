const defaults = { PUBLIC: 'ALLOW', INTERNAL: 'REDACT', CONFIDENTIAL: 'BLOCK' };
function classify(text, entities = [], references = []) {
  if (references.length) return { label: 'CONFIDENTIAL', reason: 'Registered confidential reference matched', hardBlock: true };
  if (entities.some(e => e.category === 'CREDENTIAL')) return { label: 'CONFIDENTIAL', reason: 'Credential detected', hardBlock: true };
  if (/^\s*(?:(?:classification|sensitivity)\s*:\s*)?(?:confidential|strictly confidential|سري|سرّي)(?:\s|:|$)/imu.test(text)) return { label: 'CONFIDENTIAL', reason: 'Confidential marking detected', hardBlock: false };
  if (entities.length) return { label: 'INTERNAL', reason: 'Sensitive fields detected', hardBlock: false };
  if (/^\s*(?:(?:classification|sensitivity)\s*:\s*)?(?:internal(?: use only)?|داخلي)(?:\s|:|$)/imu.test(text)) return { label: 'INTERNAL', reason: 'Internal marking detected', hardBlock: false };
  return { label: 'PUBLIC', reason: 'No supported sensitive signal detected', hardBlock: false };
}
function decide(classification, entities, settings = defaults) {
  if (classification.hardBlock) return 'BLOCK';
  const action = settings[classification.label];
  if (!action) throw Error('Classification policy unavailable');
  // A marker alone gives no safe fields to redact; require analyst review instead.
  if (action === 'REDACT' && !entities.length) return 'ESCALATE';
  return action;
}
function validate(body) {
  if (!body || Object.keys(body).length !== 3 || Object.keys(body).some(k => !Object.hasOwn(defaults, k)) ||
      !['ALLOW', 'BLOCK', 'ESCALATE'].includes(body.PUBLIC) || !['REDACT', 'BLOCK', 'ESCALATE'].includes(body.INTERNAL) || !['BLOCK', 'ESCALATE'].includes(body.CONFIDENTIAL)) throw Error('Invalid monitored-file classification policy');
  return { PUBLIC: body.PUBLIC, INTERNAL: body.INTERNAL, CONFIDENTIAL: body.CONFIDENTIAL };
}
module.exports = { classify, decide, validate, defaults };
