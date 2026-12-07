// Portable source-based development launcher. All generated state stays in .team-runtime.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const runtime = path.join(root, '.team-runtime');
const win = process.platform === 'win32';
const python = process.env.TEAM_PYTHON || (win ? 'python' : 'python3');
const py = path.join(runtime, 'venv', win ? 'Scripts/python.exe' : 'bin/python');
const npmCli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const action = process.argv[2] || 'start';
const role = process.argv[3] || 'full';
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) throw Error(`Command failed: ${command}. ${result.error?.message || ''}`);
}
function npm(args, cwd) {
  if (fs.existsSync(npmCli)) return run(process.execPath, [npmCli, ...args], cwd);
  if (!win) return run('npm', args, cwd);
  throw Error('Node installation must include npm. Reinstall Node LTS with npm enabled.');
}
function settings() {
  const file = path.join(runtime, 'settings.json');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(runtime, { recursive: true });
    const secret = () => crypto.randomBytes(32).toString('hex');
    const database = process.env.TEAM_DATABASE || 'nuvora_team_dev';
    if (!/^nuvora_team_[a-z0-9_]+$/.test(database)) throw Error('TEAM_DATABASE must start with nuvora_team_ and contain lowercase letters, digits or underscores.');
    fs.writeFileSync(file, JSON.stringify({ TEAM_DATABASE: database, JWT_SECRET: secret(), JWT_REFRESH_SECRET: secret(),
      ENCRYPTION_SECRET_KEY: secret(), AI_SERVICE_TOKEN: secret(),
      GATEWAY_ADMIN_PASSWORD: secret(), GATEWAY_ANALYST_PASSWORD: secret(), GATEWAY_EMPLOYEE_PASSWORD: secret()
    }, null, 2), { mode: 0o600 });
  }
  return JSON.parse(fs.readFileSync(file));
}
function demoSigningKey() {
  const file = path.join(runtime, 'university-demo-private.pem');
  if (!fs.existsSync(file)) {
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  }
  return file;
}
function environment() {
  const local = settings();
  const database = local.TEAM_DATABASE || 'nuvora_team_dev';
  if (!/^nuvora_team_[a-z0-9_]+$/.test(database)) throw Error('Invalid isolated team database name.');
  const localOllama = process.env.NUVORA_LOCAL_OLLAMA === 'true';
  return { ...process.env, ...local, NODE_ENV: 'development', API_HOST: '127.0.0.1', PORT: '5090',
    MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, EASP_GATEWAY_ONLY: 'true',
    AI_SERVICE_URL: 'http://127.0.0.1:8090', LLM_BASE_URL: localOllama ? 'http://127.0.0.1:11434/v1' : 'http://127.0.0.1:11445/v1',
    LLM_MODEL: localOllama ? (process.env.LLM_MODEL || 'qwen3.5:0.8b') : 'nuvora-team-fixture', LLM_API_KEY: '', ARABIC_NER_PATH: '', EASP_ENABLE_VOICE: 'false',
    ALLOWED_ORIGINS: 'http://localhost:3090,http://127.0.0.1:3090',
    EASP_BACKEND_PROXY: 'http://127.0.0.1:5090', VITE_TEAM_DEVELOPMENT: localOllama ? 'ollama' : 'true',
    NUVORA_SIGNING_KEY_FILE: process.env.NUVORA_SIGNING_KEY_FILE || demoSigningKey() };
}
function portOpen(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(700);
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
  });
}
async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Install Node.js 22 or newer.');
  if (action === 'setup-offline') {
    const offline = path.join(root, '.team-offline');
    const manifestPath = path.join(offline, 'manifest.json');
    if (!fs.existsSync(manifestPath)) throw Error('Use the Offline Windows ZIP for offline setup; the source ZIP has no dependency bundle.');
    const manifest = JSON.parse(fs.readFileSync(manifestPath));
    if (process.platform !== manifest.platform || process.arch !== manifest.arch || process.versions.node.split('.')[0] !== manifest.nodeMajor) throw Error('This offline bundle requires Windows x64 and Node.js 24.');
    const version = spawnSync(python, ['-c','import sys,platform; print(str(sys.version_info.major)+"."+str(sys.version_info.minor)+"/"+platform.machine())'], { encoding:'utf8', windowsHide:true });
    if (version.status !== 0 || version.stdout.trim() !== '3.13/AMD64') throw Error('Install Python 3.13 x64 or set TEAM_PYTHON to its executable.');
    for (const entry of manifest.files) {
      const file = path.resolve(root, entry.path);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== entry.sha256) throw Error(`Offline file missing or changed: ${entry.path}. Re-extract the bundle; do not run npm ci.`);
    }
    settings();
    if (!fs.existsSync(py)) run(python, ['-m','venv',path.join(runtime,'venv')]);
    run(py, ['-m','pip','--disable-pip-version-check','install','--no-index','--find-links',path.join(offline,'wheels'),'-r',path.join(__dirname,'requirements-lite.lock')]);
    console.log('Offline dependencies ready. Start local MongoDB, then run Start Team.cmd. No package registry was contacted.');
    return;
  }
  if (action === 'setup') {
    settings();
    for (const folder of ['backend', 'frontend']) npm(['ci', '--prefer-offline', '--no-audit', '--no-fund'], path.join(root, folder));
    if (!fs.existsSync(py)) run(python, ['-m', 'venv', path.join(runtime, 'venv')]);
    run(py, ['-m', 'pip', '--disable-pip-version-check', 'install', '-r', path.join(__dirname, 'requirements-lite.lock')]);
    console.log('Setup complete. Install/start MongoDB locally, then run node team/dev.cjs start.');
    return;
  }
  if (action === 'accounts') {
    const s = settings();
    for (const name of ['admin', 'analyst', 'employee']) console.log(`${name}@easp.local : ${s[`GATEWAY_${name.toUpperCase()}_PASSWORD`]}`);
    return;
  }
  if (action !== 'start' || !['full', 'frontend', 'backend', 'dlp'].includes(role)) throw Error('Usage: node team/dev.cjs setup|accounts|start [full|frontend|backend|dlp]');
  const required = role === 'frontend' ? [3090] : role === 'dlp' ? [8090] : role === 'backend' ? [5090,8090] : [3090,5090,8090];
  if (['full','backend'].includes(role) && process.env.NUVORA_LOCAL_OLLAMA !== 'true') required.push(11445);
  for (const port of required) if (await portOpen(port)) throw Error(`Port ${port} is busy. Stop the previous team launcher first.`);
  if (['full', 'backend'].includes(role) && !await portOpen(27017)) throw Error('Start MongoDB locally on port 27017. The team database is nuvora_team_dev, separate from your existing project.');
  if (role === 'frontend' && !await portOpen(5090)) throw Error('Frontend-only mode needs the team backend on port 5090. Use start full for independent work.');
  if (role !== 'frontend' && !fs.existsSync(py)) throw Error('Run node team/dev.cjs setup first.');
  const children = [];
  let stopping = false;
  function stop() {
    if (stopping) return; stopping = true;
    for (const child of children) child.kill();
  }
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const env = environment();
  function start(command, args, cwd) {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
    children.push(child);
    child.on('error', error => { console.error(error.message); process.exitCode = 1; stop(); });
    child.on('exit', code => { if (!stopping) { process.exitCode = code || 1; stop(); } });
  }
  if (role !== 'frontend') start(py, ['-m','uvicorn','gateway_app:app','--host','127.0.0.1','--port','8090'], path.join(root,'ai_service'));
  if (['full','backend'].includes(role)) {
    if (env.NUVORA_LOCAL_OLLAMA !== 'true') start(process.execPath, [path.join(__dirname,'dev-provider.cjs')], root);
    start(process.execPath, ['src/server.js'], path.join(root,'backend'));
  }
  if (['full','frontend'].includes(role)) start(process.execPath, ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','3090','--strictPort'], path.join(root,'frontend'));
  if (['full','backend'].includes(role) && env.NUVORA_LOCAL_OLLAMA === 'true' && env.NUVORA_ASSISTANT_PRELOAD === 'true') {
    fetch('http://127.0.0.1:11434/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: env.LLM_MODEL, keep_alive: '15m' }), signal: AbortSignal.timeout(90000) })
      .then(result => { console.log(result.ok ? 'Local assistant model is loaded.' : 'Model preloading did not complete.'); })
      .catch(() => console.log('Model preloading did not complete.'));
  }
  console.log('TEAM DEVELOPMENT: http://localhost:3090 | regex DLP; ' +
    (env.NUVORA_LOCAL_OLLAMA === 'true' ? 'local Ollama ' + env.LLM_MODEL : 'fixed chat reply') + '; no voice/NER models.');
  console.log('Login passwords: node team/dev.cjs accounts | Stop: Ctrl+C. Backend/Python edits need restart; UI updates live.');
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { environment };
