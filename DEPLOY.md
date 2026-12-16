# Memasang DOCMS di Hosting cPanel (Node.js)

Panduan ini untuk hosting cPanel yang punya menu **Setup Node.js App** (CloudLinux / Passenger).

## 1. Cek versi Node.js
DOCMS memakai modul bawaan `node:sqlite`, jadi butuh **Node.js 22.13 atau lebih baru** (24 juga bisa).

- Pilih 22.13+ atau 24 di menu **Setup Node.js App** bila tersedia.
- Bila hanya ada 22.5–22.12, tambahkan environment variable `NODE_OPTIONS` = `--experimental-sqlite` di langkah 3.
- Node 20 atau lebih lama tidak bisa menjalankan DOCMS.

## 2. Upload file
Pilih salah satu:

- **Git (lebih mudah untuk update):** cPanel → **Git™ Version Control** → Create → Clone URL `https://github.com/alvarezyest/DOCMS.git`, Repository Path `/home/USERNAME/repositories/DOCMS`. Untuk repo private, pasang SSH key dulu di cPanel dan GitHub. Lalu buka **Manage** → tab **Pull or Deploy** → **Deploy HEAD Commit**. File [.cpanel.yml](.cpanel.yml) menyalin kode ke `/home/USERNAME/docms` tanpa menyentuh `data/` dan `public/uploads/`, lalu me-restart aplikasi.
- **File Manager:** buat zip proyek **tanpa folder `data/`**, upload ke `/home/USERNAME/docms`, lalu Extract.

Taruh di luar `public_html`. Node yang melayani semua file, termasuk folder `public/`.

## 3. Buat aplikasi Node.js
cPanel → **Setup Node.js App** → **Create Application**:

| Kolom | Isi |
|---|---|
| Node.js version | 22.13+ / 24 |
| Application mode | Production |
| Application root | `docms` |
| Application URL | domain atau subdomain kamu |
| Application startup file | `server.js` |

Klik **Create**. Tombol **Run NPM Install** tidak perlu (DOCMS tanpa dependensi). Port tidak perlu diatur; Passenger yang mengurusnya.

## 4. Buat password admin (lewat Terminal)
Password pertama hanya bisa dibuat dari server sendiri, jadi halaman `/login` di cPanel akan menolaknya. Ini disengaja.

1. Di halaman aplikasi, salin perintah di bagian atas, misalnya:
   ```bash
   source /home/USERNAME/nodevenv/docms/22/bin/activate && cd /home/USERNAME/docms
   ```
2. Buka cPanel → **Terminal** (atau SSH), jalankan perintah itu, lalu:
   ```bash
   node reset-password.js
   ```
3. Buka `https://domainkamu/login` dan masuk.

Database `data/cms.sqlite` dibuat otomatis berisi konten awal saat aplikasi pertama kali jalan.

## 5. HTTPS
cPanel → **SSL/TLS Status** → Run AutoSSL. Aktifkan juga **Force HTTPS Redirect** di menu Domains.

## 6. Update dan restart
- **Lewat Git:** Git Version Control → Manage → **Pull or Deploy** → **Update from Remote**, lalu **Deploy HEAD Commit**. Aplikasi otomatis di-restart.
- **Lewat File Manager:** upload ulang file, lalu klik **Restart** di Setup Node.js App (atau jalankan `touch tmp/restart.txt` di folder aplikasi).
- Kalau Application root bukan `docms`, ubah `DEPLOYPATH` di [.cpanel.yml](.cpanel.yml).

## 7. Backup
Yang perlu di-backup: **`data/`** (database) dan **`public/uploads/`** (gambar). Keduanya tidak ada di repo Git.

## Pengecekan setelah online
1. **Kunci login.** Passenger kadang tidak meneruskan IP asli pengunjung, sehingga semua orang terbaca sebagai satu IP. Akibatnya 5 kali salah password oleh siapa pun mengunci login untuk semua orang selama 15 menit. Cek: salah password 5 kali dari HP (data seluler), lalu coba login dari laptop. Bila laptop ikut terkunci, `auth.js` perlu disesuaikan.
2. **Cookie Secure.** Setelah login lewat HTTPS, buka DevTools → Application → Cookies dan pastikan cookie sesi bertanda **Secure**. Bila tidak, proxy tidak mengirim `X-Forwarded-Proto` dan kode perlu disesuaikan.
