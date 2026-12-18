// # Header keamanan
const crypto = require('node:crypto');

const CDN = 'https://cdnjs.cloudflare.com';
const MAPS = 'https://www.google.com https://maps.google.com';

function setSecurityHeaders(res, https) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  if (https) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
}

// # Hanya script milik halaman
function htmlPolicy(html) {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`
  );
  return [
    "default-src 'none'",
    `script-src ${hashes.join(' ') || "'none'"}`,
    `style-src 'unsafe-inline' ${CDN}`,
    `font-src ${CDN}`,
    "img-src 'self' data:",
    "connect-src 'self'",
    `frame-src ${MAPS}`,
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'"
  ].join('; ');
}

// # Cek isi file WebP
function isWebp(buf) {
  return (
    buf.length > 20 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.readUInt32LE(4) + 8 === buf.length &&
    /^WEBPVP8[ LX]$/.test(buf.toString('latin1', 8, 16))
  );
}

module.exports = { setSecurityHeaders, htmlPolicy, isWebp };
