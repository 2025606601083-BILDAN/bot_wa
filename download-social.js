'use strict';

/**
 * Unduh video dari banyak platform tanpa yt-dlp / binary tambahan.
 * Hanya memakai fetch + API publik (Cobalt + fallback).
 *
 * Support utama: TikTok (no WM), Instagram, Facebook, YouTube, Twitter/X,
 * dan platform lain yang didukung Cobalt.
 *
 * Batas: ~50 MB, timeout 90 detik.
 */

const MAX_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 90000;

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
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cobalt API (public instances).
 * Dokumentasi: https://github.com/imputnet/cobalt
 */
async function tryCobalt(url) {
  // Beberapa instance publik yang sering dipakai (urutan prioritas)
  const instances = [
    'https://api.cobalt.tools',
    'https://cobalt-api.kwiatekmiki.com',
    'https://co.wuk.sh',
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
      }, 25000);

      if (!res.ok) {
        lastError = new Error(`Cobalt ${base} menjawab ${res.status}`);
        continue;
      }

      const data = await res.json();

      // Cobalt v7+ response shapes
      if (data.status === 'error') {
        lastError = new Error(data.error?.code || data.text || 'Cobalt error');
        continue;
      }

      // tunnel / redirect / picker
      if (data.status === 'tunnel' || data.status === 'redirect') {
        const downloadUrl = data.url;
        if (!downloadUrl) {
          lastError = new Error('Cobalt tidak memberi tautan unduhan');
          continue;
        }
        return {
          downloadUrl,
          filename: data.filename || null,
          title: data.filename ? data.filename.replace(/\.[^.]+$/, '') : null,
        };
      }

      if (data.status === 'picker' && Array.isArray(data.picker) && data.picker.length) {
        // Ambil item video pertama
        const videoItem = data.picker.find((p) => p.type === 'video') || data.picker[0];
        if (videoItem?.url) {
          return {
            downloadUrl: videoItem.url,
            filename: null,
            title: null,
          };
        }
      }

      // Beberapa instance lama
      if (data.url) {
        return {
          downloadUrl: data.url,
          filename: data.filename || null,
          title: null,
        };
      }

      lastError = new Error('Format respons Cobalt tidak dikenali');
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Semua instance Cobalt gagal');
}

/**
 * Fallback khusus TikTok (beberapa endpoint publik sederhana).
 */
async function tryTikTokFallback(url) {
  const endpoints = [
    // tikwm style
    async () => {
      const api = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
      const res = await fetchWithTimeout(api, {
        headers: { 'User-Agent': 'BotBildan/1.0' },
      }, 20000);
      if (!res.ok) throw new Error(`tikwm ${res.status}`);
      const data = await res.json();
      if (data.code !== 0 || !data.data) throw new Error('tikwm gagal');
      const d = data.data;
      // Prioritas: play (no wm) > hdplay > wmplay
      const downloadUrl = d.play || d.hdplay || d.wmplay;
      if (!downloadUrl) throw new Error('tikwm tidak ada link video');
      return {
        downloadUrl,
        filename: null,
        title: d.title || null,
      };
    },
  ];

  let lastError = null;
  for (const fn of endpoints) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Fallback TikTok gagal');
}

/**
 * Unduh file dari URL langsung ke Buffer, dengan batas ukuran.
 */
async function downloadToBuffer(downloadUrl, maxBytes = MAX_BYTES) {
  const res = await fetchWithTimeout(downloadUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: '*/*',
      Referer: 'https://www.tiktok.com/',
    },
    redirect: 'follow',
  }, TIMEOUT_MS);

  if (!res.ok) {
    throw new Error(`Gagal mengunduh file (HTTP ${res.status})`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength && contentLength > maxBytes) {
    throw new Error(`Video terlalu besar (${(contentLength / 1024 / 1024).toFixed(1)} MB). Batas ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length > maxBytes) {
    throw new Error(`Video terlalu besar (${(buffer.length / 1024 / 1024).toFixed(1)} MB). Batas ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
  if (buffer.length < 8 * 1024) {
    throw new Error('File yang diunduh terlalu kecil / rusak.');
  }

  return buffer;
}

/**
 * Entry point utama.
 * @param {string} inputUrl
 * @returns {Promise<{ buffer: Buffer, fileName: string, bytes: number, title: string, platform: string }>}
 */
async function downloadSocialVideo(inputUrl) {
  const url = cleanUrl(inputUrl);
  if (!isProbablyUrl(url)) {
    throw new Error('Tautan tidak valid. Kirim URL lengkap yang diawali https://');
  }
  if (!url.toLowerCase().startsWith('https://')) {
    throw new Error('Hanya tautan HTTPS yang diterima.');
  }

  const platform = detectPlatform(url);
  let meta = null;
  let lastError = null;

  // 1. Cobalt dulu (paling luas)
  try {
    meta = await tryCobalt(url);
  } catch (err) {
    lastError = err;
  }

  // 2. Fallback TikTok khusus
  if (!meta && platform === 'tiktok') {
    try {
      meta = await tryTikTokFallback(url);
    } catch (err) {
      lastError = err;
    }
  }

  if (!meta || !meta.downloadUrl) {
    const hint = platform === 'adult'
      ? 'Situs dewasa kadang tidak stabil lewat API publik. Coba lagi nanti atau pakai tautan lain.'
      : 'Pastikan tautannya publik dan bisa dibuka tanpa login.';
    throw new Error(`Tidak berhasil mendapatkan link unduhan. ${hint}${lastError ? ` (${lastError.message})` : ''}`);
  }

  const buffer = await downloadToBuffer(meta.downloadUrl);

  const title = meta.title || safeBaseName(platform);
  const fileName = `${safeBaseName(title)}.mp4`;

  return {
    buffer,
    fileName,
    bytes: buffer.length,
    title: String(title).slice(0, 120),
    platform,
  };
}

module.exports = {
  downloadSocialVideo,
  MAX_BYTES,
};
