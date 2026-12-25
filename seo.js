// # Data untuk mesin pencari (Google)
const LANGS = ['id', 'en'];
// Kode Google Search Console; kolom di Dashboard → SEO menggantikannya bila diisi
const GOOGLE_VERIFICATION = '89j0bcb_CtVDX3cmBzwBrLSg4CggqDIU0B3o8ENP0XA';

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Alamat situs dari request; SITE_URL bisa dipakai bila proxy mengirim host yang salah
function siteBase(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  const host = String(req.headers.host || '');
  const safe = /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? host : 'localhost';
  const local = /^(localhost|127\.0\.0\.1)(:|$)/i.test(safe);
  const https = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);
  return `${https || !local ? 'https' : 'http'}://${safe}`;
}

const pagePath = (slug) => (slug === 'home' ? '/' : `/${encodeURIComponent(slug)}`);
const postPath = (slug) => `/blog/${encodeURIComponent(slug)}`;
const langUrl = (base, path, lang) => `${base}${path}${lang === 'id' ? '' : `?lang=${lang}`}`;

function translate(data, lang) {
  return { ...data, ...(data.i18n && data.i18n[lang]) };
}

function pageMeta(db, seoConfig, pathname, lang) {
  const seo = translate(seoConfig, lang);
  const siteName = seo.author || 'DOCMS';
  const meta = {
    title: seo.metaTitle || siteName,
    description: seo.metaDescription || '',
    path: '/',
    type: 'website'
  };
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);

  if (parts.length === 2 && parts[0] === 'blog') {
    const row = db.prepare("SELECT * FROM posts WHERE slug = ? AND status = 'published'").get(parts[1]);
    if (!row) return null;
    const post = translate({ ...row, i18n: JSON.parse(row.i18n || '{}') }, lang);
    return {
      title: `${post.title} — ${siteName}`,
      description: post.excerpt || meta.description,
      path: postPath(row.slug),
      type: 'article'
    };
  }
  if (parts.length === 1 && parts[0] !== 'home') {
    const page = db.prepare('SELECT slug, title FROM pages WHERE slug = ?').get(parts[0]);
    if (!page) return null;
    return { ...meta, title: `${page.title} — ${siteName}`, path: pagePath(page.slug) };
  }
  return meta;
}

// Isi judul, deskripsi, canonical, dan Open Graph langsung di HTML dari server
function applySeoTags(html, { db, seo, req, url }) {
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'id';
  const meta = pageMeta(db, seo, url.pathname, lang);
  if (!meta) return html.replace('</head>', '  <meta name="robots" content="noindex">\n</head>');

  const base = siteBase(req);
  const canonical = langUrl(base, meta.path, lang);
  const localized = translate(seo, lang);
  const tags = [
    `<link rel="canonical" id="seo-canonical" href="${escapeHtml(canonical)}">`,
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${escapeHtml(langUrl(base, meta.path, l))}">`),
    `<meta property="og:type" content="${meta.type}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`
  ];
  if (seo.ogImage) tags.push(`<meta property="og:image" content="${escapeHtml(new URL(seo.ogImage, base).href)}">`);

  // Boleh ditempel kodenya saja atau seluruh tag <meta> dari Search Console
  const code = String(seo.googleVerification || GOOGLE_VERIFICATION).trim();
  const token = (code.match(/content=["']([^"']+)["']/) || [null, code])[1].replace(/^google-site-verification=/, '');
  if (token) tags.push(`<meta name="google-site-verification" content="${escapeHtml(token)}">`);

  return html
    .replace(/<title id="seo-title">[^<]*<\/title>/, () => `<title id="seo-title">${escapeHtml(meta.title)}</title>`)
    .replace(
      '<meta name="description" id="seo-desc" content="">',
      () => `<meta name="description" id="seo-desc" content="${escapeHtml(meta.description)}">`
    )
    .replace(
      '<meta name="keywords" id="seo-keys" content="">',
      () => `<meta name="keywords" id="seo-keys" content="${escapeHtml(localized.keywords)}">`
    )
    .replace('</head>', () => `  ${tags.join('\n  ')}\n</head>`);
}

function robotsTxt(req) {
  return `User-agent: *\nAllow: /\n\nSitemap: ${siteBase(req)}/sitemap.xml\n`;
}

// Hanya halaman publik dan artikel yang sudah terbit
function sitemapXml(db, req) {
  const base = siteBase(req);
  const entries = [
    ...db.prepare('SELECT slug, updated_at FROM pages').all().map((p) => [pagePath(p.slug), p.updated_at]),
    ...db
      .prepare("SELECT slug, created_at FROM posts WHERE status = 'published' ORDER BY id DESC")
      .all()
      .map((p) => [postPath(p.slug), p.created_at])
  ];
  const urls = entries.flatMap(([path, date]) =>
    LANGS.map((lang) => {
      const lastmod = /^\d{4}-\d{2}-\d{2}/.test(date) ? `<lastmod>${date.slice(0, 10)}</lastmod>` : '';
      return `  <url><loc>${escapeHtml(langUrl(base, path, lang))}</loc>${lastmod}</url>`;
    })
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

module.exports = { applySeoTags, robotsTxt, sitemapXml };
