const crypto = require('crypto');
const config = require('../config/config');

/**
 * AES-256-GCM for small secrets at rest (authenticator keys). The key is derived from
 * JWT_SECRET, so rotating JWT_SECRET means users must set their authenticator up again.
 * Format: base64(iv).base64(tag).base64(ciphertext)
 */
const key = () => crypto.createHash('sha256').update(`${config.jwt.secret}:2fa`).digest();

const encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
};

const decrypt = (box) => {
  const [iv, tag, data] = String(box)
    .split('.')
    .map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
};

module.exports = { encrypt, decrypt };
