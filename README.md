# Bot WhatsApp Stiker Bildan

Bot WhatsApp pribadi Bildan:

- Ketik `p`, `halo`, atau `.menu`, bot membalas daftar fitur.
- Kirim gambar dengan caption `.stiker`, bot membalas stiker biasa.
- Kirim video dengan caption `.stiker`, bot membalas stiker bergerak dengan suara asli video.
- Kirim gambar dengan caption `.suara`, lalu voice note, bot membalas stiker bersuara.
- Kirim PDF dengan caption `.gabung` satu per satu, lalu `.selesai`, bot membalas PDF gabungan.
- Kirim PDF dengan caption `.pecah 1-3`, bot mengambil halaman tersebut.
- Kirim PDF, DOCX, TXT, atau MD dengan caption `.ringkas` atau `.rapikan`, bot memakai Gemini.
- `.ai pertanyaan`, `.rapikan teks`, dan `.makalah topik` memakai Gemini.
- `.menu` menampilkan menu.
- `.ping` memeriksa bot hidup.
- `.bot carikan gambar tentang bumi` mencari dan mengirim satu gambar dari Wikipedia.
- Di grup, bot hanya membalas perintah yang diawali titik dan mengabaikan chat biasa.

Video yang dipakai maksimal 10 detik pertama. Suara stiker diputar dengan mengetuk ikon suara pada stiker. Fitur stiker bersuara masih digulirkan bertahap oleh WhatsApp, jadi penerima yang belum mendapat fitur itu mungkin hanya melihat stiker bergerak tanpa suara.

Semua stiker diberi nama paket **bot nya bildan (follow @bifel_n)**, yang tampil saat stiker diketuk di WhatsApp.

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
OPENROUTER_API_KEY=isi_api_key_openrouter
OPENROUTER_MODEL=openrouter/free
CLOUDFLARE_ACCOUNT_ID=isi_account_id_cloudflare
CLOUDFLARE_API_TOKEN=isi_api_token_cloudflare
CLOUDFLARE_AI_MODEL=@cf/google/gemma-4-26b-a4b-it
CLOUDFLARE_IMAGE_MODEL=@cf/black-forest-labs/flux-1-schnell
OWNER_NUMBER=62xxxxxxxxxxx
```

Urutan AI bot adalah Gemini, Z.ai, Groq, OpenRouter, lalu Cloudflare Workers AI. Kalau satu layanan gagal atau kuotanya habis, bot otomatis mencoba layanan berikutnya.

Jangan mengirim API key lewat chat. File `.env` sudah masuk `.gitignore`.

Folder `auth_info` berisi sesi WhatsApp bot. Jangan membagikan atau mengunggah folder itu ke GitHub.
