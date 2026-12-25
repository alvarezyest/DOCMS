// # Login admin
const crypto = require('node:crypto');
const { db } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const COOKIE_NAME = 'cms_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 3 * 60 * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1 };

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// # Batasi sesi lama
db.prepare('UPDATE sessions SET expires_at = MIN(expires_at, ?)').run(Date.now() + SESSION_IDLE_MS);

// # Password
function getPasswordRecord() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'admin_auth'").get();
  return row ? JSON.parse(row.value) : null;
}

function hasPassword() {
  return Boolean(getPasswordRecord());
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Password minimal ${MIN_PASSWORD_LENGTH} karakter`;
  }
  if (password.length > 200) return 'Password terlalu panjang';
  return null;
}

function setPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT);
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    'admin_auth',
    JSON.stringify({ algo: 'scrypt', salt: salt.toString('hex'), hash: hash.toString('hex') })
  );
  db.exec('DELETE FROM sessions');
}

function verifyPassword(password) {
  const rec = getPasswordRecord();
  if (!rec || typeof password !== 'string') return false;
  const expected = Buffer.from(rec.hash, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(rec.salt, 'hex'), expected.length, SCRYPT);
  return crypto.timingSafeEqual(actual, expected);
}

// # Sesi
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function createSession() {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)').run(
    sha256(token),
    now,
    now + SESSION_IDLE_MS
  );
  return token;
}

function isAuthenticated(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return false;
  const hash = sha256(token);
  const row = db.prepare('SELECT created_at, expires_at FROM sessions WHERE token_hash = ?').get(hash);
  const now = Date.now();
  if (!row || row.expires_at <= now) return false;
  // # Perpanjang sesi
  const expires = Math.min(now + SESSION_IDLE_MS, row.created_at + SESSION_TTL_MS);
  if (expires - row.expires_at >= 60 * 1000) {
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(expires, hash);
  }
  return true;
}

function destroySession(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function isHttps(req) {
  return Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';
}

function sessionCookie(req, token) {
  return [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    isHttps(req) ? 'Secure' : ''
  ].filter(Boolean).join('; ');
}

function clearCookie(req) {
  return [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0', isHttps(req) ? 'Secure' : '']
    .filter(Boolean)
    .join('; ');
}

// # Batas login
function isLoopback(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function clientIp(req) {
  const direct = req.socket.remoteAddress;
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  // # IP dari proxy
  if ((!direct || isLoopback(direct)) && forwarded) return forwarded.slice(0, 64);
  return direct || 'unknown';
}

function lockoutMinutes(req) {
  const row = db.prepare('SELECT count, updated_at FROM login_attempts WHERE ip = ?').get(clientIp(req));
  if (!row || row.count < MAX_FAILED_LOGINS) return 0;
  return Math.max(0, Math.ceil((row.updated_at + LOCKOUT_MS - Date.now()) / 60000));
}

function recordFailedLogin(req) {
  const now = Date.now();
  db.prepare('DELETE FROM login_attempts WHERE updated_at <= ?').run(now - LOCKOUT_MS);
  db.prepare(`
    INSERT INTO login_attempts (ip, count, updated_at) VALUES (?, 1, ?)
    ON CONFLICT(ip) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at
  `).run(clientIp(req), now);
}

function clearFailedLogins(req) {
  db.prepare('DELETE FROM login_attempts WHERE ip = ?').run(clientIp(req));
}

// # Setup hanya dari localhost
function canSetupFromHere(req) {
  return (
    !hasPassword() &&
    isLoopback(req.socket.remoteAddress) &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-real-ip']
  );
}

// # Tolak lintas situs
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  SESSION_IDLE_MS,
  hasPassword,
  validatePassword,
  setPassword,
  verifyPassword,
  createSession,
  isAuthenticated,
  destroySession,
  sessionCookie,
  clearCookie,
  lockoutMinutes,
  recordFailedLogin,
  clearFailedLogins,
  canSetupFromHere,
  sameOrigin,
  isHttps
};
