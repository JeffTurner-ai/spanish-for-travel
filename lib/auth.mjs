import { createHmac, timingSafeEqual, randomBytes, scryptSync } from 'node:crypto';
export const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('base64url');
export function createToken(secret, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ expires: now + 7 * 86400_000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}
export function validToken(token, secret, now = Date.now()) {
  try {
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra) return false;
    const expected = Buffer.from(sign(body, secret)), actual = Buffer.from(signature);
    return expected.length === actual.length && timingSafeEqual(expected, actual) && JSON.parse(Buffer.from(body, 'base64url')).expires > now;
  } catch { return false; }
}
export function passwordVerifier(password, secret) {
  const expected = scryptSync(password, secret, 64);
  return input => typeof input === 'string' && input.length <= 256 && timingSafeEqual(expected, scryptSync(input, secret, 64));
}
