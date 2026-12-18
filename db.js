const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
const uploadDir = path.join(dataDir, 'uploads');
const oldUploadDir = path.join(__dirname, 'public', 'uploads');

fs.mkdirSync(uploadDir, { recursive: true });

// # Pindahkan gambar lama dari folder publik
if (fs.existsSync(oldUploadDir)) {
  for (const name of fs.readdirSync(oldUploadDir)) {
    const target = path.join(uploadDir, name);
    if (name.startsWith('.') || fs.existsSync(target)) continue;
    try {
      fs.renameSync(path.join(oldUploadDir, name), target);
    } catch (err) {
      console.error(`Gagal memindahkan ${name}: ${err.message}`);
    }
  }
}

const db = new DatabaseSync(path.join(dataDir, 'cms.sqlite'));

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pages (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    width INTEGER NOT NULL DEFAULT 600,
    height INTEGER NOT NULL DEFAULT 400,
    blocks TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    excerpt TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'published',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS menus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    slug TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL,
    referrer TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL
  );
`);

// # Migrasi kolom
const postColumns = db.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
if (!postColumns.includes('category')) {
  db.exec("ALTER TABLE posts ADD COLUMN category TEXT NOT NULL DEFAULT 'Umum'");
}
if (!postColumns.includes('i18n')) {
  db.exec("ALTER TABLE posts ADD COLUMN i18n TEXT NOT NULL DEFAULT '{}'");
}

const SEED_POSTS = [
  {
    title: 'Membangun CMS Tanpa Dependensi dengan Node.js Native & SQLite',
    slug: 'cms-nodejs-native-sqlite',
    category: 'Backend',
    created_at: '2026-12-10',
    excerpt: 'Mengapa modul bawaan node:sqlite dan node:http sudah lebih dari cukup untuk aplikasi web modern yang cepat.',
    content: [
      'Mengurangi ketergantungan pada ratusan paket pihak ketiga membuat aplikasi lebih aman, mudah dirawat, dan memiliki waktu cold-start yang instan. Setiap paket yang dipasang adalah kode yang harus dipercaya, diperbarui, dan diaudit.',
      'Sejak Node.js 22.5, modul node:sqlite tersedia bawaan. Operasi database relasional berjalan sinkron dan cepat dalam satu berkas tunggal, tanpa driver native yang perlu dikompilasi. Dipadukan dengan node:http untuk routing sederhana dan node:fs untuk berkas statis, kebutuhan sebuah CMS kecil sudah terpenuhi.',
      'Kuncinya adalah disiplin: satu tabel untuk satu tanggung jawab, data blok halaman disimpan sebagai JSON, dan API dibuat sesedikit mungkin. Hasilnya adalah aplikasi yang bisa dibaca habis dalam satu sore dan dijalankan cukup dengan perintah node server.js.'
    ].join('\n\n')
  },
  {
    title: 'Prinsip Desain Minimalis pada Antarmuka Aplikasi Produktivitas',
    slug: 'prinsip-desain-minimalis-ui',
    category: 'Desain UI',
    created_at: '2026-12-14',
    excerpt: 'Menjaga fokus pengguna dengan ruang putih yang lega, hierarki tipografi jelas, dan kartu mengambang.',
    content: [
      'Antarmuka yang baik tidak memaksa pengguna berpikir keras. Setiap elemen di layar harus punya alasan untuk berada di sana; jika tidak, ia hanya menambah beban kognitif.',
      'Latar putih bersih dengan elemen kartu mengambang memberikan pemisahan visual yang lembut tanpa garis pembatas yang kaku. Bayangan tipis dan ruang putih yang konsisten sudah cukup untuk mengelompokkan informasi.',
      'Hierarki tipografi melakukan sisanya: satu ukuran untuk judul, satu untuk isi, satu untuk keterangan. Warna aksen dipakai hemat, hanya untuk hal yang benar-benar perlu diperhatikan, sehingga ketika muncul, mata langsung tertuju ke sana.'
    ].join('\n\n')
  },
  {
    title: 'Pure Function di Haskell: Pelajaran untuk Programmer Imperatif',
    slug: 'pure-function-haskell',
    category: 'Haskell',
    created_at: '2026-12-16',
    excerpt: 'Apa yang terjadi ketika bahasa pemrograman memaksa Anda memisahkan logika dari efek samping, dan mengapa itu justru membebaskan.',
    content: [
      'Di Haskell, sebuah fungsi dengan tipe Int -> Int dijamin tidak membaca berkas, tidak mengubah variabel global, dan tidak bergantung pada jam sistem. Untuk input yang sama, hasilnya selalu sama. Jaminan ini bukan konvensi tim, melainkan ditegakkan oleh compiler.',
      'Efek samping tetap ada, tetapi tampil jelas di tipe: fungsi yang berinteraksi dengan dunia luar bertipe IO. Cukup dengan membaca signature, kita tahu bagian mana dari program yang murni dan mudah diuji, serta bagian mana yang menyentuh dunia nyata.',
      'Pelajaran ini bisa dibawa ke bahasa apa pun. Dorong I/O ke tepi program, jaga inti logika tetap berupa fungsi murni yang menerima data dan mengembalikan data. Kode menjadi lebih mudah diuji, lebih mudah dipahami, dan lebih aman untuk diubah.'
    ].join('\n\n')
  },
  {
    title: 'Menyiapkan Server Linux Minimal untuk Aplikasi Node.js',
    slug: 'server-linux-minimal-nodejs',
    category: 'Linux',
    created_at: '2026-12-12',
    excerpt: 'Langkah ringkas agar aplikasi Node.js berjalan stabil di VPS: pengguna khusus, systemd, dan reverse proxy.',
    content: [
      'Server yang baik adalah server yang membosankan: tidak banyak layanan yang berjalan, tidak ada yang dijalankan sebagai root, dan semuanya bisa dijelaskan dalam beberapa baris konfigurasi.',
      'Mulailah dengan membuat pengguna khusus tanpa akses login untuk aplikasi, lalu jalankan aplikasi sebagai layanan systemd. Dengan Restart=on-failure, proses yang mati akan hidup kembali dengan sendirinya, dan journalctl menyimpan log tanpa perlu alat tambahan.',
      'Terakhir, letakkan reverse proxy seperti Nginx atau Caddy di depan aplikasi untuk menangani HTTPS dan kompresi. Aplikasi Node.js cukup mendengarkan di localhost, sementara firewall hanya membuka port 22, 80, dan 443.'
    ].join('\n\n')
  }
];

function seedDatabase() {
  const defaultAvatarSvg = `data:image/svg+xml;utf8,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f1f5f9"/>
          <stop offset="100%" stop-color="#e2e8f0"/>
        </linearGradient>
      </defs>
      <rect width="160" height="160" rx="80" fill="url(#g)"/>
      <circle cx="80" cy="62" r="28" fill="#334155"/>
      <path d="M32 142c6-26 26-40 48-40s42 14 48 40" fill="#334155"/>
      <text x="80" y="152" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#64748b" font-weight="600">DR</text>
    </svg>
  `)}`;

  const defaultSettings = {
    profile_config: {
      name: 'Doni Ramdhani',
      role: 'Full Stack Programmer & Systems Architect',
      bio: 'Membangun aplikasi web, mobile, dan desktop yang ringan, cepat, dan berorientasi pada efisiensi arsitektur.',
      email: 'alvarezyrh@gmail.com',
      website: 'https://vzy.my.id',
      location: 'Jakarta, Indonesia',
      whatsapp: '6285893492774',
      avatar: defaultAvatarSvg
    },
    nav_config: {
      bgColor: '#ffffff',
      textColor: '#1e293b',
      height: 54,
      width: 600,
      logoText: 'DO/NI',
      logoUrl: ''
    },
    seo_config: {
      metaTitle: 'Doni Ramdhani — Full Stack Programmer & Portfolio',
      metaDescription: 'Portofolio minimalis Doni Ramdhani. Spesialis pengembangan web full-stack, mobile, desktop utilities, dan arsitektur sistem ringan.',
      keywords: 'Doni Ramdhani, Full Stack Programmer, NodeJS, SQLite, Web Developer, Portfolio',
      author: 'Doni Ramdhani',
      ogImage: ''
    }
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, val] of Object.entries(defaultSettings)) {
    insertSetting.run(key, JSON.stringify(val));
  }

  const menuCount = db.prepare('SELECT COUNT(*) as c FROM menus').get().c;
  if (menuCount === 0) {
    const insertMenu = db.prepare('INSERT INTO menus (label, slug, sort_order) VALUES (?, ?, ?)');
    [
      ['Home', 'home', 1],
      ['About', 'about', 2],
      ['Project', 'project', 3],
      ['Blog', 'blog', 4],
      ['Contact', 'contact', 5]
    ].forEach(([label, slug, order]) => insertMenu.run(label, slug, order));
  }

  const pageCount = db.prepare('SELECT COUNT(*) as c FROM pages').get().c;
  if (pageCount === 0) {
    const now = new Date().toISOString();
    const pagesData = [
      {
        slug: 'home',
        title: 'Home',
        width: 600,
        height: 550,
        blocks: [
          {
            id: 'blk-home-1',
            type: 'hero_profile',
            data: {
              greeting: 'Halo, saya',
              name: 'Doni Ramdhani',
              subtitle: 'Full Stack Programmer — Web, Mobile & Desktop Systems',
              summary: 'Fokus merancang perangkat lunak minimalis, tanpa dependensi berlebih, serta antarmuka yang bersih dan presisi.'
            }
          },
          {
            id: 'blk-home-2',
            type: 'quick_highlights',
            data: {
              items: [
                { label: 'Fokus Utama', value: 'Full Stack Web, Android & Desktop', icon: 'fa-solid fa-laptop-code' },
                { label: 'Tech Stack', value: 'Haskell, Node.js, Go, Rust, Python, PHP, SQLite', icon: 'fa-solid fa-layer-group' },
                { label: 'Domisili', value: 'Jakarta, Indonesia', icon: 'fa-solid fa-location-dot' }
              ]
            }
          },
          {
            id: 'blk-home-3',
            type: 'terminal',
            data: {
              title: 'bash — ~',
              intro: ['whoami', 'skills', 'ls']
            }
          }
        ]
      },
      {
        slug: 'about',
        title: 'About',
        width: 600,
        height: 550,
        blocks: [
          {
            id: 'blk-about-1',
            type: 'text_section',
            data: {
              heading: 'Tentang Saya',
              body: 'Saya Doni Ramdhani, seorang Full Stack Programmer yang mengutamakan kesederhanaan arsitektur dan kecepatan eksekusi. Terbiasa membangun sistem dari lapisan kernel & server Linux hingga antarmuka pengguna yang ringan dan responsif.'
            }
          },
          {
            id: 'blk-about-work',
            type: 'work_history',
            data: {
              heading: 'Pernah Bekerja di',
              items: [{ label: 'TRPN' }, { label: 'RECTOVERSO' }, { label: 'JSPP' }, { label: 'DANAMON' }]
            }
          },
          {
            id: 'blk-about-2',
            type: 'skill_bars',
            data: {
              heading: 'Kompetensi',
              items: [
                { label: 'Haskell', level: 85 },
                { label: 'Native Node.js & SQLite', level: 90 },
                { label: 'PHP & Laravel / Vanilla', level: 85 },
                { label: 'Rust & Go Systems', level: 70 },
                { label: 'Python Desktop (PyQt)', level: 80 },
                { label: 'Android App Development', level: 75 },
                { label: 'Linux Server & Desktop Environment', level: 88 }
              ]
            }
          }
        ]
      },
      {
        slug: 'project',
        title: 'Project',
        width: 600,
        height: 550,
        blocks: [
          {
            id: 'blk-proj-1',
            type: 'project_list',
            data: {
              heading: 'Proyek Terpilih',
              projects: [
                {
                  title: 'Qreative Play LMS',
                  category: 'EdTech Web Platform',
                  desc: 'Platform kursus bahasa Inggris interaktif dengan manajemen kelas, modul video, dan evaluasi terintegrasi.',
                  stack: 'PHP, JavaScript, MySQL'
                },
                {
                  title: 'Raja Emas CRM & Queue',
                  category: 'Enterprise Web App',
                  desc: 'Sistem antrean layanan cabang, tampilan kartu CRM pelanggan, dan pencatatan transaksi real-time.',
                  stack: 'Full Stack Web, REST API'
                },
                {
                  title: 'Gedora Desktop Utilities',
                  category: 'Linux Desktop Tooling',
                  desc: 'Utilitas manajemen multi-monitor proyektor dan pemutar audio minimalis dengan tampilan transparan ringan.',
                  stack: 'Python, PyQt6, Linux X11'
                },
                {
                  title: 'DOCMS',
                  category: 'Content Management',
                  desc: 'Mesin CMS mandiri tanpa dependensi eksternal dengan editor tata letak visual drag-and-drop.',
                  stack: 'Node.js Native, SQLite'
                }
              ]
            }
          }
        ]
      },
      {
        slug: 'blog',
        title: 'Blog',
        width: 600,
        height: 550,
        blocks: [
          {
            id: 'blk-blog-1',
            type: 'blog_feed',
            data: {
              heading: 'Catatan & Tulisan Teknis',
              subtitle: 'Pemikiran seputar arsitektur perangkat lunak ringan, Linux, dan pengembangan web.'
            }
          }
        ]
      },
      {
        slug: 'contact',
        title: 'Contact',
        width: 600,
        height: 550,
        blocks: [
          {
            id: 'blk-contact-1',
            type: 'contact_card',
            data: {
              heading: 'Mari Berdiskusi',
              desc: 'Terbuka untuk kolaborasi pengembangan aplikasi web, sistem internal, maupun konsultasi arsitektur software.',
              email: 'alvarezyrh@gmail.com',
              website: 'https://vzy.my.id',
              location: 'Pasar Rebo, Jakarta Timur'
            }
          }
        ]
      }
    ];

    const insertPage = db.prepare(
      'INSERT INTO pages (slug, title, width, height, blocks, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const p of pagesData) {
      insertPage.run(p.slug, p.title, p.width, p.height, JSON.stringify(p.blocks), now);
    }
  }

  const postCount = db.prepare('SELECT COUNT(*) as c FROM posts').get().c;
  if (postCount === 0) {
    const insertPost = db.prepare(
      'INSERT INTO posts (title, slug, excerpt, content, category, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const p of SEED_POSTS) {
      insertPost.run(p.title, p.slug, p.excerpt, p.content, p.category, 'published', p.created_at);
    }
  }

  const analyticsCount = db.prepare('SELECT COUNT(*) as c FROM analytics').get().c;
  if (analyticsCount === 0) {
    const insertView = db.prepare(
      'INSERT INTO analytics (path, referrer, user_agent, created_at) VALUES (?, ?, ?, ?)'
    );
    const paths = ['/?page=home', '/?page=project', '/?page=about', '/?page=blog', '/?page=contact'];
    for (let i = 0; i < 24; i++) {
      const d = new Date(Date.now() - (i % 7) * 86400000).toISOString();
      insertView.run(paths[i % paths.length], 'direct', 'Mozilla/5.0 (X11; Linux x86_64)', d);
    }
  }
}

seedDatabase();

// # Migrasi English, sekali saja
function migrateEnglishContent() {
  const FLAG = 'migration_i18n_en_v1';
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(FLAG)) return;
  const EN = require('./content-en');

  for (const row of db.prepare('SELECT slug, blocks FROM pages').all()) {
    const blocks = JSON.parse(row.blocks);
    let changed = false;
    for (const b of blocks) {
      const en = EN.blocks[b.id];
      if (!en || (b.data && b.data.i18n && b.data.i18n.en)) continue;
      b.data = { ...b.data, i18n: { ...(b.data && b.data.i18n), en } };
      changed = true;
    }
    if (changed) db.prepare('UPDATE pages SET blocks = ? WHERE slug = ?').run(JSON.stringify(blocks), row.slug);
  }

  for (const row of db.prepare('SELECT id, slug, i18n FROM posts').all()) {
    const current = JSON.parse(row.i18n || '{}');
    if (!EN.posts[row.slug] || current.en) continue;
    db.prepare('UPDATE posts SET i18n = ? WHERE id = ?').run(JSON.stringify({ ...current, en: EN.posts[row.slug] }), row.id);
  }

  for (const [key, en] of [['profile_config', EN.profile], ['seo_config', EN.seo]]) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!row) continue;
    const value = JSON.parse(row.value);
    if (value.i18n && value.i18n.en) continue;
    value.i18n = { ...value.i18n, en };
    db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify(value), key);
  }

  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(FLAG, JSON.stringify(new Date().toISOString()));
}

migrateEnglishContent();

module.exports = { db, uploadDir };
