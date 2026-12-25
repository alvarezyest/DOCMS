# DOCMS — minimalist CMS

DOCMS adalah CMS mandiri tanpa dependensi eksternal (`zero external dependencies`) menggunakan modul bawaan Node.js (`node:http`, `node:sqlite`, `node:fs`, `node:path`, `node:crypto`).

## Prasyarat
- Node.js v22.5.0 atau lebih baru (untuk dukungan modul bawaan `node:sqlite`).

## Cara Menjalankan
```bash
node server.js
```

- **Halaman Publik:** `http://localhost:3000`
- **Dashboard Admin:** `http://localhost:3000/admin` (wajib login)

## Login Admin
- **Pertama kali:** buka `http://localhost:3000/login` dari komputer yang menjalankan server, lalu buat password (minimal 8 karakter). Demi keamanan, password pertama tidak bisa dibuat dari komputer lain.
- **Lupa / ganti password:** jalankan di folder CMS:
  ```bash
  node reset-password.js
  ```
  Semua sesi login yang lama otomatis berakhir.
- Admin yang tidak aktif selama 3 jam otomatis logout. Selama aktif, sesi berlaku paling lama 7 hari sejak login. Setelah 5 kali salah password, login dari alamat IP yang sama dikunci 15 menit.
- Tombol **Mode Edit Halaman** di website hanya muncul untuk admin yang sudah login.

## Keamanan
- Gambar (PNG, JPG, WebP, maksimal 2 MB) diubah ke WebP di browser, lalu isinya diperiksa lagi di server.
- Gambar disimpan di `data/uploads/`. Publik hanya bisa membuka foto profil, logo, dan gambar background yang sedang dipakai.
- Header keamanan (CSP, HSTS di HTTPS, dan lainnya) diatur di `security.js`.

API yang terbuka tanpa login hanya: membaca isi situs (`GET /api/bootstrap`) dan mencatat kunjungan (`POST /api/track`). Pesan dari halaman Contact langsung diteruskan ke WhatsApp dan tidak disimpan di server.

> Saat dipasang online, jalankan di balik HTTPS (misalnya Nginx/Caddy). Cookie sesi otomatis diberi flag `Secure` bila proxy mengirim `X-Forwarded-Proto: https`.

## Deploy
Panduan pemasangan di hosting cPanel: lihat [DEPLOY.md](DEPLOY.md).
