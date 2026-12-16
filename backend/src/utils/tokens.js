import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function signJwt(user, options = {}) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      email: user.email,
      name: user.name,
      scope: options.scope || 'full',
    },
    env.jwtSecret,
    { expiresIn: options.expiresIn || env.jwtExpiresIn }
  );
}

export function verifyJwt(token) {
  return jwt.verify(token, env.jwtSecret);
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateRandomToken(prefix = '', bytes = 24) {
  return `${prefix}${crypto.randomBytes(bytes).toString('hex')}`;
}

export function slugify(text) {
  const base = String(text || 'event')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'event'}-${suffix}`;
}

export function signMediaParams({ key, expiresInSec = 7200, downloadName = '' }) {
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const payload = `${key}|${exp}|${downloadName}`;
  const sig = crypto
    .createHmac('sha256', env.mediaSigningSecret)
    .update(payload)
    .digest('hex');
  const params = new URLSearchParams({ key, exp: String(exp), sig });
  if (downloadName) params.set('dl', downloadName);
  return `/api/media/access?${params.toString()}`;
}

export function verifyMediaSignature({ key, exp, sig, dl = '' }) {
  if (!key || !exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${key}|${expNum}|${dl}`;
  const expected = crypto
    .createHmac('sha256', env.mediaSigningSecret)
    .update(payload)
    .digest('hex');
  const sigBuf = Buffer.from(String(sig));
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function signEventShareToken({ eventId, photoId = '', expiresInSec = 60 * 60 * 24 * 30 }) {
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const payload = `${eventId}|${photoId}|${exp}`;
  const sig = crypto
    .createHmac('sha256', env.mediaSigningSecret)
    .update(payload)
    .digest('hex');
  return `${exp}.${sig}`;
}

export function verifyEventShareToken({ eventId, photoId = '', token }) {
  if (!token || !String(token).includes('.')) return false;
  const [expStr, sig] = String(token).split('.');
  const expNum = Number(expStr);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const payload = `${eventId}|${photoId}|${expNum}`;
  const expected = crypto
    .createHmac('sha256', env.mediaSigningSecret)
    .update(payload)
    .digest('hex');
  const sigBuf = Buffer.from(sig || '');
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}
