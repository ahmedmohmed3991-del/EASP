// Check readiness before creating the suites' isolated, synthetic databases.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');

async function main() {
  const origin = new URL(process.env.AI_SERVICE_URL || 'http://127.0.0.1:8080');
  if (origin.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
      || origin.username || origin.password) throw new Error('Integration inspection must be local HTTP');
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await fetch(new URL('/health', origin), { signal: AbortSignal.timeout(2000) });
      const health = await response.json();
      ready = response.ok && health.status === 'healthy' && ['regex', 'regex+arabic-ner'].includes(health.dlp);
      if (ready) { console.log('Inspection ready; voice inference: ' + (health.voice === 'ready' ? 'enabled' : 'not measured')); break; }
    } catch { /* Bounded startup wait; never print response content or credentials. */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('Local inspection is not ready; integration tests were not started');
  const connection = mongoose.createConnection('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 3000 });
  try { await connection.asPromise(); await connection.db.admin().ping(); }
  finally { await connection.close(); }
  const result = spawnSync(process.execPath, ['--test', 'tests/features.live.test.js', 'tests/upgrades.live.test.js', 'tests/recovery.live.test.js'], {
    cwd: path.resolve(__dirname, '..'), stdio: 'inherit', shell: false,
    env: { ...process.env, AI_SERVICE_URL: origin.origin, NODE_ENV: 'test' }
  });
  process.exitCode = result.status ?? 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
