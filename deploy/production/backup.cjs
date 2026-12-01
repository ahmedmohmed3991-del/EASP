// Run from the repository root: node deploy/production/backup.cjs backup
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const root = path.resolve(__dirname, '../..');
const config = Object.fromEntries(fs.readFileSync(path.join(root, '.env.production'), 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
const key = Buffer.from(config.BACKUP_KEY || '', 'hex');
if (key.length !== 32) throw new Error('Configure BACKUP_KEY in the private production environment file');
const magic = Buffer.from('EASPBAK1');
function docker(command) {
  const child = spawn('docker', ['compose', '--env-file', path.join(root, '.env.production'), '-f', path.join(root, 'compose.production.yml'), 'exec', '-T', 'mongodb', 'sh', '-c', command], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  let errors = ''; child.stderr.on('data', data => { errors = (errors + data.toString()).slice(-4096); });
  // Deliberately do not print tool stderr; connection strings can include secrets.
  child.done = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('Database backup/restore command failed; inspect the private service status'))); });
  return child;
}
// Only the container reads its password. A private temporary config is removed on exit.
const configure = 'umask 077; cfg=$(mktemp); trap \'rm -f "$cfg"\' EXIT; printf \'password: "%s"\\n\' "$MONGO_INITDB_ROOT_PASSWORD" > "$cfg"; ';
async function backup() {
  const directory = path.join(root, 'backups'); fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `easp-${new Date().toISOString().replace(/[:.]/g, '-')}.easpbak`);
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  fs.writeFileSync(file, Buffer.concat([magic, iv]), { mode: 0o600, flag: 'wx' });
  const child = docker(configure + 'mongodump --config="$cfg" --username=easp --authenticationDatabase=admin --db=easp_production --archive --gzip');
  const done = child.done; done.catch(() => {}); child.stdin.end();
  try {
    await pipeline(child.stdout, cipher, fs.createWriteStream(file, { flags: 'a' }));
    await done;
    fs.appendFileSync(file, cipher.getAuthTag());
    console.log(`Encrypted backup saved: ${file}`);
  } catch (error) { fs.unlinkSync(file); throw error; }
}
async function restore(file, database) {
  if (!/^easp_restore_[a-z0-9_]{1,50}$/.test(database || '')) throw new Error('Restore requires a fresh database named easp_restore_<name>; it never overwrites the live database');
  const input = path.resolve(file), stat = fs.statSync(input);
  if (stat.size < 36) throw new Error('Invalid backup');
  const fd = fs.openSync(input, 'r'), header = Buffer.alloc(20), tag = Buffer.alloc(16);
  try { fs.readSync(fd, header, 0, 20, 0); fs.readSync(fd, tag, 0, 16, stat.size - 16); } finally { fs.closeSync(fd); }
  if (!header.subarray(0, 8).equals(magic)) throw new Error('Invalid backup format');
  const temporary = path.join(root, '.gateway-runtime', `restore-${crypto.randomUUID()}.archive`);
  fs.mkdirSync(path.dirname(temporary), { recursive: true });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(8), { authTagLength: 16 }); decipher.setAAD(magic); decipher.setAuthTag(tag);
  try {
    // Authenticate the entire archive before handing any plaintext to MongoDB.
    await pipeline(fs.createReadStream(input, { start: 20, end: stat.size - 17 }), decipher, fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    const check = docker('mongosh --quiet --username=easp --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase=admin --eval \'if (db.getSiblingDB("' + database + '").getCollectionNames().length) quit(42)\'');
    check.done.catch(() => {}); check.stdout.resume(); check.stdin.end(); await check.done;
    const child = docker(configure + 'mongorestore --config="$cfg" --username=easp --authenticationDatabase=admin --archive --gzip --nsFrom="easp_production.*" --nsTo="' + database + '.*"');
    const done = child.done; done.catch(() => {}); child.stdout.resume();
    await pipeline(fs.createReadStream(temporary), child.stdin); await done;
    console.log(`Restored into isolated database ${database}. Verify it before planning a recovery.`);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
(async () => {
  if (process.argv[2] === 'backup') await backup();
  else if (process.argv[2] === 'restore' && process.argv[3]) await restore(process.argv[3], process.argv[4]);
  else throw new Error('Usage: backup.cjs backup | restore <archive> easp_restore_<name>');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
