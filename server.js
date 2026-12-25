const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, uploadDir } = require('./db');
const auth = require('./auth');
const { setSecurityHeaders, htmlPolicy, isWebp } = require('./security');
const { applySeoTags, robotsTxt, sitemapXml } = require('./seo');

const MAX_JSON_BYTES = 1024 * 1024;
const MAX_PUBLIC_BYTES = 8 * 1024;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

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

// # Gambar latar
function isUploadedImage(url) {
  return (
    typeof url === 'string' &&
    /^\/uploads\/[\w-]+\.webp$/.test(url) &&
    fs.existsSync(path.join(uploadDir, path.basename(url)))
  );
}

function getBackground() {
  const { background } = getSetting('theme_config');
  return isUploadedImage(background) ? background : '';
}

// # Jenis latar
const BG_ANIMATIONS = ['fluid', 'bubble', 'soda', 'snow'];
const BG_TYPES = ['theme', 'image', ...BG_ANIMATIONS];

function getBgType() {
  const { bgType } = getSetting('theme_config');
  if (BG_ANIMATIONS.includes(bgType) || bgType === 'theme') return bgType;
  return getBackground() ? 'image' : 'theme';
}

function renderHtml(filePath) {
  const theme = getTheme();
  const bgType = getBgType();
  let bgAttr = '';
  if (bgType === 'image') bgAttr = ` data-bg style="--bg-image: url('${getBackground()}')"`;
  else if (bgType !== 'theme') bgAttr = ` data-fx="${bgType}"`;
  return fs
    .readFileSync(filePath, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace('<html lang="id">', `<html lang="id" data-theme="${theme}"${bgAttr}>`)
    .replace('<meta name="theme-color" content="#5fd8d2">', `<meta name="theme-color" content="${THEMES[theme]}">`);
}

// # Logout otomatis
const IDLE_SCRIPT = fs
  .readFileSync(path.join(__dirname, 'idle-logout.js'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace('__IDLE_MS__', auth.SESSION_IDLE_MS);

function addIdleScript(html) {
  const end = html.lastIndexOf('</body>');
  return `${html.slice(0, end)}<script>${IDLE_SCRIPT}</script>\n${html.slice(end)}`;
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
  '.gif': 'image/gif',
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

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const tooLarge = () => reject(httpError(413, 'Ukuran data terlalu besar'));
    if (Number(req.headers['content-length']) > limit) return tooLarge();
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        return tooLarge();
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit = MAX_JSON_BYTES) {
  const text = (await readBody(req, limit)).toString('utf8');
  try {
    const data = text ? JSON.parse(text) : {};
    if (data && typeof data === 'object') return data;
  } catch {}
  throw httpError(400, 'Format JSON tidak valid');
}

function getSetting(key, fallback = {}) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

// # Dipakai situs publik
function isImageInUse(url) {
  return (
    getSetting('profile_config').avatar === url ||
    getSetting('nav_config').logoUrl === url ||
    (getBgType() === 'image' && getBackground() === url)
  );
}

function setSetting(key, value) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    key,
    JSON.stringify(value)
  );
}

const server = http.createServer(async (req, res) => {
  try {
    setSecurityHeaders(res, auth.isHttps(req));
    const url = `http://localhost${req.url}`;
    if (!URL.canParse(url)) return sendJson(res, 400, { error: 'Alamat tidak valid' });
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname;
    const method = req.method;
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
      const body = await readJsonBody(req, MAX_PUBLIC_BYTES);
      const problem = auth.validatePassword(body.password);
      if (problem) return sendJson(res, 400, { error: problem });
      auth.setPassword(body.password);
      res.setHeader('Set-Cookie', auth.sessionCookie(req, auth.createSession()));
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/login') {
      const body = await readJsonBody(req, MAX_PUBLIC_BYTES);
      const wait = auth.lockoutMinutes(req);
      if (wait) {
        res.setHeader('Retry-After', wait * 60);
        return sendJson(res, 429, { error: `Terlalu banyak percobaan. Coba lagi dalam ${wait} menit.` });
      }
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

    // # Admin aktif
    if (method === 'POST' && pathname === '/api/touch') {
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

      const bgType = getBgType();
      const background = authed || bgType === 'image' ? getBackground() : '';

      return sendJson(res, 200, { pages, posts, menus, profile, nav, seo, theme: getTheme(), bgType, background });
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
      const { theme, background = getBackground(), bgType = getBgType() } = await readJsonBody(req);
      if (!Object.hasOwn(THEMES, theme)) return sendJson(res, 400, { error: 'Tema tidak dikenal' });
      if (background !== '' && !isUploadedImage(background)) {
        return sendJson(res, 400, { error: 'Gambar latar tidak ditemukan' });
      }
      if (!BG_TYPES.includes(bgType)) return sendJson(res, 400, { error: 'Jenis latar tidak dikenal' });
      setSetting('theme_config', { name: theme, background, bgType });
      return sendJson(res, 200, { ok: true, theme, background, bgType: getBgType() });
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
      const image = await readBody(req, MAX_UPLOAD_BYTES);
      if (!isWebp(image)) return sendJson(res, 400, { error: 'Gambar harus berformat WebP' });
      const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.webp`;
      fs.writeFileSync(path.join(uploadDir, filename), image, { flag: 'wx' });
      return sendJson(res, 200, { ok: true, url: `/uploads/${filename}` });
    }

    // # Statistik
    if (method === 'POST' && pathname === '/api/track') {
      const body = await readJsonBody(req, MAX_PUBLIC_BYTES);
      db.prepare(
        'INSERT INTO analytics (path, referrer, user_agent, created_at) VALUES (?, ?, ?, ?)'
      ).run(
        String(body.path || '/').slice(0, 200),
        String(req.headers.referer || 'direct').slice(0, 300),
        String(req.headers['user-agent'] || 'unknown').slice(0, 300),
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

    // # Gambar unggahan
    if (['GET', 'HEAD'].includes(method) && pathname.startsWith('/uploads/')) {
      const name = pathname.slice('/uploads/'.length);
      const file = path.join(uploadDir, name);
      const allowed = /^[\w-]+\.(webp|png|jpe?g|gif|svg)$/i.test(name) && (authed || isImageInUse(pathname));
      if (!allowed || !fs.existsSync(file)) return sendJson(res, 404, { error: 'Gambar tidak ditemukan' });
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(name).toLowerCase()],
        'Cache-Control': 'private, max-age=3600'
      });
      return fs.createReadStream(file).pipe(res);
    }

    // # Mesin pencari
    if ((method === 'GET' || method === 'HEAD') && (pathname === '/robots.txt' || pathname === '/sitemap.xml')) {
      const xml = pathname === '/sitemap.xml';
      res.writeHead(200, { 'Content-Type': `${xml ? 'application/xml' : 'text/plain'}; charset=utf-8` });
      return res.end(xml ? sitemapXml(db, req) : robotsTxt(req));
    }

    // # File statis
    let filePath;
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
      if (!authed) return redirect(res, '/login');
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

    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    const isFile = fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    if (!isFile && (method === 'GET' || method === 'HEAD') && isSiteRoute(pathname, authed)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.html') {
        const isAdminPage = filePath === path.join(PUBLIC_DIR, 'admin.html');
        if (isAdminPage && !authed) return redirect(res, '/login');
        let html = renderHtml(filePath);
        if (filePath === path.join(PUBLIC_DIR, 'index.html')) {
          html = applySeoTags(html, { db, seo: getSetting('seo_config'), req, url: parsedUrl });
        } else {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        if (authed && filePath !== path.join(PUBLIC_DIR, 'login.html')) html = addIdleScript(html);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext],
          'Content-Security-Policy': htmlPolicy(html),
          'Cache-Control': isAdminPage ? 'no-store' : 'no-cache'
        });
        return res.end(html);
      }
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  } catch (err) {
    if (!err.status) console.error(err);
    if (res.headersSent) return res.destroy();
    if (err.status === 413) res.setHeader('Connection', 'close');
    sendJson(res, err.status || 500, { error: err.status ? err.message : 'Terjadi kesalahan di server' });
  }
});

server.listen(PORT, () => {
  console.log(`DOCMS berjalan di http://localhost:${PORT}`);
  console.log(`Dashboard Admin: http://localhost:${PORT}/admin`);
});
