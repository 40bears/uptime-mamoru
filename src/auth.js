import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting } from './db.js';

const SESSION_MS = 30 * 86400000;
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function safeEqual(a, b) {
  return timingSafeEqual(Buffer.from(sha256(String(a))), Buffer.from(sha256(String(b))));
}

export const hasPassword = (db) => Boolean(getSetting(db, 'password'));

export function setPassword(db, password) {
  const salt = randomBytes(16);
  setSetting(db, 'password', `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`);
  db.exec('DELETE FROM sessions');
}

export function verifyPassword(db, password) {
  const [salt, hash] = (getSetting(db, 'password') ?? ':').split(':');
  if (!hash) return false;
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

export function createSession(db) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, expires) VALUES (?, ?)').run(sha256(token), Date.now() + SESSION_MS);
  return token;
}

export const validSession = (db, token) =>
  Boolean(token && db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires > ?').get(sha256(token), Date.now()));

export const endSession = (db, token) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));

export const csrfToken = (sessionToken) => createHmac('sha256', sessionToken).update('csrf').digest('base64url');

export function createApiKey(db) {
  const key = `um_${randomBytes(24).toString('base64url')}`;
  setSetting(db, 'api_key', sha256(key));
  return key;
}

export const validApiKey = (db, key) => Boolean(key) && getSetting(db, 'api_key') === sha256(key);
