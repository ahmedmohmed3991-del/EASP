// Audio quality gate for the voice verdict.
//
// A deepfake score only means something if there was enough audio to judge. A clip that is too short,
// too noisy or clipped has no trustworthy score, so it gets its own verdict, CANNOT_VERIFY, instead of
// being reported as a clean human voice. The measurements come from the uploaded WAV itself; when the
// upload is not a 16-bit PCM WAV only the duration the pipeline reported can be checked. The noise
// measure is the gap between the quietest and the loudest 20 ms frames, which is what a speech
// recording has and a flat hiss does not.

const MIN_DURATION_SEC = 1.2;
const MIN_SNR_DB = 8;
const MAX_CLIPPING_RATIO = 0.01;
const MIN_SAMPLE_RATE = 8000;
const FRAME_MS = 20;

function readWav(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buffer.length) {
      fmt = { audioFormat: buffer.readUInt16LE(body), channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4), bitsPerSample: buffer.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      data = { offset: body, length: Math.max(0, Math.min(size, buffer.length - body)) };
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || !data || fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16 || !fmt.sampleRate || !fmt.channels) return null;
  return { ...fmt, data };
}

function measureWav(buffer, wav) {
  const frameBytes = 2 * wav.channels;
  const totalFrames = Math.floor(wav.data.length / frameBytes);
  const frameLength = Math.max(1, Math.round((wav.sampleRate * FRAME_MS) / 1000));
  const rms = [];
  let clipped = 0;
  let samples = 0;
  const last = wav.data.offset + wav.data.length;
  for (let start = 0; start < totalFrames; start += frameLength) {
    const end = Math.min(totalFrames, start + frameLength);
    let sum = 0;
    let count = 0;
    for (let frame = start; frame < end; frame += 1) {
      const at = wav.data.offset + frame * frameBytes;
      if (at + 1 >= last) break;
      const value = buffer.readInt16LE(at);
      if (value >= 32700 || value <= -32700) clipped += 1;
      sum += value * value;
      count += 1;
      samples += 1;
    }
    if (count > 0) rms.push(Math.sqrt(sum / count));
  }
  const sorted = rms.slice().sort((a, b) => a - b);
  const pick = fraction => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] : 0);
  const noise = pick(0.1);
  const speech = pick(0.9);
  const snrDb = noise > 0 ? 20 * Math.log10(speech / noise) : (speech > 0 ? 60 : 0);
  return { durationSec: totalFrames / wav.sampleRate, sampleRate: wav.sampleRate,
    clippingRatio: samples ? clipped / samples : 0, snrDb: Number.isFinite(snrDb) ? Math.min(snrDb, 60) : 60 };
}

function assess({ buffer = null, durationSeconds = null } = {}) {
  const wav = readWav(buffer);
  const measured = wav ? measureWav(buffer, wav) : null;
  const duration = measured ? measured.durationSec : (Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : null);
  const reasons = [];
  if (duration === null) reasons.push('The length of the recording could not be read.');
  else if (duration < MIN_DURATION_SEC) reasons.push(`Only ${duration.toFixed(2)}s of audio; at least ${MIN_DURATION_SEC}s is needed to judge a voice.`);
  if (measured && measured.sampleRate < MIN_SAMPLE_RATE) reasons.push(`Sampled at ${measured.sampleRate} Hz; ${MIN_SAMPLE_RATE} Hz or more is needed.`);
  if (measured && measured.snrDb < MIN_SNR_DB) reasons.push(`Speech sits only ${measured.snrDb.toFixed(1)} dB above the background; ${MIN_SNR_DB} dB or more is needed.`);
  if (measured && measured.clippingRatio > MAX_CLIPPING_RATIO) reasons.push(`${(measured.clippingRatio * 100).toFixed(1)}% of samples are clipped; the recording is distorted.`);
  return { analysable: reasons.length === 0, reasons,
    metrics: { durationSeconds: duration, sampleRate: measured?.sampleRate ?? null,
      snrDb: measured?.snrDb ?? null, clippingRatio: measured?.clippingRatio ?? null },
    measured: Boolean(measured) };
}

// The verdict the rest of the system sees. A clip we could not judge is never reported as clean, and
// the risk floor keeps an unjudged clip from reading as low risk downstream.
function resolveVerdict({ pipelineVerdict = null, spoofScore = null, quality } = {}) {
  if (quality?.analysable) {
    return { verdict: pipelineVerdict || 'AUTHENTIC_HUMAN', cannotVerify: false, reasons: [], voiceScore: spoofScore ?? 0 };
  }
  return { verdict: 'CANNOT_VERIFY', cannotVerify: true, reasons: quality?.reasons || [],
    voiceScore: Math.max(Number.isFinite(spoofScore) ? spoofScore : 0, 0.5) };
}

module.exports = { MIN_DURATION_SEC, MIN_SNR_DB, MAX_CLIPPING_RATIO, MIN_SAMPLE_RATE, readWav, assess, resolveVerdict };
