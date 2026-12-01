const User = require('../models/User');
const totp = require('./totp');
const sealed = require('./sealedValue');
async function consume(user, code) {
  if (typeof code !== 'string' || code.length > 40) return false;
  const counter = totp.match(sealed.open(user.mfaSecret, `mfa:${user._id}`), code, Date.now(), user.mfaLastCounter ?? -1);
  if (counter !== null) {
    const result = await User.updateOne({ _id: user._id, isActive: true, authVersion: user.authVersion ?? 0, mfaEnabled: true, mfaSecret: user.mfaSecret,
      $or: [{ mfaLastCounter: { $lt: counter } }, { mfaLastCounter: { $exists: false } }] }, { $set: { mfaLastCounter: counter } });
    return result.modifiedCount === 1;
  }
  const hash = totp.recoveryHash(code);
  const result = await User.updateOne({ _id: user._id, isActive: true, authVersion: user.authVersion ?? 0, mfaEnabled: true, mfaSecret: user.mfaSecret, mfaRecoveryHashes: hash }, { $pull: { mfaRecoveryHashes: hash } });
  return result.modifiedCount === 1;
}
module.exports = { consume };
