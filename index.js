// Bot WhatsApp Bildan
// Fitur:
// - Kirim gambar -> stiker biasa
// - Kirim video -> stiker bergerak dengan suara asli video
// - .menu dan .ping
// Jalankan dengan nomor CADANGAN: npm install && npm start, lalu scan QR.

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  normalizeMessageContent,
} = require('@whiskeysockets/baileys');
const sharp = require('sharp');
const qrcode = require('qrcode-terminal');
const pino = require('pino');
const { Exif } = require('wa-sticker-formatter');

const execFileAsync = promisify(execFile);

const MAX_VIDEO_SECONDS = 10;
const MAX_STICKER_BYTES = 950 * 1024;
const MAX_SOUND_BYTES = 950 * 1024;

const MENU = [
  '*Bot Stiker Bildan*',
  '',
  'Kirim *gambar* → kubalas jadi stiker biasa.',
  'Kirim *video* → kubalas jadi stiker bergerak dengan suara asli video.',
  '',
  'Video yang dipakai maksimal 10 detik pertama.',
  'Suara stiker diputar dengan mengetuk ikon suara pada stiker.',
  '',
  '.menu — tampilkan menu ini',
  '.ping — cek bot hidup',
].join('\n');

async function run(command, args) {
  return execFileAsync(command, args, {
    maxBuffer: 10 * 1024 * 1024,
    timeout: 120000,
  });
}

async function probeVideo(inputPath) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration:stream=codec_type',
    '-of', 'json',
    inputPath,
  ]);
  const data = JSON.parse(stdout);
  const duration = Number(data.format?.duration || 0);
  const hasAudio = (data.streams || []).some((stream) => stream.codec_type === 'audio');
  return { duration, hasAudio };
}

async function addStickerMetadata(sticker) {
  return new Exif({
    id: 'bot-nya-bildan',
    pack: 'bot nya bildan',
    author: '',
  }).add(sticker);
}

async function imageToSticker(buffer) {
  for (const quality of [90, 75, 60, 45]) {
    const webp = await sharp(buffer, { animated: false })
      .rotate()
      .resize(512, 512, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .webp({ quality })
      .toBuffer();
    const sticker = await addStickerMetadata(webp);
    if (sticker.length <= MAX_STICKER_BYTES) return sticker;
  }
  throw new Error('Gambar terlalu besar untuk dijadikan stiker.');
}

async function videoToAnimatedSticker(inputPath, outputPath, seconds) {
  const profiles = [
    { fps: 15, quality: 70 },
    { fps: 12, quality: 55 },
    { fps: 10, quality: 40 },
    { fps: 8, quality: 28 },
  ];

  let lastSize = 0;
  for (const profile of profiles) {
    const filter = [
      `fps=${profile.fps}`,
      'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos',
      'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0',
      'format=yuva420p',
    ].join(',');

    await run('ffmpeg', [
      '-y',
      '-i', inputPath,
      '-t', String(seconds),
      '-an',
      '-vf', filter,
      '-c:v', 'libwebp_anim',
      '-loop', '0',
      '-q:v', String(profile.quality),
      '-compression_level', '6',
      outputPath,
    ]);

    const stat = await fs.stat(outputPath);
    lastSize = stat.size;
    if (stat.size <= MAX_STICKER_BYTES - 1024) {
      const webp = await fs.readFile(outputPath);
      return addStickerMetadata(webp);
    }
  }

  throw new Error(`Stiker video masih terlalu besar (${Math.round(lastSize / 1024)} KB). Coba video yang lebih pendek.`);
}

async function extractSound(inputPath, outputPath, seconds) {
  await run('ffmpeg', [
    '-y',
    '-i', inputPath,
    '-t', String(seconds),
    '-vn',
    '-map', '0:a:0',
    '-c:a', 'libopus',
    '-b:a', '64k',
    '-ac', '1',
    '-ar', '48000',
    outputPath,
  ]);

  const stat = await fs.stat(outputPath);
  if (stat.size > MAX_SOUND_BYTES) {
    throw new Error('Suara video terlalu besar untuk stiker.');
  }
  return fs.readFile(outputPath);
}

async function makeSoundSticker(buffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bot-wa-'));
  const inputPath = path.join(dir, 'input-video');
  const stickerPath = path.join(dir, 'sticker.webp');
  const soundPath = path.join(dir, 'sound.ogg');

  try {
    await fs.writeFile(inputPath, buffer);
    const { duration, hasAudio } = await probeVideo(inputPath);
    if (!duration) throw new Error('Video tidak bisa dibaca.');

    const seconds = Math.min(duration, MAX_VIDEO_SECONDS);
    const sticker = await videoToAnimatedSticker(inputPath, stickerPath, seconds);
    const sound = hasAudio ? await extractSound(inputPath, soundPath, seconds) : null;

    return { sticker, sound, hasAudio, trimmed: duration > MAX_VIDEO_SECONDS };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function getText(content) {
  return (
    content?.conversation ||
    content?.extendedTextMessage?.text ||
    content?.imageMessage?.caption ||
    content?.videoMessage?.caption ||
    content?.documentMessage?.caption ||
    ''
  ).trim().toLowerCase();
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info');
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['BotBildan', 'Chrome', '1.0'],
  });

  sock.ev.on('creds.update', saveCreds);

  let pairingRequested = false;
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      const phoneNumber = String(process.env.PHONE_NUMBER || '').replace(/\D/g, '');
      if (phoneNumber && !sock.authState.creds.registered && !pairingRequested) {
        pairingRequested = true;
        try {
          const code = await sock.requestPairingCode(phoneNumber);
          console.log(`\nKode pairing bot: ${code}`);
          console.log('Di WhatsApp nomor cadangan: Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon, lalu masukkan kode itu.\n');
        } catch (error) {
          pairingRequested = false;
          console.error('Gagal meminta kode pairing:', error.message);
        }
      } else if (!phoneNumber) {
        console.log('\nScan QR ini dari HP nomor cadangan: WhatsApp > Perangkat tertaut > Tautkan perangkat\n');
        qrcode.generate(qr, { small: true });
      }
    }
    if (connection === 'open') {
      console.log('Bot tersambung. Tes dari nomor utamamu: kirim .menu, gambar, atau video ke nomor cadangan.');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        console.log('Sambungan putus, menyambung lagi...');
        start();
      } else {
        console.log('Sesi keluar. Hapus folder auth_info lalu npm start lagi untuk scan ulang.');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const jid = msg.key.remoteJid;
      if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') continue;

      const content = normalizeMessageContent(msg.message);
      const text = getText(content);

      try {
        if (text === '.menu' || text === 'menu') {
          await sock.sendMessage(jid, { text: MENU });
          continue;
        }

        if (text === '.ping') {
          await sock.sendMessage(jid, { text: 'pong, bot hidup.' });
          continue;
        }

        if (content?.imageMessage) {
          const buffer = await downloadMediaMessage(
            msg,
            'buffer',
            {},
            { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage },
          );
          const sticker = await imageToSticker(buffer);
          await sock.sendMessage(jid, { sticker });
          continue;
        }

        if (content?.videoMessage) {
          await sock.sendMessage(jid, { text: 'Sebentar, videonya sedang kubuat jadi stiker bersuara...' });
          const buffer = await downloadMediaMessage(
            msg,
            'buffer',
            {},
            { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage },
          );
          const result = await makeSoundSticker(buffer);

          if (result.sound) {
            try {
              await sock.sendMessage(jid, {
                sticker: result.sticker,
                sound: result.sound,
              });
            } catch (error) {
              console.error('Gagal mengirim stiker bersuara, mengirim stiker bergerak saja:', error.message);
              await sock.sendMessage(jid, { sticker: result.sticker });
              await sock.sendMessage(jid, {
                text: 'Stiker bergeraknya jadi, tetapi suara belum bisa dikirim ke akun ini. Fitur stiker bersuara masih digulirkan bertahap oleh WhatsApp.',
              });
            }
          } else {
            await sock.sendMessage(jid, { sticker: result.sticker });
            await sock.sendMessage(jid, {
              text: 'Video itu tidak mempunyai suara, jadi stikernya bergerak tanpa suara.',
            });
          }

          if (result.trimmed) {
            await sock.sendMessage(jid, {
              text: 'Video dipotong menjadi 10 detik pertama supaya muat sebagai stiker.',
            });
          }
        }
      } catch (error) {
        console.error('Gagal memproses pesan:', error);
        await sock.sendMessage(jid, {
          text: `Maaf, gagal membuat stiker. ${error.message || 'Coba kirim gambar atau video lain ya.'}`,
        }).catch(() => {});
      }
    }
  });
}

start().catch((error) => {
  console.error('Bot gagal menyala:', error);
  process.exit(1);
});
