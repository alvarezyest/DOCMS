// Admin login: one password, sessions in SQLite, zero external dependencies.
const crypto = require('node:crypto');
const { db } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

const COOKIE_NAME = 'cms_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari
const MIN_PASSWORD_LENGTH = 8;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 menit
const SCRYPT = { N: 16384, r: 8, p: 1 };

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- Password ----------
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

/** Store a new password hash and log out every existing session. */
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

// ---------- Sessions (only the token's hash is stored) ----------
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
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
    now + SESSION_TTL_MS
  );
  return token;
}

function isAuthenticated(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(sha256(token));
  return Boolean(row && row.expires_at > Date.now());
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

// ---------- Brute-force protection (in memory, per client IP) ----------
const failedLogins = new Map(); // ip -> { count, lockedUntil }

function isLoopback(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function clientIp(req) {
  const direct = req.socket.remoteAddress || 'unknown';
  // Behind a reverse proxy on the same machine every request comes from loopback;
  // then use the address the proxy forwards.
  if (isLoopback(direct) && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return direct;
}

/** Minutes left on a lockout, or 0 when this IP may try to log in. */
function lockoutMinutes(req) {
  const entry = failedLogins.get(clientIp(req));
  if (!entry || entry.lockedUntil <= Date.now()) return 0;
  return Math.ceil((entry.lockedUntil - Date.now()) / 60000);
}

function recordFailedLogin(req) {
  const ip = clientIp(req);
  const entry = failedLogins.get(ip) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILED_LOGINS) {
    entry.count = 0;
    entry.lockedUntil = Date.now() + LOCKOUT_MS;
  }
  failedLogins.set(ip, entry);
}

function clearFailedLogins(req) {
  failedLogins.delete(clientIp(req));
}

/**
 * The very first password may only be created from this machine itself, so a server that
 * goes online before a password exists cannot be claimed by someone else.
 */
function canSetupFromHere(req) {
  return (
    !hasPassword() &&
    isLoopback(req.socket.remoteAddress) &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-real-ip']
  );
}

/** Reject cross-site writes: a browser always sends Origin on POST/PUT/DELETE. */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients (curl) — still need the cookie
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = {
  MIN_PASSWORD_LENGTH,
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
  sameOrigin
};
