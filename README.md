# Bot WhatsApp Stiker Bildan

Bot WhatsApp pribadi untuk membuat stiker:

- Kirim gambar, bot membalas stiker biasa.
- Kirim video, bot membalas stiker bergerak dengan suara asli video.
- `.menu` menampilkan menu.
- `.ping` memeriksa bot hidup.

Video yang dipakai maksimal 10 detik pertama. Suara stiker diputar dengan mengetuk ikon suara pada stiker. Fitur stiker bersuara masih digulirkan bertahap oleh WhatsApp, jadi penerima yang belum mendapat fitur itu mungkin hanya melihat stiker bergerak tanpa suara.

Semua stiker diberi nama paket **bot nya bildan**, yang tampil saat stiker diketuk di WhatsApp.

## Syarat

- Node.js 20 atau lebih baru
- ffmpeg dan ffprobe
- Nomor WhatsApp cadangan

## Menjalankan

```bash
npm install
npm start
```

Scan QR yang muncul dari WhatsApp nomor cadangan melalui menu **Perangkat tertaut > Tautkan perangkat**. Jangan memakai menu Berbagi profil, karena itu untuk kode profil, bukan menautkan perangkat.

Kalau QR di terminal sulit dipindai, jalankan bot dengan nomor cadangan dalam format kode negara tanpa tanda tambah:

```bash
PHONE_NUMBER=62xxxxxxxxxxx npm start
```

Terminal akan menampilkan kode pairing. Masukkan kode itu dari WhatsApp nomor cadangan melalui **Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon**.

Sesudah tersambung, tes bot dari nomor utama dengan mengirim `.menu`, gambar, atau video pendek ke nomor cadangan.

Folder `auth_info` berisi sesi WhatsApp bot. Jangan membagikan atau mengunggah folder itu ke GitHub.
