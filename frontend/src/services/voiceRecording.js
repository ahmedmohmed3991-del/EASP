export function encodeWav(samples) {
  if (samples.length < 8000 || samples.length > 960000) throw new Error('Record between half a second and 60 seconds of audio.');
  const buffer = new ArrayBuffer(44 + samples.length * 2), view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => { const s = Math.max(-1, Math.min(1, sample)); view.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true); });
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function recordingToWav(blob) {
  if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('Invalid recording. Please record again.');
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (decoded.duration < 0.5 || decoded.duration > 61) throw new Error('Record between half a second and 60 seconds of audio.');
    const offline = new OfflineAudioContext(1, Math.min(960000, Math.floor(decoded.duration * 16000)), 16000);
    const source = offline.createBufferSource(); source.buffer = decoded; source.connect(offline.destination); source.start();
    return encodeWav((await offline.startRendering()).getChannelData(0));
  } finally { await context.close(); }
}
