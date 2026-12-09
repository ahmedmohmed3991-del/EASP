// Sensitive action protection.
//
// A high-risk operation is created locked and stays locked until an independent authorizer approves
// it. The voice verdict is recorded as evidence and is never a key: a genuine verdict does not
// unlock the action, and a spoof or unverifiable verdict does not change the state either.

const HIGH_RISK_ACTIONS = ['PAYMENT_TRANSFER', 'CREDENTIAL_RESET', 'POLICY_CHANGE', 'DATA_EXPORT'];
const AUTHORIZER_ROLES = ['Analyst', 'Administrator'];
const MIN_VALIDITY = 1;
const MAX_VALIDITY = 60;
const DEFAULT_VALIDITY = 10;

function isProtected(action) {
  return HIGH_RISK_ACTIONS.includes(action);
}

function lockRequest({ action, voice = null }) {
  if (!isProtected(action)) throw Error('Not a protected action');
  const verdict = voice?.verdict || 'NOT_ANALYSED';
  return {
    status: 'LOCKED',
    action,
    voiceVerdict: verdict,
    voiceScore: Number.isFinite(voice?.score) ? voice.score : null,
    independentAuthorizationRequired: true,
    reason: 'High-risk action stays locked until an independent authorization, whatever the voice verdict.'
  };
}

function authorize({ requester, authorizer, minutes = DEFAULT_VALIDITY, now = Date.now() }) {
  if (!requester?.id || !authorizer?.id) return { ok: false, reason: 'Identity is required' };
  if (String(requester.id) === String(authorizer.id)) return { ok: false, reason: 'The requester cannot authorize their own action' };
  if (!AUTHORIZER_ROLES.includes(authorizer.role)) return { ok: false, reason: 'Only an analyst or administrator can authorize this action' };
  if (!Number.isInteger(minutes) || minutes < MIN_VALIDITY || minutes > MAX_VALIDITY) {
    return { ok: false, reason: `Choose a validity from ${MIN_VALIDITY} to ${MAX_VALIDITY} minutes` };
  }
  return { ok: true, validUntil: new Date(now + minutes * 60000) };
}

function canExecute({ action, requester, actor, status, validUntil, now = Date.now() }) {
  if (!isProtected(action)) return { ok: false, reason: 'Not a protected action' };
  if (status !== 'AUTHORIZED') return { ok: false, reason: 'The action is still locked; an independent authorization is required' };
  if (!validUntil || new Date(validUntil).getTime() <= now) return { ok: false, reason: 'The authorization has expired' };
  if (String(requester) !== String(actor)) return { ok: false, reason: 'Only the requester can execute the authorized action' };
  return { ok: true };
}

module.exports = { HIGH_RISK_ACTIONS, AUTHORIZER_ROLES, DEFAULT_VALIDITY, isProtected, lockRequest, authorize, canExecute };
