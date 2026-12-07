const { createHash, createPrivateKey, createPublicKey, sign } = require('node:crypto');
const { readFileSync } = require('node:fs');

const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex');
const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validReference = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

function signingKey() {
  const file = process.env.NUVORA_SIGNING_KEY_FILE;
  if (!file) return null;
  const key = createPrivateKey(readFileSync(file));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('An Ed25519 key is required');
  return key;
}

function publicKeyFor(key) {
  return createPublicKey(key).export({ format: 'pem', type: 'spki' });
}

function signReceipt(receipt, key) {
  const payload = Buffer.from(JSON.stringify(receipt), 'utf8');
  const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' });
  return { ...receipt, proof: { algorithm: 'Ed25519', keyId: fingerprint(publicKey),
    payload: payload.toString('base64'), signature: sign(null, payload, key).toString('base64') } };
}

module.exports = { fingerprint, validDigest, validReference, signingKey, publicKeyFor, signReceipt };

