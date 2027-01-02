# Bot WhatsApp Stiker Bildan

Bot WhatsApp pribadi Bildan:

- Ketik `p`, `halo`, atau `.menu`, bot membalas daftar fitur.
- Kirim gambar dengan caption `.stiker`, bot membalas stiker biasa.
- Kirim video dengan caption `.stiker`, bot membalas stiker bergerak dengan suara asli video.
- Kirim gambar dengan caption `.suara`, lalu voice note, bot membalas stiker bersuara.
- Kirim PDF dengan caption `.gabung` satu per satu, lalu `.selesai`, bot membalas PDF gabungan.
- Kirim PDF dengan caption `.pecah 1-3`, bot mengambil halaman tersebut.
- Kirim PDF, DOCX, TXT, atau MD dengan caption `.ringkas` atau `.rapikan`, bot memakai Gemini.
- `.ai pertanyaan`, `.rapikan teks`, dan `.makalah topik` memakai rantai AI (Z.ai, Groq, Adaption, OpenRouter, Cloudflare, Gemini).
- `.coding permintaan` mode coding khusus pemilik dan whitelist. Permintaan proyek/aplikasi dikirim sebagai dokumen ZIP berisi file kode dan `README.md` cara menjalankan (maksimal 30 file, total 1 MB; path berbahaya, executable, dan `.env` ditolak). Pertanyaan atau perbaikan kecil dijawab teks; bila struktur proyek tidak terbaca, hasil dikirim sebagai file `hasil-coding.md`. Kode hasil model tidak dijalankan di server bot. Pemilik menambah orang dengan `.whitelist 08xxxxxxxxxx`, menghapus dengan `.unwhitelist 08xxxxxxxxxx`, dan melihat daftar dengan `.whitelist`. Daftar tersimpan di `data.json` server dan tidak hilang saat update.
- `.downloadmp4 tautan` khusus pemilik: mengunduh file MP4 langsung lewat HTTPS (maksimal 32 MB) dan mengirimnya sebagai dokumen. Halaman tontonan tidak bisa.
- `.soalyt tautan-youtube` khusus pemilik: membaca subtitle/transkrip publik video YouTube pembahasan soal (tanpa mengunduh video, tanpa yt-dlp), menyusun ulang soalnya dengan rantai AI, lalu mengirim ZIP kecil berisi `soal.json` dan `soal.csv` (pertanyaan, pilihan A-E, kunci, pembahasan, subtes) untuk diimpor ke aplikasi CAT. Bila video tidak menyediakan transkrip publik, bot memberi tahu dan menyarankan mengirim teks/dokumen soal langsung.
- `.menu` menampilkan menu.
- `.ping` memeriksa bot hidup.
- Perintah juga dikenali dengan tanda titik dua sesudah nama perintah, misalnya `.menu:`, `.ping:`, `.ai: jelaskan jaringan`, dan `.gambar: kucing oranye`. Titik dua di dalam argumen, misalnya jam `12:30` atau tautan `https://`, tidak diubah.
- Khusus pemilik: `.statusbot` melihat keadaan bot, `.updatebot` mengambil update dari GitHub lalu memulai ulang bot tanpa restart server, dan `.restartbot` memulai ulang bot saja.
- `.bot carikan gambar tentang bumi` mencari dan mengirim satu gambar dari Wikipedia.
- Di grup, bot hanya membalas perintah yang diawali titik dan mengabaikan chat biasa.

Video yang dipakai maksimal 10 detik pertama. Suara stiker diputar dengan mengetuk ikon suara pada stiker. Fitur stiker bersuara masih digulirkan bertahap oleh WhatsApp, jadi penerima yang belum mendapat fitur itu mungkin hanya melihat stiker bergerak tanpa suara.

Semua stiker diberi nama paket **bot nya bildan (follow @bifel_n)**, yang tampil saat stiker diketuk di WhatsApp.

## Mode bot nomor utama

Mode ini menjalankan proses kedua dari folder clone terpisah, misalnya `~/bot_utama`, berdampingan dengan bot nomor cadangan di `~/bot_wa`. Bot nomor utama hanya membalas sapaan otomatis "Halo, selamat datang. Ada yang bisa dibantu?" ke chat pribadi nomor yang masuk blacklist, tanpa fitur menu, AI, stiker, atau fitur bot lain. Setiap pesan dibalas sapaan yang sama, dengan jeda 3 detik untuk pesan beruntun dari nomor yang sama. Nomor lain, grup, status, dan saluran diabaikan. Nomor blacklist awal hanya ditulis di `.env` server, jangan dimasukkan ke GitHub.

Isi `.env` di folder bot utama:

```bash
BOT_MODE=utama
BOT_BLACKLIST_NUMBERS=628xxxxxxxxxx,628xxxxxxxxxx
```

API key dan `OWNER_NUMBER` dibaca dari `../bot_wa/.env` bila belum ada di `.env` bot utama. Jalankan `npm install`, lalu `npm start`. Terminal menampilkan kode pairing untuk nomor utama. Masukkan kode itu dari WhatsApp nomor utama melalui **Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon**.

Atur bot dari chat ke nomor sendiri:

- `.botutama on` mengaktifkan mode bot.
- `.botutama off` mematikan balasan bot tanpa memutus tautan.
- `.botutama status` melihat keadaan dan blacklist.
- `.blacklist tambah 08xxxxxxxxxx` menambah nomor.
- `.blacklist hapus 08xxxxxxxxxx` menghapus nomor.
- `.blacklist` melihat daftar.
- `.botutama restart` memulai ulang proses bot utama.
- `.botutama update` mengambil update GitHub lalu memulai ulang bot utama.

Daftar blacklist dan keadaan aktif atau mati tersimpan di `data.json` folder bot utama, jadi tidak hilang saat restart atau update. Folder `auth_info`, `.env`, dan `data.json` bot utama terpisah dari bot nomor cadangan.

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

## Mengaktifkan AI

Buat file `.env` di server, jangan unggah ke GitHub. Isi hanya API key yang kamu punya:

```bash
GEMINI_API_KEY=isi_api_key_gemini
GEMINI_MODEL=gemini-3.8-flash
ZAI_API_KEY=isi_api_key_zai
ZAI_MODEL=glm-4.7-flash
GROQ_API_KEY=isi_api_key_groq
GROQ_MODEL=openai/gpt-oss-120b
ADAPTION_API_KEY=isi_api_key_adaption
ADAPTION_MODEL=glm-5.3-flash
OPENROUTER_API_KEY=isi_api_key_openrouter
OPENROUTER_MODEL=openrouter/free
CLOUDFLARE_ACCOUNT_ID=isi_account_id_cloudflare
CLOUDFLARE_API_TOKEN=isi_api_token_cloudflare
CLOUDFLARE_AI_MODEL=@cf/google/gemma-4-26b-a4b-it
CLOUDFLARE_IMAGE_MODEL=@cf/black-forest-labs/flux-1-schnell
OWNER_NUMBER=62xxxxxxxxxxx
```

Urutan AI bot adalah Z.ai, Groq, Adaption (model utama `glm-5.3-flash`, cadangan `deepseek-v4.1-flash-1017`), OpenRouter, Cloudflare Workers AI, lalu Gemini terakhir. Kalau satu layanan gagal atau kuotanya habis, bot otomatis mencoba layanan berikutnya.

Jangan mengirim API key lewat chat. File `.env` sudah masuk `.gitignore`.

Folder `auth_info` berisi sesi WhatsApp bot. Jangan membagikan atau mengunggah folder itu ke GitHub.
