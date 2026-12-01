function checkProduction(values) {
  const blockers = [];
  const domain = values.EASP_DOMAIN || '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain) || /\.(invalid|localhost|test|example)$/i.test(domain)) blockers.push('Choose a real production domain.');
  const email = values.INITIAL_ADMIN_EMAIL || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /\.(invalid|test|example)$/i.test(email)) blockers.push('Configure a real administrator email.');
  const names = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_SECRET_KEY', 'AI_SERVICE_TOKEN', 'PRODUCTION_MONGO_PASSWORD', 'PRODUCTION_MONGO_APP_PASSWORD', 'BACKUP_KEY'];
  for (const name of names) {
    const value = values[name];
    if (typeof value !== 'string' || !/^[a-f\d]{64}$/i.test(value) || new Set(value).size < 5 || value === '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef') blockers.push(`Generate a unique 32-byte hexadecimal ${name}.`);
  }
  const password = values.INITIAL_ADMIN_PASSWORD;
  if (typeof password !== 'string' || password.length < 16 || Buffer.byteLength(password) > 72 || /^(password|changeme|easp_dev_)/i.test(password)) blockers.push('Generate a strong initial administrator password (16 characters minimum, 72 bytes maximum).');
  const present = [...names.map(name => values[name]), password].filter(Boolean);
  if (new Set(present).size !== present.length) blockers.push('Use independent passwords and keys for every production purpose.');
  if (!/^ollama\/ollama@sha256:[a-f\d]{64}$/.test(values.OLLAMA_IMAGE || '')) blockers.push('Pin the reviewed Ollama image to a digest.');
  return blockers;
}
module.exports = { checkProduction };
