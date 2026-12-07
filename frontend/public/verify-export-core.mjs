const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export async function verifySignedExport(file, reference, trustedKey) {
  if (!file || file.size > 20 * 1024 * 1024 || !reference || reference.size > 16384 || !trustedKey || trustedKey.size > 2048) {
    throw new Error('File size invalid');
  }
  const receipt = JSON.parse(await reference.text());
  const proof = receipt.proof;
  const pem = (await trustedKey.text()).trim();
  const envelope = /^-----BEGIN PUBLIC KEY-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END PUBLIC KEY-----$/.exec(pem);
  if (!envelope) throw new Error('Invalid public key');
  if (proof?.algorithm !== 'Ed25519' || !isHash(proof.keyId) || typeof proof.payload !== 'string' ||
      typeof proof.signature !== 'string') return { status: 'invalid' };
  const der = decode(envelope[1].replace(/\s/g, ''));
  const keyFingerprint = await digest(der);
  if (proof.keyId !== keyFingerprint) return { status: 'invalid' };
  const key = await crypto.subtle.importKey('spki', der, 'Ed25519', false, ['verify']);
  const payload = decode(proof.payload);
  if (!await crypto.subtle.verify('Ed25519', key, decode(proof.signature), payload)) return { status: 'invalid' };
  const signed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
  const { proof: _proof, ...visible } = receipt;
  if (!Object.entries(signed).every(([name, value]) => JSON.stringify(visible[name]) === JSON.stringify(value)) ||
    Object.keys(visible).length !== Object.keys(signed).length || !isHash(signed.exportSha256) ||
    !['xlsx', 'pdf'].includes(signed.format) || typeof signed.requestId !== 'string') {
    return { status: 'invalid' };
  }
  return { status: await digest(await file.arrayBuffer()) === signed.exportSha256 ? 'match' : 'different',
    reference: signed.requestId, fingerprint: signed.exportSha256, keyFingerprint };
}

