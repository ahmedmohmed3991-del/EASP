const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function check(command, args, folder) {
  const result = spawnSync(command, args, { cwd: path.join(root, folder), stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
const fs = require('node:fs');
for (const folder of ['backend', 'frontend']) {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, folder, 'package.json'))).scripts;
  // Existing repository test commands are fixed trusted code; execute through the user's shell.
  const result = spawnSync(scripts.test, { cwd: path.join(root, folder), shell: true, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) process.exit(result.status || 1);
}
check(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], 'frontend');
check(path.join(root, '.team-runtime', 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
  ['-m','unittest','tests.test_gateway_dlp','tests.test_credential_context','tests.test_egypt_credentials'], 'ai_service');
console.log('Team lightweight source checks passed. Voice/NER/OCR and browser UX are separate checks.');
