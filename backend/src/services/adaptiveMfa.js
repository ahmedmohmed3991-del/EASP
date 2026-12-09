// Risk-adaptive authentication, reusing the authenticator the account already has.
//
// The voice risk decides how much authentication an action needs: a low score leaves the session
// standing, an elevated score asks for a one-time code, and a high score or a voice that could not be
// judged asks for a one-time code as well. No voice signal at all leaves the base protection in place
// (a protected action is still locked until an independent authorization); this module only adds to it.

const NONE = 'NONE';
const TOTP = 'TOTP';
const TOTP_AND_AUTHORIZATION = 'TOTP_AND_AUTHORIZATION';

const ELEVATED_AT = 0.35;
const HIGH_AT = 0.70;
const ELEVATED_FRESH_MS = 5 * 60000;
const HIGH_FRESH_MS = 2 * 60000;

function requirementFor({ voiceScore = null, verdict = null } = {}) {
  const score = Number.isFinite(voiceScore) ? voiceScore : null;
  if (verdict === 'CANNOT_VERIFY') {
    return { level: TOTP_AND_AUTHORIZATION, requiresTotp: true, requiresIndependentAuthorization: true,
      freshWithinMs: HIGH_FRESH_MS, reason: 'The voice could not be judged, so the strongest requirement applies.' };
  }
  if (score === null) {
    return { level: NONE, requiresTotp: false, requiresIndependentAuthorization: false,
      freshWithinMs: 0, reason: 'No voice risk was reported; the action keeps its normal protection.' };
  }
  if (score >= HIGH_AT) {
    return { level: TOTP_AND_AUTHORIZATION, requiresTotp: true, requiresIndependentAuthorization: true,
      freshWithinMs: HIGH_FRESH_MS, reason: 'High voice risk: verify a one-time code within the last 2 minutes.' };
  }
  if (score >= ELEVATED_AT) {
    return { level: TOTP, requiresTotp: true, requiresIndependentAuthorization: false,
      freshWithinMs: ELEVATED_FRESH_MS, reason: 'Elevated voice risk: verify a one-time code within the last 5 minutes.' };
  }
  return { level: NONE, requiresTotp: false, requiresIndependentAuthorization: false,
    freshWithinMs: 0, reason: 'Low voice risk: the current session stands.' };
}

function satisfied({ requirement, mfaEnabled = false, mfaAt = null, now = Date.now() }) {
  if (!requirement?.requiresTotp) return { ok: true };
  if (!mfaEnabled) return { ok: false, code: 'MFA_REQUIRED', reason: 'Add an authenticator to this account before this action.' };
  const at = Number.isFinite(mfaAt) ? mfaAt : null;
  if (at === null || at > now + 30000 || now - at > requirement.freshWithinMs) {
    return { ok: false, code: 'MFA_STEP_UP', reason: `Verify an authenticator code within the last ${Math.round(requirement.freshWithinMs / 60000)} minutes.` };
  }
  return { ok: true };
}

module.exports = { NONE, TOTP, TOTP_AND_AUTHORIZATION, ELEVATED_AT, HIGH_AT, requirementFor, satisfied };
