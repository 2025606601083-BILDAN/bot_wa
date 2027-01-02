'use strict';

/**
 * Unduh video dari banyak platform memakai yt-dlp.
 * Support: TikTok (no watermark), Instagram, Facebook, YouTube, Twitter/X, dll.
 *
 * Wajib: yt-dlp + ffmpeg/ffprobe
 */

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const MAX_BYTES = 55 * 1024 * 1024;
const MIN_BYTES = 50 * 1024; // minimal 50 KB biar bukan file rusak
const TIMEOUT_MS = 180000;
const YT_DLP_BIN = process.env.YT_DLP_PATH || 'yt-dlp';

function isProbablyUrl(input) {
  return /^https?:\/\//i.test(String(input || '').trim());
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
  return name || fallback;
}

async function ensureYtDlp() {
  try {
    await execFileAsync(YT_DLP_BIN, ['--version'], { timeout: 10000 });
  } catch {
    throw new Error(
      'yt-dlp belum terpasang. Pasang dengan:\ncurl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod a+rx /usr/local/bin/yt-dlp'
    );
  }
}

/** Cek apakah file benar-benar video yang bisa diputar */
async function assertValidVideo(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_type,codec_name,width,height,duration',
      '-of', 'json',
      filePath,
    ], { timeout: 15000 });

    const data = JSON.parse(stdout || '{}');
    const stream = (data.streams || [])[0];
    if (!stream || stream.codec_type !== 'video') {
      throw new Error('bukan video');
    }
    // Tolak kalau resolusi 0 atau sangat aneh
    if (!stream.width || !stream.height || stream.width < 16 || stream.height < 16) {
      throw new Error('resolusi tidak valid');
    }
    return true;
  } catch (err) {
    throw new Error('File hasil unduhan rusak / bukan video yang bisa diputar. Coba tautan lain atau update yt-dlp.');
  }
}

/**
 * @param {string} inputUrl
 */
async function downloadSocialVideo(inputUrl) {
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

  // Format lebih longgar + prioritaskan mp4
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--no-check-certificates',
    '--geo-bypass',
    '--max-filesize', String(MAX_BYTES),
    '--merge-output-format', 'mp4',
    // Coba beberapa format agar lebih sering dapat video valid
    '-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best',
    '--recode-video', 'mp4',
    '-o', outTemplate,
    '--print', 'after_move:%(title)s|||%(extractor)s|||%(ext)s|||%(filesize,filesize_approx)s',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    // Instagram kadang lebih baik dengan extractor args ini
    '--extractor-args', 'instagram:app_id=936619743392459',
    '--',
    url,
  ];

  let stdout = '';
  try {
    const result = await execFileAsync(YT_DLP_BIN, args, {
      timeout: TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    stdout = result.stdout || '';
  } catch (error) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});

    const msg = String(error.stderr || error.message || '').toLowerCase();
    if (error.killed || /timeout|timed out/i.test(msg)) {
      throw new Error('Unduhan terlalu lama (lebih dari 3 menit). Coba video yang lebih pendek.');
    }
    if (/unsupported url|no video|unable to extract|http error 4\d\d/i.test(msg)) {
      throw new Error('Platform atau tautan ini belum didukung / video tidak ditemukan.');
    }
    if (/max-filesize|file is larger/i.test(msg)) {
      throw new Error(`Video terlalu besar (batas ${Math.round(MAX_BYTES / 1024 / 1024)} MB).`);
    }
    if (/private|login|sign in|age|restricted|cookies/i.test(msg)) {
      throw new Error('Video privat, butuh login, atau dibatasi usia. Bot tidak bisa mengunduhnya.');
    }
    throw new Error('Gagal mengunduh video. Pastikan tautannya valid dan publik.');
  }

  const files = await fs.readdir(tmpDir);
  const videoFile = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!videoFile) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('Unduhan selesai tapi file video tidak ditemukan.');
  }

  const fullPath = path.join(tmpDir, videoFile);
  const stat = await fs.stat(fullPath);

  if (stat.size > MAX_BYTES) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error(`File terlalu besar (${(stat.size / 1024 / 1024).toFixed(1)} MB).`);
  }
  if (stat.size < MIN_BYTES) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('File terlalu kecil (kemungkinan rusak / bukan video). Coba tautan lain.');
  }

  // Validasi benar-benar video
  try {
    await assertValidVideo(fullPath);
  } catch (err) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  const buffer = await fs.readFile(fullPath);

  let title = 'video';
  let platform = 'unknown';
  const metaLine = (stdout || '').trim().split('\n').filter(Boolean).pop() || '';
  if (metaLine.includes('|||')) {
    const parts = metaLine.split('|||');
    title = parts[0] || title;
    platform = parts[1] || platform;
  }

  const fileName = `${safeBaseName(title)}.mp4`;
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
