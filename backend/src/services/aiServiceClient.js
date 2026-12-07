// Internal AI transport: failures never become synthetic successful results.
const axios = require('axios');
const FormData = require('form-data');
const env = require('../config/env');
const contract = require('./aiContract');
const client = axios.create({ baseURL: env.AI_SERVICE_URL, timeout: 8000,
  headers: process.env.AI_SERVICE_TOKEN ? { 'X-Service-Token': process.env.AI_SERVICE_TOKEN } : {} });
async function call(path, body, valid, options = {}) {
  try {
    const response = body === undefined ? await client.get(path, options) : await client.post(path, body, options);
    if (response.data?.status !== 'success' || !valid(response.data.data)) return { success: false };
    return { success: true, data: response.data.data };
  } catch { return { success: false }; }
}
const scanDlp = (text, userId = 'anonymous') => require('./dlpTransport').scan(client, contract.dlp, text, userId);
const probeDlp = (text, userId) => require('./dlpTransport').scan(client, contract.dlp, text, userId, { timeout: 1800 });
const classifyNlp = text => call('/nlp/classify', { text }, contract.nlp);
const extractDocument = (buffer, format) => call('/documents/extract', { content: buffer.toString('base64'), format },
  data => typeof data?.text === 'string' && data.text.trim().length > 0 && Array.from(data.text).length <= 18000,
  { timeout: 125000, maxBodyLength: 3 * 1024 * 1024, maxContentLength: 1024 * 1024 });
async function analyzeAudioPipeline(buffer, filename = 'call.wav', speakerProfileId = null) {
  const form = new FormData();
  form.append('file', buffer, { filename, contentType: 'audio/wav' });
  if (speakerProfileId) form.append('speaker_profile_id', speakerProfileId);
  return call('/audio/analyze', form, contract.audio, { headers: form.getHeaders(), timeout: 120000,
    maxBodyLength: 26 * 1024 * 1024, maxContentLength: 50 * 1024 * 1024 });
}
const getSpeakerProfiles = () => call('/audio/speaker-profiles', undefined, Array.isArray);
async function transcribeDraft(buffer) {
  const form = new FormData();
  form.append('file', buffer, { filename: 'recording.wav', contentType: 'audio/wav' });
  return call('/audio/transcribe', form, data => data?.success === true && data.model_loaded === true &&
    typeof data.transcript === 'string' && data.transcript.trim().length > 0 && data.transcript.length <= 8000,
  { headers: form.getHeaders(), timeout: 120000, maxBodyLength: 2 * 1024 * 1024, maxContentLength: 128 * 1024 });
}
async function checkHealth() {
  try { const res = await client.get('/health'); return { reachable: true, data: res.data }; }
  catch { return { reachable: false, error: 'AI service unavailable' }; }
}
const pdfDocument = (buffer, mode, regions = []) => call('/documents/pdf', { content: buffer.toString('base64'), mode, regions },
  data => mode === 'inspect' ? typeof data?.text === 'string' && Array.isArray(data.pages) && Array.isArray(data.boxes) : typeof data?.pdf === 'string',
  { timeout: 125000, maxBodyLength: 3 * 1024 * 1024, maxContentLength: 24 * 1024 * 1024 });
const workbook = body => call('/documents/workbook', body,
  data => body.mode === 'inspect' ? Array.isArray(data?.sheets) : typeof data?.content === 'string',
  { timeout: 50000, maxBodyLength: 3 * 1024 * 1024, maxContentLength: 4 * 1024 * 1024 });
const embed = text => call('/similarity/embed', { text }, data => typeof data?.revision === 'string' && Array.isArray(data?.vectors) && data.vectors.length > 0 && data.vectors.length <= 64 && data.vectors.every(v => Array.isArray(v) && v.length === 384 && v.every(Number.isFinite)), { timeout: 45000, maxContentLength: 2 * 1024 * 1024 });
module.exports = { scanDlp, probeDlp, classifyNlp, extractDocument, pdfDocument, workbook, embed, analyzeAudioPipeline, transcribeDraft, getSpeakerProfiles, checkHealth };
