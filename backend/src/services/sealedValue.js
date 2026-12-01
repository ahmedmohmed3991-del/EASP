const crypto = require('crypto');
const env = require('../config/env');
function seal(text, context) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(env.ENCRYPTION_SECRET_KEY, 'hex'), iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(b => b.toString('base64')).join('.');
}
function open(value, context) {
  const [iv, tag, encrypted] = value.split('.').map(p => Buffer.from(p, 'base64'));
  const cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(env.ENCRYPTION_SECRET_KEY, 'hex'), iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(context)); cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(encrypted), cipher.final()]).toString('utf8');
}
module.exports = { seal, open };
