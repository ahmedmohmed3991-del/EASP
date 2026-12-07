// Runs synthetic cases through a real Express server, MongoDB, DLP and local Ollama.
const { spawn } = require('node:child_process');
const { freemem } = require('node:os');
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const cases = require('../tests/fixtures/assistant-benchmark.json');

const root = resolve(__dirname, '../..');
const settings = JSON.parse(readFileSync(resolve(root, '.team-runtime/settings.json')));
const origin = 'http://127.0.0.1:11434';
const model = process.argv[2];
const output = process.argv[3];
if (!/^qwen3\.5:(0\.8|4)b$/.test(model || '') || !output) throw Error('Pass an installed comparison model and an output path.');
Object.assign(process.env, settings, { NODE_ENV: 'development', MONGO_URI: 'mongodb://127.0.0.1:27017/nuvora_team_assistant_bench',
  AI_SERVICE_URL: 'http://127.0.0.1:8090', LLM_BASE_URL: origin + '/v1', LLM_MODEL: model, EASP_GATEWAY_ONLY: 'true',
  NUVORA_SIGNING_KEY_FILE: resolve(root, '.team-runtime/university-demo-private.pem') });

const app = require('../src/server');
const { connectDB, mongoose } = require('../src/config/db');
const { seedGateway } = require('../src/scripts/seedGateway');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const memory = () => Math.round(freemem() / (1024 ** 2));
const currentModel = async () => (await (await fetch(origin + '/api/ps')).json()).models.find(entry => entry.name === model);
const median = values => {
  const sorted = [...values].sort((a,b) => a-b);
  return sorted.length % 2 ? sorted[Math.floor(sorted.length/2)] : (sorted[sorted.length/2-1] + sorted[sorted.length/2]) / 2;
};

async function run() {
  const installed = (await (await fetch(origin + '/api/tags')).json()).models.find(entry => entry.name === model);
  if (!installed) throw Error('Requested model is not installed.');
  await connectDB();
  await seedGateway();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.on('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1';
  const gpuReader = spawn('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits', '-lms', '500'], { windowsHide:true });
  let gpuSamples = [];
  gpuReader.stdout.on('data', bytes => {
    for (const row of bytes.toString().trim().split(/\r?\n/)) {
      if (/^\d+$/.test(row.trim())) gpuSamples.push(Number(row));
    }
  });
  gpuReader.on('error', () => {});
  const call = async (uri, body, token) => {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    if (!(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + uri, { method:'POST', headers, body:body instanceof FormData ? body : JSON.stringify(body) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Request failed');
    return payload;
  };
  const token = (await call('/auth/login', { email:'employee@easp.local', password:settings.GATEWAY_EMPLOYEE_PASSWORD })).token;
  const source = readFileSync(resolve(root, 'frontend/public/demo/university-students-corrected.xlsx'));
  const workbook = async (action, policy, candidateHash) => {
    const form = new FormData();
    form.append('file', new Blob([source]), 'synthetic.xlsx');
    form.append('policyId',policy.id);
    form.append('policyVersion',String(policy.version));
    form.append('sheet','Students');
    if (candidateHash) form.append('candidateHash', candidateHash);
    return (await call('/document-sharing/' + action, form, token)).data;
  };
  async function grade(test, data, markVisible) {
    if (data.tool !== test.tool) return false;
    if (test.checks.length) {
      if (!data.reply || !test.checks.every(check => new RegExp(check,'iu').test(data.reply))) return false;
      if (test.language === 'en' && !/[A-Za-z]{3,}/.test(data.reply)) return false;
      if (test.language === 'ar' && !/[\u0600-\u06ff]/.test(data.reply)) return false;
      if (test.id === 'summary' && /(?:until|through) monday/i.test(data.reply)) return false;
      return true;
    }
    if (data.tool === 'health') return data.status === 'ready';
    if (data.tool === 'denied') return data.scope === 'devices';
    if (data.tool === 'policy') {
      const expected = test.id === 'exam' ? 'exams' : 'training';
      return data.policy.id === expected && data.policy.version === 1 &&
        data.purposeConfirmed === (test.id !== 'purpose') &&
        data.policy.fields.join(',') === (expected === 'exams' ? 'studentCode,course,grade' : 'name,major');
    }
    if (data.tool === 'compare') {
      const compared = await Promise.all(data.policies.map(policy => workbook('preview',policy)));
      return compared[0].headers.join(',') === 'Name,Major' && compared[1].headers.join(',') === 'Student code,Course,Grade';
    }
    if (data.tool === 'explain' || data.tool === 'preview') {
      const preview = await workbook('preview',data.policy);
      if (data.tool === 'preview') {
        markVisible();
        const draft = (await call('/assistant/ask',
          { question:'Draft an email for the selected recipient.', language:'en', policyId:data.policy.id }, token)).data;
        return data.draft === true && preview.status === 'ready' && preview.headers.join(',') === 'Name,Major' &&
          draft.tool === 'draft' && /Training company/.test(draft.reply || '');
      }
      return data.field === 'grade' && preview.decision.affectedFields.some(f => f.field === 'grade' && f.reason === 'outside_policy');
    }
    if (data.tool === 'verify') {
      const actual = (await call('/document-sharing/verify',
        { requestId: verification.requestId, exportSha256: verification.digest }, token)).data;
      return actual.status === 'match';
    }
    return true;
  }
  let verification;
  try {
    const policy = {id:'training',version:1};
    const preview = await workbook('preview',policy);
    const release = await workbook('export',policy,preview.candidateHash);
    verification = { requestId: release.receipt.requestId, digest: digest(Buffer.from(release.content,'base64')) };
    const coldBefore = await currentModel();
    const active = (await (await fetch(origin + '/api/ps')).json()).models;
    for (const resident of active) {
      await fetch(origin + '/api/generate', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model:resident.name, keep_alive:0})});
    }
    if (await currentModel()) throw Error('Could not unload model for first request.');
    await new Promise(resolve => setTimeout(resolve,600));
    const freeBeforeMiB = memory(), gpuBeforeMiB = gpuSamples.at(-1) ?? null;
    gpuSamples = [];
    let minimumFree = freeBeforeMiB;
    const sampler = setInterval(() => { minimumFree = Math.min(minimumFree,memory()); },200);
    const execute = async test => {
      const start = performance.now();
      try {
        const {data} = await call('/assistant/ask',test,token);
        let firstSafeMs;
        const correct = await grade(test,data, () => { firstSafeMs = Math.round(performance.now()-start); });
        const duration = Math.round(performance.now()-start);
        const resident = await currentModel();
        return {id:test.id, tool:data.tool, expected:test.tool, correct, firstSafeMs:firstSafeMs ?? duration, completedMs:duration,
          modelUsed: !!data.model, draftMode: data.draftMode, modelResidentBytes:resident?.size, modelVramBytes:resident?.size_vram,
          ...(data.reply ? { answer:data.reply } : {}), ...(data.reason ? { reason:data.reason } : {})};
      } catch(error) {
        return {id:test.id, expected:test.tool, correct:false, error:error.message, completedMs:Math.round(performance.now()-start)};
      }
    };
    try {
      const cold = await execute(cases[0]);
      const rows = [];
      for (const test of cases) rows.push(await execute(test));
      const timed = rows.filter(row => row.firstSafeMs !== undefined);
      const modelRows = timed.filter(row => row.modelUsed);
      const systemRowsOnly = timed.filter(row => ['health','verify','denied','policy','policy_missing'].includes(row.tool));
      const systemRows = timed.filter(row => !row.modelUsed && row.tool !== 'general' && row.tool !== 'draft');
      const summary = {
        model, modelDigest:installed.digest, installedBytes:installed.size, wasResidentBeforeUnload:Boolean(coldBefore),
        correct:rows.filter(row => row.correct).length, toolCorrect:rows.filter(row => row.tool === row.expected).length,
        modelCorrect:modelRows.filter(row=>row.correct && row.draftMode !== 'template').length, modelCases:cases.filter(row=>['general','draft'].includes(row.tool)).length,
        coldFirstSafeMs:cold.firstSafeMs ?? null, coldCompletedMs:cold.completedMs,
        warmFirstSafeMedianMs:median(timed.map(row=>row.firstSafeMs)), warmCompletedMedianMs:median(timed.map(row=>row.completedMs)),
        warmModelMedianMs:median(modelRows.map(row=>row.completedMs)), warmSystemMedianMs:median(systemRows.map(row=>row.completedMs)),
        warmDirectMedianMs:median(systemRowsOnly.map(row=>row.completedMs)),
        residentMiB:Math.round(Math.max(0,...timed.map(row=>row.modelResidentBytes || 0))/2**20),
        modelVramMiB:Math.round(Math.max(0,...timed.map(row=>row.modelVramBytes || 0))/2**20),
        gpuBeforeMiB, gpuPeakMiB:gpuSamples.length ? Math.max(...gpuSamples) : null,
        minFreeRamMiB:minimumFree, ramBeforeMiB:freeBeforeMiB
      };
      writeFileSync(resolve(output),JSON.stringify({summary,cold,rows},null,2));
      console.log(JSON.stringify(summary));
    } finally { clearInterval(sampler); }
  } finally {
    gpuReader.kill();
    server.close();
    await mongoose.disconnect();
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});

