// Cannot-Verify: a clip that is too short, too noisy or distorted is never reported as a clean voice.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const quality = require('../src/services/voiceQuality');
const mfa = require('../src/services/adaptiveMfa');
const rules = require('../src/services/sensitiveAction');

function wav(seconds, sampleRate, sample) {
  const frames = Math.round(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + frames * 2, 4); buffer.write('WAVE', 8);
  buffer.write('fmt ', 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28); buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i += 1) buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample(i, sampleRate)))), 44 + i * 2);
  return buffer;
}
// Speech-like: 250 ms of sound, 250 ms of near silence, tiny noise floor.
const speech = (i, rate) => {
  const on = Math.floor((i / rate) * 2) % 2 === 0;
  return (on ? 12000 * Math.sin((2 * Math.PI * 220 * i) / rate) : 0) + ((i * 37) % 11) - 5;
};
const hiss = () => Math.round(((Math.random() * 2) - 1) * 9000);
const clipped = (i) => (((i * 7919) % 32767) > 16383 ? 32767 : -32768);

test('a normal speech clip is analysable and keeps the pipeline verdict', () => {
  const clip = wav(3, 16000, speech);
  const assessed = quality.assess({ buffer: clip });
  assert.equal(assessed.analysable, true);
  assert.deepEqual(assessed.reasons, []);
  assert.equal(assessed.metrics.durationSeconds, 3);
  assert.equal(assessed.metrics.sampleRate, 16000);
  assert.ok(assessed.metrics.snrDb > 8);
  const resolved = quality.resolveVerdict({ pipelineVerdict: 'AUTHENTIC_HUMAN', spoofScore: 0.06, quality: assessed });
  assert.equal(resolved.verdict, 'AUTHENTIC_HUMAN');
  assert.equal(resolved.cannotVerify, false);
  assert.equal(resolved.voiceScore, 0.06);
});

test('too short, too noisy, distorted and low-rate clips cannot be verified', () => {
  const short = quality.assess({ buffer: wav(0.6, 16000, speech) });
  assert.equal(short.analysable, false);
  assert.match(short.reasons.join(' '), /Only 0\.60s of audio/);

  const noisy = quality.assess({ buffer: wav(3, 16000, hiss) });
  assert.equal(noisy.analysable, false);
  assert.match(noisy.reasons.join(' '), /above the background/);

  const distorted = quality.assess({ buffer: wav(3, 16000, clipped) });
  assert.equal(distorted.analysable, false);
  assert.match(distorted.reasons.join(' '), /clipped/);

  const lowRate = quality.assess({ buffer: wav(3, 4000, speech) });
  assert.equal(lowRate.analysable, false);
  assert.match(lowRate.reasons.join(' '), /Sampled at 4000 Hz/);
});

test('a non-WAV upload is judged on the duration the pipeline reported', () => {
  const encoded = Buffer.from('ID3\u0004 fake mp3 payload for the length check');
  assert.equal(quality.assess({ buffer: encoded, durationSeconds: 0.4 }).analysable, false);
  assert.equal(quality.assess({ buffer: encoded, durationSeconds: 6 }).analysable, true);
  assert.equal(quality.assess({ buffer: encoded }).analysable, false, 'no length at all cannot be judged');
  assert.equal(quality.assess({ buffer: encoded }).measured, false);
});

test('an unjudged clip is never reported as clean, whatever the model said', () => {
  const assessed = quality.assess({ buffer: wav(0.4, 16000, speech) });
  const resolved = quality.resolveVerdict({ pipelineVerdict: 'AUTHENTIC_HUMAN', spoofScore: 0.03, quality: assessed });
  assert.equal(resolved.verdict, 'CANNOT_VERIFY');
  assert.equal(resolved.cannotVerify, true);
  assert.ok(resolved.reasons.length > 0);
  assert.ok(resolved.voiceScore >= 0.5, 'an unjudged clip must not read as low risk downstream');
});

test('a cannot-verify voice unlocks nothing: the action stays locked and needs the strictest code', () => {
  const locked = rules.lockRequest({ action: 'PAYMENT_TRANSFER', voice: { verdict: 'CANNOT_VERIFY', score: 0.02 } });
  assert.equal(locked.status, 'LOCKED');
  assert.equal(locked.independentAuthorizationRequired, true);
  const requirement = mfa.requirementFor({ voiceScore: 0.02, verdict: 'CANNOT_VERIFY' });
  assert.equal(requirement.level, 'TOTP_AND_AUTHORIZATION');
  assert.equal(requirement.requiresIndependentAuthorization, true);
  assert.equal(mfa.satisfied({ requirement, mfaEnabled: false }).code, 'MFA_REQUIRED');
});

test('the call-analysis endpoint reports CANNOT_VERIFY for a clip it cannot judge', async t => {
  const { after } = require('node:test');
  const jwt = require('jsonwebtoken');
  const env = require('../src/config/env');
  const app = require('../src/server');
  const User = require('../src/models/User');
  const Audit = require('../src/models/AuditLog');
  const aiClient = require('../src/services/aiServiceClient');
  const policyEngine = require('../src/services/policyEngine');

  const server = app.listen(0, '127.0.0.1');
  after(() => server.close());
  const analyst = { _id: '507f1f77bcf86cd799439031', username: 'analyst', email: 'a@example.test', role: 'Analyst', isActive: true, mfaEnabled: false, authVersion: 0 };
  t.mock.method(User, 'findById', async () => analyst);
  t.mock.method(Audit, 'logEvent', async () => ({ _id: 'audit-1' }));
  // The policy engine is stubbed; what matters here is the floor the route hands it.
  const seen = [];
  t.mock.method(policyEngine, 'evaluatePolicy', async args => {
    seen.push(args);
    return { action: args.classification?.action || 'ALLOW', policyName: 'Baseline', incidentId: null, auditLogId: 'audit-1' };
  });
  const pipeline = score => ({
    success: true,
    data: {
      engine_mode: 'local',
      voice_deepfake: { success: true, model_loaded: true, spoof_score: score, is_deepfake: false, verdict: 'AUTHENTIC_HUMAN', confidence: 'HIGH' },
      transcription: { success: true, transcript: 'transfer the money now', language: 'en', duration_seconds: 0.4 },
      social_engineering: { social_engineering_score: 0.1, threats_detected: [] },
      dlp: { sensitivity_score: 0, redacted_text: 'transfer the money now', has_sensitive_data: false, entities: [], mappings: [] }
    }
  });
  t.mock.method(aiClient, 'analyzeAudioPipeline', async () => pipeline(0.02));

  const send = async buffer => {
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
    const form = new FormData();
    form.append('audio', new Blob([buffer], { type: 'audio/wav' }), 'call.wav');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/security/analyze-call`, { method: 'POST',
      headers: { Authorization: `Bearer ${jwt.sign({ userId: analyst._id, authVersion: 0 }, env.JWT_SECRET)}` }, body: form });
    return { code: response.status, body: await response.json() };
  };

  const short = await send(wav(0.4, 16000, speech));
  assert.equal(short.code, 200);
  assert.equal(short.body.data.voiceDeepfake.verdict, 'CANNOT_VERIFY');
  assert.equal(short.body.data.voiceDeepfake.cannotVerify, true);
  assert.equal(short.body.data.voiceDeepfake.isDeepfake, false);
  assert.ok(short.body.data.voiceDeepfake.quality.reasons.length > 0);
  assert.equal(short.body.data.action, 'ESCALATE', 'an unjudged call goes to a human, it is not allowed');
  assert.deepEqual(seen[0].classification, { action: 'ESCALATE' }, 'the route asks the policy engine for an escalation floor');
  assert.match(short.body.data.policyReason, /could not be verified/);

  const usable = await send(wav(3, 16000, speech));
  assert.equal(usable.code, 200);
  assert.equal(usable.body.data.voiceDeepfake.verdict, 'AUTHENTIC_HUMAN');
  assert.equal(usable.body.data.voiceDeepfake.cannotVerify, false);
  assert.equal(usable.body.data.action, 'ALLOW');
  assert.equal(seen[1].classification, null, 'a judged clip is left to the normal policy');
  assert.ok(short.body.data.risk.score > usable.body.data.risk.score,
    'the unjudged clip must not read as lower risk than the same model score on usable audio');
});
