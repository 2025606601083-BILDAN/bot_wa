'use strict';

/**
 * Downloader multi-platform untuk Bot WhatsApp Bildan (versi hybrid).
 *
 * Urutan usaha:
 * 1. Cobalt (API publik) — bagus untuk banyak platform
 * 2. Fallback khusus TikTok (tikwm)
 * 3. Fallback khusus Instagram (beberapa endpoint publik)
 * 4. yt-dlp (kalau terpasang di server) — paling stabil untuk Instagram
 *
 * Tidak wajib pasang yt-dlp, tapi sangat disarankan supaya Instagram lebih sukses.
 *   pip install -U yt-dlp
 */

const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const MAX_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 90000;
const YT_DLP_BIN = process.env.YT_DLP_PATH || 'yt-dlp';

function cleanUrl(input) {
  return String(input || '')
    .trim()
    .replace(/^<|>$/g, '')
    .replace(/^["']|["']$/g, '');
}

function isProbablyUrl(input) {
  return /^https?:\/\//i.test(String(input || '').trim());
}

function safeBaseName(title, fallback = 'video') {
  let name = String(title || fallback)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 55);
  return name || fallback;
}

function detectPlatform(url) {
  const u = url.toLowerCase();
  if (u.includes('tiktok.com') || u.includes('vm.tiktok.com') || u.includes('vt.tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'instagram';
  if (u.includes('facebook.com') || u.includes('fb.watch') || u.includes('fb.com')) return 'facebook';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('twitter.com') || u.includes('x.com')) return 'twitter';
  if (u.includes('pornhub.com') || u.includes('xvideos.com') || u.includes('xnxx.com')) return 'adult';
  return 'unknown';
}

async function fetchWithTimeout(url, options = {}, timeout = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* ===================== Cobalt ===================== */

async function tryCobalt(url) {
  const instances = [
    'https://api.cobalt.tools',
    'https://cobalt-api.kwiatekmiki.com',
    'https://co.wuk.sh',
    'https://cobalt.api.timelessnesses.me',
  ];

  const body = {
    url,
    videoQuality: '720',
    filenameStyle: 'basic',
    downloadMode: 'auto',
  };

  let lastError = null;

  for (const base of instances) {
    try {
      const res = await fetchWithTimeout(`${base}/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'BotBildan/1.0',
        },
        body: JSON.stringify(body),
      }, 22000);

      if (!res.ok) {
        lastError = new Error(`Cobalt ${res.status}`);
        continue;
      }

      const data = await res.json();

      if (data.status === 'error') {
        lastError = new Error(data.error?.code || data.text || 'Cobalt error');
        continue;
      }

      if (data.status === 'tunnel' || data.status === 'redirect') {
        if (data.url) {
          return { downloadUrl: data.url, title: data.filename ? data.filename.replace(/\.[^.]+$/, '') : null };
        }
      }

      if (data.status === 'picker' && Array.isArray(data.picker) && data.picker.length) {
        const videoItem = data.picker.find((p) => p.type === 'video') || data.picker[0];
        if (videoItem?.url) {
          return { downloadUrl: videoItem.url, title: null };
        }
      }

      if (data.url) {
        return { downloadUrl: data.url, title: null };
      }

      lastError = new Error('Respons Cobalt tidak dikenali');
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Semua instance Cobalt gagal');
}

/* ===================== TikTok fallback ===================== */

async function tryTikTokFallback(url) {
  const api = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
  const res = await fetchWithTimeout(api, {
    headers: { 'User-Agent': 'BotBildan/1.0' },
  }, 20000);
  if (!res.ok) throw new Error(`tikwm ${res.status}`);
  const data = await res.json();
  if (data.code !== 0 || !data.data) throw new Error('tikwm gagal');
  const d = data.data;
  const downloadUrl = d.play || d.hdplay || d.wmplay;
  if (!downloadUrl) throw new Error('tikwm tidak ada link video');
  return { downloadUrl, title: d.title || null };
}

/* ===================== Instagram fallbacks ===================== */

async function tryInstagramFallbacks(url) {
  const errors = [];

  // 1) ddinstagram / similar public proxy style (kadang masih jalan)
  try {
    const clean = url.replace('www.instagram.com', 'ddinstagram.com')
      .replace('instagram.com', 'ddinstagram.com');
    // Beberapa mirror mengembalikan meta; kita coba ambil oembed dulu
    const oembed = `https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(url)}`;
    const res = await fetchWithTimeout(oembed, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    }, 15000);
    if (res.ok) {
      const data = await res.json();
      // oembed biasanya tidak kasih direct mp4, tapi kadang ada thumbnail / title
      // Kita pakai hanya sebagai info, bukan unduhan utama
      if (data && data.title) {
        // lanjut ke metode lain, simpan title saja
      }
    }
  } catch (e) {
    errors.push(e.message);
  }

  // 2) Cobalt sudah dicoba di luar. Di sini coba endpoint save-style yang kadang terbuka
  // Catatan: endpoint publik Instagram sangat tidak stabil. Kalau semua gagal, yt-dlp jadi andalan.

  // 3) Coba lewat worker / mirror sederhana (best-effort)
  const tryList = [
    async () => {
      // Beberapa layanan mengembalikan JSON dengan url
      const endpoints = [
        `https://api.instagram.com/oembed/?url=${encodeURIComponent(url)}`,
      ];
      for (const ep of endpoints) {
        const res = await fetchWithTimeout(ep, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BotBildan/1.0)' },
        }, 12000);
        if (!res.ok) continue;
        // oembed tidak memberi mp4 langsung — skip
      }
      throw new Error('Tidak ada endpoint IG publik yang memberi link langsung');
    },
  ];

  for (const fn of tryList) {
    try {
      return await fn();
    } catch (err) {
      errors.push(err.message);
    }
  }

  throw new Error(errors.filter(Boolean).slice(0, 2).join(' | ') || 'Fallback Instagram gagal');
}

/* ===================== yt-dlp (paling andal untuk IG) ===================== */

async function isYtDlpAvailable() {
  try {
    await execFileAsync(YT_DLP_BIN, ['--version'], { timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

async function tryYtDlp(url) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'botwa-dl-'));
  const outTemplate = path.join(tmpDir, 'out.%(ext)s');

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
    '--print', 'after_move:%(title)s|||%(extractor)s',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    '--',
    url,
  ];

  let stdout = '';
  try {
    const result = await execFileAsync(YT_DLP_BIN, args, {
      timeout: 180000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    stdout = result.stdout || '';
  } catch (error) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    const msg = String(error.stderr || error.message || '').toLowerCase();
    if (/login|private|age|restricted|cookies/i.test(msg)) {
      throw new Error('Video Instagram butuh login / bersifat privat. Coba video yang publik.');
    }
    if (/unsupported|unable to extract|http error/i.test(msg)) {
      throw new Error('yt-dlp tidak bisa mengekstrak video ini.');
    }
    throw new Error('yt-dlp gagal mengunduh.');
  }

  const files = await fs.readdir(tmpDir);
  const videoFile = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
  if (!videoFile) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw new Error('yt-dlp selesai tapi file tidak ditemukan.');
  }

  const fullPath = path.join(tmpDir, videoFile);
  const buffer = await fs.readFile(fullPath);
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});

  if (buffer.length > MAX_BYTES) {
    throw new Error(`File terlalu besar (${(buffer.length / 1024 / 1024).toFixed(1)} MB).`);
  }
  if (buffer.length < 8 * 1024) {
    throw new Error('File hasil unduhan rusak / terlalu kecil.');
  }

  let title = 'video';
  let platform = 'yt-dlp';
  const metaLine = (stdout || '').trim().split('\n').filter(Boolean).pop() || '';
  if (metaLine.includes('|||')) {
    const parts = metaLine.split('|||');
    title = parts[0] || title;
    platform = parts[1] || platform;
  }

  return {
    buffer,
    fileName: `${safeBaseName(title)}.mp4`,
    bytes: buffer.length,
    title: title.slice(0, 120),
    platform,
    fromYtDlp: true,
  };
}

/* ===================== Unduh buffer dari URL langsung ===================== */

async function downloadToBuffer(downloadUrl) {
  const res = await fetchWithTimeout(downloadUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: '*/*',
      Referer: 'https://www.instagram.com/',
    },
    redirect: 'follow',
  }, TIMEOUT_MS);

  if (!res.ok) throw new Error(`Gagal unduh file (HTTP ${res.status})`);

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength && contentLength > MAX_BYTES) {
    throw new Error(`Video terlalu besar (${(contentLength / 1024 / 1024).toFixed(1)} MB).`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_BYTES) {
    throw new Error(`Video terlalu besar (${(buffer.length / 1024 / 1024).toFixed(1)} MB).`);
  }
  if (buffer.length < 8 * 1024) {
    throw new Error('File yang diunduh terlalu kecil / rusak.');
  }
  return buffer;
}

/* ===================== Entry point ===================== */

async function downloadSocialVideo(inputUrl) {
  const url = cleanUrl(inputUrl);
  if (!isProbablyUrl(url)) {
    throw new Error('Tautan tidak valid. Kirim URL lengkap yang diawali https://');
  }
  if (!url.toLowerCase().startsWith('https://')) {
    throw new Error('Hanya tautan HTTPS yang diterima.');
  }

  const platform = detectPlatform(url);
  const errors = [];

  // 1. Cobalt
  try {
    const meta = await tryCobalt(url);
    if (meta?.downloadUrl) {
      const buffer = await downloadToBuffer(meta.downloadUrl);
      const title = meta.title || safeBaseName(platform);
      return {
        buffer,
        fileName: `${safeBaseName(title)}.mp4`,
        bytes: buffer.length,
        title: String(title).slice(0, 120),
        platform,
      };
    }
  } catch (err) {
    errors.push(`Cobalt: ${err.message}`);
  }

  // 2. TikTok khusus
  if (platform === 'tiktok') {
    try {
      const meta = await tryTikTokFallback(url);
      const buffer = await downloadToBuffer(meta.downloadUrl);
      const title = meta.title || 'tiktok';
      return {
        buffer,
        fileName: `${safeBaseName(title)}.mp4`,
        bytes: buffer.length,
        title: String(title).slice(0, 120),
        platform: 'tiktok',
      };
    } catch (err) {
      errors.push(`TikTok: ${err.message}`);
    }
  }

  // 3. Instagram khusus (best-effort, jarang berhasil dari IP cloud)
  if (platform === 'instagram') {
    try {
      const meta = await tryInstagramFallbacks(url);
      if (meta?.downloadUrl) {
        const buffer = await downloadToBuffer(meta.downloadUrl);
        const title = meta.title || 'instagram';
        return {
          buffer,
          fileName: `${safeBaseName(title)}.mp4`,
          bytes: buffer.length,
          title: String(title).slice(0, 120),
          platform: 'instagram',
        };
      }
    } catch (err) {
      errors.push(`IG-fallback: ${err.message}`);
    }
  }

  // 4. yt-dlp (paling andal, terutama Instagram)
  if (await isYtDlpAvailable()) {
    try {
      return await tryYtDlp(url);
    } catch (err) {
      errors.push(`yt-dlp: ${err.message}`);
    }
  } else if (platform === 'instagram') {
    errors.push('yt-dlp belum terpasang (sangat disarankan untuk Instagram)');
  }

  // Semua gagal
  let hint = 'Pastikan tautannya publik dan bisa dibuka tanpa login.';
  if (platform === 'instagram') {
    hint = 'Instagram dari server cloud sering diblokir. Solusi terbaik: pasang yt-dlp di server (`pip install -U yt-dlp`), lalu coba lagi.';
  }

  const detail = errors.length ? ` (${errors.slice(0, 2).join(' · ')})` : '';
  throw new Error(`Tidak berhasil mendapatkan link unduhan. ${hint}${detail}`);
}

module.exports = {
  downloadSocialVideo,
  MAX_BYTES,
};
