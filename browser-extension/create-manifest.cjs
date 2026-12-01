const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const manifestPath = path.join(__dirname, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  fs.writeFileSync(manifestPath, JSON.stringify({ manifest_version: 3, name: 'Nuvora Protected AI', version: '1.3.0',
    minimum_chrome_version: '116', description: 'Protected AI chat and document inspection through your Nuvora gateway.', key,
    permissions: ['sidePanel', 'storage', 'activeTab', 'scripting', 'alarms'],
    optional_permissions: ['declarativeNetRequestWithHostAccess'],
    host_permissions: ['http://localhost/*', 'http://127.0.0.1/*'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'Open Nuvora protection' }, side_panel: { default_path: 'panel.html' },
    background: { service_worker: 'background.js' },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'" }
  }, null, 2));
}
const manifest = JSON.parse(fs.readFileSync(manifestPath));
const id = crypto.createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32)
  .replace(/[0-9a-f]/g, c => String.fromCharCode(97 + parseInt(c, 16)));
fs.writeFileSync(path.join(__dirname, 'extension-id.txt'), id + '\n');
console.log(id);
