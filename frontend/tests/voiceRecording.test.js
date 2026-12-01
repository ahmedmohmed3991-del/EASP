import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav } from '../src/services/voiceRecording.js';
test('recording encoding bounds duration and clamps PCM without wrapping', async () => {
  assert.throws(() => encodeWav(new Float32Array(7999)));
  assert.throws(() => encodeWav(new Float32Array(960001)));
  const samples = new Float32Array(8000); samples.set([-2, -1, 0, 1, 2]);
  const view = new DataView(await encodeWav(samples).arrayBuffer());
  assert.equal(view.getUint32(24, true), 16000);
  assert.deepEqual([0, 1, 2, 3, 4].map(i => view.getInt16(44 + i * 2, true)), [-32768, -32768, 0, 32767, 32767]);
});
