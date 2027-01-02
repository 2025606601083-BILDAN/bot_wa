'use strict';

// Mengambil soal dari subtitle/transkrip publik video YouTube untuk CAT Bildan.
// TIDAK mengunduh video/audio, TIDAK memakai yt-dlp, dan hanya menghubungi
// endpoint tetap youtube.com yang dibangun dari ID video tervalidasi.

const { createZip } = require('./coding-project');

const MAX_TRANSCRIPT_CHARS = 60000;
const MAX_QUESTIONS = 50;
const FETCH_TIMEOUT_MS = 30000;
const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com',
]);

function isSoalYtAllowed(isOwner) {
  return isOwner === true;
}

// Menerima variasi: .soalyt, ..soalyt, . soalyt, .soalyt: <url>, .soal-yt,
// .soalyoutube. Mengembalikan null bila bukan perintah ini.
function parseSoalYtCommand(rawText) {
  const match = String(rawText || '').trim().match(
    /^\.+\s*soal-?(?:yt|youtube)[.!:]?(?:\s+(\S+))?/i,
  );
  if (!match) return null;
  return { url: (match[1] || '').replace(/^<|>$/g, '') };
}

function parseYouTubeId(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return '';
  let id = '';
  if (url.hostname.toLowerCase().endsWith('youtu.be')) {
    id = url.pathname.split('/').filter(Boolean)[0] || '';
  } else if (url.pathname === '/watch') {
    id = url.searchParams.get('v') || '';
  } else {
    const parts = url.pathname.split('/').filter(Boolean);
    if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) id = parts[1] || '';
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function parseCaptionList(xml) {
  const tracks = [];
  const pattern = /<track\b([^>]*)\/>/g;
  let match;
  while ((match = pattern.exec(String(xml || ''))) !== null) {
    const attrs = {};
    for (const attr of match[1].matchAll(/([\w-]+)="([^"]*)"/g)) {
      attrs[attr[1]] = decodeEntities(attr[2]);
    }
    if (attrs.lang_code) {
      tracks.push({
        lang: attrs.lang_code,
        name: attrs.name || '',
        kind: attrs.kind || '',
      });
    }
  }
  return tracks;
}

function chooseTrack(tracks) {
  const score = (track) => {
    let value = 0;
    if (/^id(-|$)/i.test(track.lang)) value += 40;
    else if (/^en(-|$)/i.test(track.lang)) value += 20;
    if (track.kind !== 'asr') value += 10; // subtitle manual lebih rapi
    return value;
  };
  return [...tracks].sort((a, b) => score(b) - score(a))[0] || null;
}

function parseTranscriptXml(xml) {
  const segments = [];
  let total = 0;
  const pattern = /<text\b[^>]*>([\s\S]*?)<\/text>/g;
  let match;
  while ((match = pattern.exec(String(xml || ''))) !== null) {
    const text = decodeEntities(match[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ').trim();
    if (!text) continue;
    segments.push(text);
    total += text.length + 1;
    if (total >= MAX_TRANSCRIPT_CHARS) break;
  }
  return segments.join(' ').slice(0, MAX_TRANSCRIPT_CHARS).trim();
}

// fetchImpl bisa diganti saat tes. Redirect hanya diterima bila tetap di
// youtube.com, supaya tidak menjadi celah SSRF.
async function fetchYouTubeText(url, fetchImpl = fetch) {
  let current = url;
  for (let hop = 0; hop <= 3; hop += 1) {
    const parsed = new URL(current);
    if (parsed.protocol !== 'https:' || !YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error('Tujuan permintaan bukan YouTube, ditolak demi keamanan.');
    }
    const response = await fetchImpl(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': 'BotBildan/1.0 (pengambil transkrip publik)' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('YouTube mengalihkan tanpa tujuan.');
      current = new URL(location, current).toString();
      continue;
    }
    if (!response.ok) throw new Error(`YouTube menolak permintaan (${response.status}).`);
    return response.text();
  }
  throw new Error('Terlalu banyak pengalihan dari YouTube.');
}

async function fetchVideoMetadata(videoId, fetchImpl = fetch) {
  try {
    const text = await fetchYouTubeText(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      fetchImpl,
    );
    const data = JSON.parse(text);
    return { title: String(data.title || '').slice(0, 300), author: String(data.author_name || '').slice(0, 200) };
  } catch {
    return { title: '', author: '' };
  }
}

// Mengembalikan { transcript, lang, kind } atau melempar Error berbahasa jelas.
async function fetchTranscript(videoId, fetchImpl = fetch) {
  const listXml = await fetchYouTubeText(
    `https://www.youtube.com/api/timedtext?type=list&v=${videoId}`,
    fetchImpl,
  );
  const track = chooseTrack(parseCaptionList(listXml));
  if (!track) {
    const error = new Error('Video ini tidak menyediakan subtitle/transkrip publik, jadi soalnya tidak bisa diambil otomatis.');
    error.code = 'NO_TRANSCRIPT';
    throw error;
  }
  const params = new URLSearchParams({ v: videoId, lang: track.lang });
  if (track.name) params.set('name', track.name);
  if (track.kind) params.set('kind', track.kind);
  const xml = await fetchYouTubeText(
    `https://www.youtube.com/api/timedtext?${params.toString()}`,
    fetchImpl,
  );
  const transcript = parseTranscriptXml(xml);
  if (transcript.length < 200) {
    const error = new Error('Transkrip video ini kosong atau terlalu pendek untuk disusun menjadi soal.');
    error.code = 'NO_TRANSCRIPT';
    throw error;
  }
  return { transcript, lang: track.lang, kind: track.kind };
}

function buildSoalPrompt({ title, author, transcript }) {
  return [
    'Kamu penyusun bank soal CAT/SKD. Dari transkrip video pembahasan soal berikut, susun ulang soal-soalnya menjadi JSON.',
    'Aturan keras:',
    '- Keluarkan HANYA JSON valid, tanpa markdown, tanpa penjelasan di luar JSON.',
    '- Bentuk persis: {"soal":[{"subtes":"TWK|TIU|TKP|umum","pertanyaan":"...","pilihan":{"A":"...","B":"...","C":"...","D":"...","E":"..."},"kunci":"A","pembahasan":"..."}]}',
    '- Ambil hanya soal yang benar-benar dibahas di transkrip. Jangan mengarang soal baru.',
    '- Bila pilihan jawaban tidak lengkap di transkrip, lengkapi seperlunya agar ada 5 pilihan masuk akal, dan kunci harus sesuai pembahasan video.',
    '- Bila kunci tidak disebut, tentukan dari pembahasan. Bila tetap ragu, kosongkan kunci ("") dan tulis keraguannya di pembahasan.',
    '- Tulis ulang dengan bahasa sendiri yang rapi; jangan menyalin transkrip mentah panjang.',
    `- Maksimal ${MAX_QUESTIONS} soal. Bila transkrip tidak berisi soal, keluarkan {"soal":[]}.`,
    '',
    `Judul video: ${title || '(tidak diketahui)'}`,
    `Kanal: ${author || '(tidak diketahui)'}`,
    '',
    'Transkrip:',
    transcript,
  ].join('\n');
}

function cleanText(value, max = 2000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function parseQuestions(answer) {
  const text = String(answer || '').replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : data.soal;
  if (!Array.isArray(list)) return [];
  const questions = [];
  for (const item of list.slice(0, MAX_QUESTIONS)) {
    if (!item || typeof item !== 'object') continue;
    const pertanyaan = cleanText(item.pertanyaan || item.question);
    const rawPilihan = item.pilihan || item.options || {};
    const pilihan = {};
    for (const letter of ['A', 'B', 'C', 'D', 'E']) {
      const value = Array.isArray(rawPilihan)
        ? rawPilihan['ABCDE'.indexOf(letter)]
        : rawPilihan[letter] ?? rawPilihan[letter.toLowerCase()];
      pilihan[letter] = cleanText(value, 1000);
    }
    const filled = Object.values(pilihan).filter(Boolean).length;
    if (!pertanyaan || filled < 4) continue;
    let kunci = cleanText(item.kunci || item.answer, 1).toUpperCase();
    if (!'ABCDE'.includes(kunci) || !pilihan[kunci]) kunci = '';
    const subtesRaw = cleanText(item.subtes || item.category, 20).toUpperCase();
    questions.push({
      subtes: ['TWK', 'TIU', 'TKP'].includes(subtesRaw) ? subtesRaw : 'umum',
      pertanyaan,
      pilihan,
      kunci,
      pembahasan: cleanText(item.pembahasan || item.explanation, 3000),
    });
  }
  return questions;
}

function csvCell(value) {
  let text = String(value ?? '');
  // Cegah formula injection saat CSV dibuka di spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function questionsToCsv(questions) {
  const rows = [['no', 'subtes', 'pertanyaan', 'A', 'B', 'C', 'D', 'E', 'kunci', 'pembahasan']];
  questions.forEach((q, index) => {
    rows.push([
      index + 1, q.subtes, q.pertanyaan,
      q.pilihan.A, q.pilihan.B, q.pilihan.C, q.pilihan.D, q.pilihan.E,
      q.kunci, q.pembahasan,
    ]);
  });
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function soalZipName(videoId) {
  const date = new Date().toISOString().slice(0, 10);
  return `soal-yt-${videoId}-${date}.zip`;
}

function buildSoalZip({ videoId, title, author, questions }) {
  const payload = {
    sumber: {
      platform: 'YouTube',
      video_id: videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      judul: title || '',
      kanal: author || '',
    },
    jumlah_soal: questions.length,
    soal: questions,
  };
  const readme = [
    '# Soal dari video YouTube',
    '',
    `Sumber: ${payload.sumber.url}`,
    title ? `Judul: ${title}` : '',
    author ? `Kanal: ${author}` : '',
    `Jumlah soal: ${questions.length}`,
    '',
    'Isi ZIP:',
    '- soal.json — format terstruktur untuk diimpor ke aplikasi CAT.',
    '- soal.csv — format tabel (no, subtes, pertanyaan, A-E, kunci, pembahasan).',
    '',
    'Periksa kunci jawaban sebelum dipakai; soal disusun AI dari transkrip video.',
    '',
  ].filter((line) => line !== '').join('\n');
  return createZip([
    { path: 'soal.json', content: `${JSON.stringify(payload, null, 2)}\n` },
    { path: 'soal.csv', content: questionsToCsv(questions) },
    { path: 'README.md', content: readme },
  ]);
}

module.exports = {
  isSoalYtAllowed,
  parseSoalYtCommand,
  parseYouTubeId,
  parseCaptionList,
  chooseTrack,
  parseTranscriptXml,
  fetchTranscript,
  fetchVideoMetadata,
  buildSoalPrompt,
  parseQuestions,
  questionsToCsv,
  soalZipName,
  buildSoalZip,
  MAX_TRANSCRIPT_CHARS,
  MAX_QUESTIONS,
};
