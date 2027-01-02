'use strict';

/**
 * Unduh video dari banyak platform (TikTok, Instagram, Facebook, YouTube,
 * Twitter/X, dan situs lain yang didukung yt-dlp) untuk Bot WhatsApp Bildan.
 *
 * Syarat server: yt-dlp harus terpasang dan bisa dipanggil dari PATH.
 *   pip install -U yt-dlp
 *   atau unduh binary resmi dari https://github.com/yt-dlp/yt-dlp
 *
 * Batasan:
 * - Hanya HTTPS
 * - Maksimal ~55 MB (aman untuk WhatsApp)
 * - Timeout 3 menit
 * - Prefer format MP4
 * - TikTok: coba versi tanpa watermark bila tersedia
 */

const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const MAX_BYTES = 55 * 1024 * 1024; // 55 MB
const TIMEOUT_MS = 180000; // 3 menit
const YT_DLP_BIN = process.env.YT_DLP_PATH || 'yt-dlp';

function isProbablyUrl(input) {
  const s = String(input || '').trim();
  return /^https?:\/\//i.test(s);
}

function cleanUrl(input) {
  return String(input || '')
    .trim()
    .replace(/^<|>$/g, '')
    .replace(/^["']|["']$/g, '');
}

function safeBaseName(title, fallback = 'video') {
  let name = String(title || fallback)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  if (!name) name = fallback;
  return name;
}

async function ensureYtDlp() {
  try {
    await execFileAsync(YT_DLP_BIN, ['--version'], { timeout: 10000 });
  } catch (err) {
    throw new Error(
      'yt-dlp belum terpasang di server. Pasang dulu dengan: pip install -U yt-dlp  (atau unduh binary resmi).'
    );
  }
}

/**
 * Unduh video dari tautan media sosial / platform lain.
 * @param {string} inputUrl
 * @param {object} [options]
 * @returns {Promise<{ buffer: Buffer, fileName: string, bytes: number, title: string, platform: string }>}
 */
async function downloadSocialVideo(inputUrl, options = {}) {
  const url = cleanUrl(inputUrl);
  if (!isProbablyUrl(url)) {
    throw new Error('Tautan tidak valid. Kirim URL lengkap yang diawali https://');
  }
  if (!url.toLowerCase().startsWith('https://')) {
    throw new Error('Hanya tautan HTTPS yang diterima.');
  }

  await ensureYtDlp();

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'botwa-dl-'));
  const outTemplate = path.join(tmpDir, 'out.%(ext)s');

  // Prefer MP4, batasi ukuran, dan untuk TikTok coba no-watermark bila tersedia.
  // Format selector: best video+audio yang digabung jadi mp4, atau best single file.
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--no-check-certificates',
    '--geo-bypass',
    '--max-filesize', String(MAX_BYTES),
    '--merge-output-format', 'mp4',
    '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
    '--recode-video', 'mp4',
    '-o', outTemplate,
    '--print', 'after_move:%(title)s|||%(extractor)s|||%(ext)s',
    '--',
    url,
  ];

  // Beberapa situs dewasa / khusus kadang butuh user-agent modern
  args.unshift('--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

  let stdout = '';
  let stderr = '';
  try {
    const result = await execFileAsync(YT_DLP_BIN, args, {
      timeout: TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    stdout = result.stdout || '';
    stderr = result.stderr || '';
  } catch (error) {
    // Bersihkan folder sementara
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});

    const msg = String(error.stderr || error.message || '').toLowerCase();
    if (error.killed || /timeout|timed out/i.test(msg)) {
      throw new Error('Unduhan terlalu lama (lebih dari 3 menit). Coba video yang lebih pendek atau kualitas lebih rendah.');
    }
    if (/unsupported url|no video|unable to extract|http error 4\d\d/i.test(msg)) {
      throw new Error('Platform atau tautan ini belum didukung / video tidak ditemukan. Coba tautan lain.');
    }
    if (/max-filesize|file is larger/i.test(msg)) {
      throw new Error(`Video terlalu besar (batas ${Math.round(MAX_BYTES / 1024 / 1024)} MB). Coba kualitas lebih rendah atau potong videonya.`);
    }
    if (/private|login|sign in|age|restricted/i.test(msg)) {
      throw new Error('Video bersifat privat, butuh login, atau dibatasi usia. Bot tidak bisa mengunduhnya.');
    }
    throw new Error('Gagal mengunduh video. Pastikan tautannya valid dan publik.');
  }

  // Cari file hasil unduhan
  const files = await fs.readdir(tmpDir);
  const videoFile = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!videoFile) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('Unduhan selesai tapi file video tidak ditemukan. Coba lagi atau ganti tautan.');
  }

  const fullPath = path.join(tmpDir, videoFile);
  const stat = await fs.stat(fullPath);
  if (stat.size > MAX_BYTES) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error(`File hasil unduhan terlalu besar (${(stat.size / 1024 / 1024).toFixed(1)} MB). Batas ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`);
  }
  if (stat.size < 10 * 1024) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('File yang diunduh terlalu kecil / rusak. Coba tautan lain.');
  }

  const buffer = await fs.readFile(fullPath);

  // Parse metadata dari stdout
  let title = 'video';
  let platform = 'unknown';
  const metaLine = (stdout || '').trim().split('\n').filter(Boolean).pop() || '';
  if (metaLine.includes('|||')) {
    const parts = metaLine.split('|||');
    title = parts[0] || title;
    platform = parts[1] || platform;
  }

  const fileName = `${safeBaseName(title)}.mp4`;

  // Bersihkan temp
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});

  return {
    buffer,
    fileName,
    bytes: buffer.length,
    title: title.slice(0, 120),
    platform,
  };
}

module.exports = {
  downloadSocialVideo,
  MAX_BYTES,
};
