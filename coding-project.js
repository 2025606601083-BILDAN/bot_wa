'use strict';

// Mengubah jawaban model mode .coding menjadi ZIP proyek yang aman.
// Kode hasil model TIDAK pernah dijalankan di server bot.

const zlib = require('zlib');

const MAX_FILES = 30;
const MAX_FILE_BYTES = 200 * 1024;
const MAX_TOTAL_BYTES = 1024 * 1024;
const MAX_PATH_LENGTH = 180;

const ALLOWED_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.json', '.php', '.py', '.java', '.c', '.h', '.cpp', '.hpp', '.cs',
  '.go', '.rs', '.rb', '.sql', '.md', '.txt', '.xml', '.yml', '.yaml',
  '.toml', '.ini', '.cfg', '.env.example', '.gitignore', '.svg',
]);
const ALLOWED_BASENAMES = new Set([
  'readme.md', 'license', 'dockerfile', 'makefile', '.gitignore',
  '.env.example', 'package.json', 'composer.json', 'requirements.txt',
]);
const BLOCKED_SEGMENTS = new Set(['.git', 'node_modules', 'vendor', '__pycache__', '.env']);
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.bat', '.cmd', '.ps1', '.sh', '.bash',
  '.zsh', '.com', '.scr', '.msi', '.jar', '.war', '.class', '.bin', '.run',
  '.app', '.apk', '.deb', '.rpm', '.zip', '.rar', '.7z', '.tar', '.gz',
]);

function validateProjectPath(rawPath) {
  let value = String(rawPath || '').trim().replace(/^["'`]|["'`]$/g, '').trim();
  value = value.replace(/\\/g, '/');
  if (!value || value.length > MAX_PATH_LENGTH) return '';
  if (value.startsWith('/') || value.startsWith('//') || /^[a-zA-Z]:/.test(value)) return '';
  if (/[\0-\x1f\x7f<>:"|?*]/.test(value)) return '';
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return '';
  if (segments.some((segment) => BLOCKED_SEGMENTS.has(segment.toLowerCase()))) return '';
  const base = segments[segments.length - 1];
  const lowerBase = base.toLowerCase();
  if (lowerBase === '.env' || (lowerBase.startsWith('.env.') && lowerBase !== '.env.example')) return '';
  const dot = lowerBase.lastIndexOf('.');
  const extension = lowerBase === '.env.example' ? '.env.example' : (dot > 0 ? lowerBase.slice(dot) : '');
  if (BLOCKED_EXTENSIONS.has(extension)) return '';
  if (!ALLOWED_BASENAMES.has(lowerBase) && !ALLOWED_EXTENSIONS.has(extension)) return '';
  // Nama Windows terlarang dan akhiran titik/spasi bisa bermasalah saat diekstrak.
  if (segments.some((segment) => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(segment)
    || /[. ]$/.test(segment))) return '';
  return segments.join('/');
}

function parseProjectFiles(answer) {
  const text = String(answer || '');
  const files = [];
  const rejected = [];
  const seen = new Set();
  let totalBytes = 0;
  const pattern = /===FILE:\s*([^\r\n]+?)\s*===\r?\n([\s\S]*?)\r?\n===END FILE===/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const rawPath = match[1].trim();
    const content = match[2].replace(/\r\n/g, '\n');
    const safePath = validateProjectPath(rawPath);
    if (!safePath) {
      rejected.push(rawPath.slice(0, 120));
      continue;
    }
    if (seen.has(safePath.toLowerCase())) {
      rejected.push(`${rawPath} (duplikat)`);
      continue;
    }
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > MAX_FILE_BYTES || totalBytes + bytes > MAX_TOTAL_BYTES || files.length >= MAX_FILES) {
      rejected.push(`${rawPath} (melebihi batas ukuran/jumlah)`);
      continue;
    }
    seen.add(safePath.toLowerCase());
    totalBytes += bytes;
    files.push({ path: safePath, content: content.endsWith('\n') ? content : `${content}\n` });
  }
  const outside = text.replace(pattern, '').trim();
  return { files, rejected, outside, totalBytes };
}

function runInstructions(files) {
  const paths = files.map((file) => file.path.toLowerCase());
  const has = (name) => paths.some((item) => item === name || item.endsWith(`/${name}`));
  const lines = [];
  if (has('package.json')) {
    let scripts = {};
    try {
      const pkg = files.find((file) => file.path.toLowerCase().endsWith('package.json'));
      scripts = JSON.parse(pkg.content).scripts || {};
    } catch {}
    lines.push('npm install');
    if (scripts.start) lines.push('npm start');
    else if (scripts.dev) lines.push('npm run dev');
    else lines.push('node index.js');
  } else if (paths.some((item) => item.endsWith('.php'))) {
    lines.push('php -S localhost:8000');
    lines.push('Lalu buka http://localhost:8000 di browser.');
  } else if (has('requirements.txt')) {
    lines.push('pip install -r requirements.txt');
    const main = files.find((file) => /(^|\/)(main|app)\.py$/i.test(file.path));
    lines.push(`python ${main ? main.path : 'main.py'}`);
  } else if (paths.some((item) => item.endsWith('.py'))) {
    const main = files.find((file) => file.path.toLowerCase().endsWith('.py'));
    lines.push(`python ${main.path}`);
  } else if (paths.some((item) => item.endsWith('.html') || item.endsWith('.htm'))) {
    const main = files.find((file) => /\.(html|htm)$/i.test(file.path));
    lines.push(`Buka file ${main.path} di browser.`);
    lines.push('Atau jalankan server lokal: python -m http.server 8000, lalu buka http://localhost:8000');
  } else if (paths.some((item) => item.endsWith('.java'))) {
    const main = files.find((file) => file.path.toLowerCase().endsWith('.java'));
    lines.push(`javac ${main.path}`);
    lines.push(`java ${main.path.replace(/\.java$/i, '').replace(/\//g, '.')}`);
  } else if (paths.some((item) => item.endsWith('.go'))) {
    lines.push('go run .');
  } else if (has('composer.json')) {
    lines.push('composer install');
    lines.push('php -S localhost:8000');
  } else {
    lines.push('Lihat daftar file di bawah, lalu jalankan file utamanya sesuai bahasa yang dipakai.');
  }
  return lines;
}

function ensureReadme(files, request) {
  const result = files.map((file) => ({ ...file }));
  const instructions = [
    '',
    '## Cara menjalankan',
    '',
    'Ekstrak ZIP ini ke folder kosong, buka terminal di folder hasil ekstrak, lalu jalankan:',
    '',
    '```bash',
    ...runInstructions(result),
    '```',
    '',
    'Catatan: periksa isi file sebelum menjalankan, terutama bila ada dependensi di package.json, composer.json, atau requirements.txt. Jangan masukkan API key asli ke file yang dibagikan; pakai file .env lokalmu sendiri bila proyek membutuhkannya.',
    '',
    '## Daftar file',
    '',
    ...result.map((file) => `- \`${file.path}\``),
    '',
  ].join('\n');
  const readme = result.find((file) => /(^|\/)readme\.md$/i.test(file.path));
  if (readme) {
    if (!/cara menjalankan/i.test(readme.content)) readme.content = `${readme.content.trim()}\n${instructions}`;
  } else {
    result.unshift({
      path: 'README.md',
      content: `# Proyek hasil mode coding\n\nPermintaan: ${String(request || '').slice(0, 300)}\n${instructions}`,
    });
  }
  return result;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((Math.floor(now.getSeconds() / 2)) & 31);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9)
    | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  for (const file of files) {
    const name = Buffer.from(file.path, 'utf8');
    const data = Buffer.from(file.content, 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nama file UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function projectZipName(request, date = new Date()) {
  const slug = String(request || 'proyek-coding')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .split('-').filter(Boolean).slice(0, 6).join('-').slice(0, 50) || 'proyek-coding';
  const stamp = date.toISOString().slice(0, 10);
  return `${slug}-${stamp}.zip`;
}

function looksLikeProjectRequest(request) {
  return /\b(buatkan|buat|bikin|aplikasi|website|web|sistem|program|proyek|project|script|skrip|game|crud|login|dashboard|api|bot)\b/i
    .test(String(request || ''));
}

module.exports = {
  parseProjectFiles,
  validateProjectPath,
  ensureReadme,
  createZip,
  projectZipName,
  looksLikeProjectRequest,
  MAX_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
};
