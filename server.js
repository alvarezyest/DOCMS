const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, uploadDir } = require('./db');
const auth = require('./auth');

// # API publik
const PUBLIC_API = new Set([
  'GET /api/bootstrap',
  'POST /api/track',
  'GET /api/session',
  'POST /api/login',
  'POST /api/logout',
  'POST /api/setup'
]);

function cleanPostI18n(input) {
  const out = {};
  for (const lang of ['en']) {
    const src = input && typeof input === 'object' ? input[lang] : null;
    if (!src || typeof src !== 'object') continue;
    const fields = {};
    for (const f of ['title', 'excerpt', 'content']) {
      const v = String(src[f] || '').trim();
      if (v) fields[f] = v;
    }
    if (Object.keys(fields).length) out[lang] = fields;
  }
  return JSON.stringify(out);
}

function isSiteRoute(pathname, authed) {
  let parts;
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return false;
  }
  if (parts.length === 1) {
    return Boolean(db.prepare('SELECT 1 FROM pages WHERE slug = ?').get(parts[0]));
  }
  if (parts.length === 2 && parts[0] === 'blog') {
    const sql = `SELECT 1 FROM posts WHERE slug = ? ${authed ? '' : "AND status = 'published'"}`;
    return Boolean(db.prepare(sql).get(parts[1]));
  }
  return false;
}

function legacyRedirect(parsedUrl) {
  const q = new URLSearchParams(parsedUrl.searchParams);
  const page = q.get('page');
  const post = q.get('post');
  if (!page && !post) return null;
  q.delete('page');
  q.delete('post');
  const path = post
    ? `/blog/${encodeURIComponent(post)}`
    : page === 'home'
      ? '/'
      : `/${encodeURIComponent(page)}`;
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

// # Tema
const THEMES = { glass: '#5fd8d2', dark: '#071a1d', white: '#f4f5f7' };

function getTheme() {
  const { name } = getSetting('theme_config');
  return Object.hasOwn(THEMES, name) ? name : 'glass';
}

function renderSite(filePath) {
  const theme = getTheme();
  return fs
    .readFileSync(filePath, 'utf8')
    .replace('<html lang="id">', `<html lang="id" data-theme="${theme}">`)
    .replace('<meta name="theme-color" content="#5fd8d2">', `<meta name="theme-color" content="${THEMES[theme]}">`);
}

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 8 * 1024 * 1024) {
        reject(new Error('Payload terlalu besar'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function getSetting(key, fallback = {}) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

function setSetting(key, value) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    key,
    JSON.stringify(value)
  );
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;
  const method = req.method;

  try {
    const authed = auth.isAuthenticated(req);

    // # Auth
    if (pathname.startsWith('/api/')) {
      if (method !== 'GET' && !auth.sameOrigin(req)) {
        return sendJson(res, 403, { error: 'Permintaan lintas situs ditolak' });
      }
      if (!PUBLIC_API.has(`${method} ${pathname}`) && !authed) {
        return sendJson(res, 401, { error: 'Silakan login terlebih dahulu' });
      }
    }

    if (method === 'GET' && pathname === '/api/session') {
      return sendJson(res, 200, {
        authenticated: authed,
        needsSetup: !auth.hasPassword(),
        canSetup: auth.canSetupFromHere(req),
        minLength: auth.MIN_PASSWORD_LENGTH
      });
    }

    if (method === 'POST' && pathname === '/api/setup') {
      if (auth.hasPassword()) return sendJson(res, 409, { error: 'Password admin sudah dibuat' });
      if (!auth.canSetupFromHere(req)) {
        return sendJson(res, 403, { error: 'Password pertama hanya bisa dibuat dari komputer server (localhost)' });
      }
      const body = await readJsonBody(req);
      const problem = auth.validatePassword(body.password);
      if (problem) return sendJson(res, 400, { error: problem });
      auth.setPassword(body.password);
      res.setHeader('Set-Cookie', auth.sessionCookie(req, auth.createSession()));
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/login') {
      const wait = auth.lockoutMinutes(req);
      if (wait) return sendJson(res, 429, { error: `Terlalu banyak percobaan. Coba lagi dalam ${wait} menit.` });
      const body = await readJsonBody(req);
      if (!auth.verifyPassword(body.password)) {
        auth.recordFailedLogin(req);
        return sendJson(res, 401, { error: 'Password salah' });
      }
      auth.clearFailedLogins(req);
      res.setHeader('Set-Cookie', auth.sessionCookie(req, auth.createSession()));
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/logout') {
      auth.destroySession(req);
      res.setHeader('Set-Cookie', auth.clearCookie(req));
      return sendJson(res, 200, { ok: true });
    }

    // # API

    // # Data situs
    if (method === 'GET' && pathname === '/api/bootstrap') {
      const pagesRows = db.prepare('SELECT * FROM pages').all();
      const pages = {};
      for (const row of pagesRows) {
        pages[row.slug] = {
          slug: row.slug,
          title: row.title,
          width: row.width,
          height: row.height,
          blocks: JSON.parse(row.blocks),
          updated_at: row.updated_at
        };
      }
      const posts = db
        .prepare(`SELECT * FROM posts ${authed ? '' : "WHERE status = 'published'"} ORDER BY id DESC`)
        .all()
        .map((p) => ({ ...p, i18n: JSON.parse(p.i18n || '{}') }));
      const menus = db.prepare('SELECT * FROM menus ORDER BY sort_order ASC, id ASC').all();
      const profile = getSetting('profile_config');
      const nav = getSetting('nav_config');
      const seo = getSetting('seo_config');

      return sendJson(res, 200, { pages, posts, menus, profile, nav, seo, theme: getTheme() });
    }

    // # Halaman
    if (method === 'PUT' && pathname.startsWith('/api/pages/')) {
      const slug = decodeURIComponent(pathname.replace('/api/pages/', ''));
      const body = await readJsonBody(req);
      const width = Math.max(320, Math.min(1400, Number(body.width) || 600));
      const height = Math.max(240, Math.min(2000, Number(body.height) || 400));
      const blocks = Array.isArray(body.blocks) ? body.blocks : [];
      const now = new Date().toISOString();

      const exists = db.prepare('SELECT slug FROM pages WHERE slug = ?').get(slug);
      if (!exists) return sendJson(res, 404, { error: 'Halaman tidak ditemukan' });

      db.prepare(
        'UPDATE pages SET width = ?, height = ?, blocks = ?, updated_at = ? WHERE slug = ?'
      ).run(width, height, JSON.stringify(blocks), now, slug);

      return sendJson(res, 200, { ok: true, slug, width, height, updated_at: now });
    }

    // # Artikel
    if (method === 'POST' && pathname === '/api/posts') {
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      if (!title) return sendJson(res, 400, { error: 'Judul artikel wajib diisi' });

      const slug =
        title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') +
        '-' +
        crypto.randomBytes(2).toString('hex');
      const excerpt = String(body.excerpt || '').trim();
      const content = String(body.content || '').trim();
      const status = body.status === 'draft' ? 'draft' : 'published';
      const category = String(body.category || '').trim() || 'Umum';
      const createdAt = new Date().toISOString().slice(0, 10);

      const info = db
        .prepare(
          'INSERT INTO posts (title, slug, excerpt, content, category, status, created_at, i18n) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(title, slug, excerpt, content, category, status, createdAt, cleanPostI18n(body.i18n));

      return sendJson(res, 201, { ok: true, id: Number(info.lastInsertRowid) });
    }

    if (method === 'PUT' && pathname.startsWith('/api/posts/')) {
      const id = Number(pathname.replace('/api/posts/', ''));
      const body = await readJsonBody(req);
      db.prepare(
        'UPDATE posts SET title = ?, excerpt = ?, content = ?, category = ?, status = ?, i18n = ? WHERE id = ?'
      ).run(
        String(body.title || ''),
        String(body.excerpt || ''),
        String(body.content || ''),
        String(body.category || '').trim() || 'Umum',
        body.status === 'draft' ? 'draft' : 'published',
        cleanPostI18n(body.i18n),
        id
      );
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'DELETE' && pathname.startsWith('/api/posts/')) {
      const id = Number(pathname.replace('/api/posts/', ''));
      db.prepare('DELETE FROM posts WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true });
    }

    // # Menu
    if (method === 'PUT' && pathname === '/api/menu') {
      const body = await readJsonBody(req);
      if (body.nav) {
        const currentNav = getSetting('nav_config');
        setSetting('nav_config', { ...currentNav, ...body.nav });
      }
      if (Array.isArray(body.menus)) {
        db.exec('DELETE FROM menus');
        const insert = db.prepare('INSERT INTO menus (label, slug, sort_order) VALUES (?, ?, ?)');
        body.menus.forEach((m, idx) => {
          if (m.label && m.slug) {
            insert.run(String(m.label).trim(), String(m.slug).trim(), idx + 1);
          }
        });
      }
      return sendJson(res, 200, { ok: true });
    }

    // # SEO
    if (method === 'PUT' && pathname === '/api/seo') {
      const body = await readJsonBody(req);
      const currentSeo = getSetting('seo_config');
      setSetting('seo_config', { ...currentSeo, ...body });
      return sendJson(res, 200, { ok: true });
    }

    // # Tema
    if (method === 'PUT' && pathname === '/api/theme') {
      const { theme } = await readJsonBody(req);
      if (!Object.hasOwn(THEMES, theme)) return sendJson(res, 400, { error: 'Tema tidak dikenal' });
      setSetting('theme_config', { name: theme });
      return sendJson(res, 200, { ok: true, theme });
    }

    // # Profil
    if (method === 'PUT' && pathname === '/api/profile') {
      const body = await readJsonBody(req);
      const currentProfile = getSetting('profile_config');
      setSetting('profile_config', { ...currentProfile, ...body });
      return sendJson(res, 200, { ok: true });
    }

    // # Unggah gambar
    if (method === 'POST' && pathname === '/api/upload') {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || '');
      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,(.+)$/);
      if (!match) {
        return sendJson(res, 400, { error: 'Format gambar tidak didukung (gunakan PNG/JPG/WEBP/SVG)' });
      }
      const ext = match[1] === 'svg+xml' ? 'svg' : match[1] === 'jpeg' ? 'jpg' : match[1];
      const filename = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const buffer = Buffer.from(match[2], 'base64');
      fs.writeFileSync(path.join(uploadDir, filename), buffer);

      return sendJson(res, 200, { ok: true, url: `/uploads/${filename}` });
    }

    // # Statistik
    if (method === 'POST' && pathname === '/api/track') {
      const body = await readJsonBody(req);
      db.prepare(
        'INSERT INTO analytics (path, referrer, user_agent, created_at) VALUES (?, ?, ?, ?)'
      ).run(
        String(body.path || '/'),
        String(req.headers.referer || 'direct'),
        String(req.headers['user-agent'] || 'unknown'),
        new Date().toISOString()
      );
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/analytics') {
      const totalViews = db.prepare('SELECT COUNT(*) as c FROM analytics').get().c;
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const todayViews = db
        .prepare('SELECT COUNT(*) as c FROM analytics WHERE created_at LIKE ?')
        .get(`${todayPrefix}%`).c;

      const topPages = db
        .prepare(
          'SELECT path, COUNT(*) as views FROM analytics GROUP BY path ORDER BY views DESC LIMIT 5'
        )
        .all();

      const daily = db
        .prepare(
          `SELECT substr(created_at, 1, 10) as day, COUNT(*) as views
           FROM analytics
           GROUP BY day
           ORDER BY day DESC
           LIMIT 7`
        )
        .all()
        .reverse();

      const recent = db
        .prepare('SELECT path, referrer, created_at FROM analytics ORDER BY id DESC LIMIT 8')
        .all();

      return sendJson(res, 200, { totalViews, todayViews, topPages, daily, recent });
    }

    // # File statis
    let filePath;
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
      if (!authed) return redirect(res, '/login');
      res.setHeader('Cache-Control', 'no-store');
      filePath = path.join(PUBLIC_DIR, 'admin.html');
    } else if (pathname === '/login' || pathname === '/login.html') {
      if (authed) return redirect(res, '/admin');
      filePath = path.join(PUBLIC_DIR, 'login.html');
    } else if (pathname === '/') {
      const target = method === 'GET' && legacyRedirect(parsedUrl);
      if (target) {
        res.writeHead(301, { Location: target });
        return res.end();
      }
      filePath = path.join(PUBLIC_DIR, 'index.html');
    } else {
      const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      filePath = path.join(PUBLIC_DIR, safePath);
    }

    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    const isFile = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    if (!isFile && (method === 'GET' || method === 'HEAD') && isSiteRoute(pathname, authed)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      if (filePath === path.join(PUBLIC_DIR, 'index.html')) {
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext], 'Cache-Control': 'no-cache' });
        return res.end(renderSite(filePath));
      }
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`DOCMS berjalan di http://localhost:${PORT}`);
  console.log(`Dashboard Admin: http://localhost:${PORT}/admin`);
});
