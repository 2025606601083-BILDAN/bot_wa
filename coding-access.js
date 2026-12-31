'use strict';

// Izin mode .coding bot WhatsApp Bildan.
// Bawaan: hanya pemilik. Orang lain hanya bila nomornya ada di
// whitelist yang ditambah sendiri oleh pemilik lewat .whitelist.

function normalizePhone(input) {
  let digits = String(input || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  // Nomor HP Indonesia: 628 diikuti 7-12 digit.
  if (!/^628\d{7,12}$/.test(digits)) return '';
  return digits;
}

// Target dari teks perintah atau tag orang. Tag bisa berupa JID nomor
// (@s.whatsapp.net) atau LID (@lid); LID disimpan apa adanya supaya
// tetap cocok walau nomor aslinya tidak terlihat.
function parseWhitelistTarget(textArg, mentionedJids = []) {
  // Tag orang didahulukan: teks perintah bisa memuat angka lain.
  for (const jid of mentionedJids) {
    const [user, server] = String(jid || '').split('@');
    if (!user || !server) continue;
    if (server === 'lid') return `lid:${user.split(':')[0]}`;
    const phone = normalizePhone(user.split(':')[0]);
    if (phone) return phone;
  }
  return normalizePhone(textArg);
}

function isCodingAllowed(entries, identity = {}) {
  if (identity.isOwner) return true;
  const list = Array.isArray(entries) ? entries : [];
  const candidates = new Set();
  for (const value of [identity.senderNumber, identity.senderAltNumber]) {
    const phone = normalizePhone(value);
    if (phone) candidates.add(phone);
  }
  for (const jid of [identity.senderJid, identity.senderAltJid]) {
    const [user, server] = String(jid || '').split('@');
    if (!user || !server) continue;
    if (server === 'lid') candidates.add(`lid:${user.split(':')[0]}`);
    const phone = normalizePhone(user.split(':')[0]);
    if (phone) candidates.add(phone);
  }
  return list.some((entry) => candidates.has(String(entry)));
}

function addWhitelistEntry(entries, entry) {
  const list = Array.isArray(entries) ? [...entries] : [];
  if (entry && !list.includes(entry)) list.push(entry);
  return list;
}

function removeWhitelistEntry(entries, entry) {
  const list = Array.isArray(entries) ? entries : [];
  return list.filter((item) => item !== entry);
}

function displayEntry(entry) {
  const value = String(entry || '');
  if (value.startsWith('lid:')) return 'pengguna bertanda LID (nomor tidak terlihat)';
  return `+${value}`;
}

module.exports = {
  normalizePhone,
  parseWhitelistTarget,
  isCodingAllowed,
  addWhitelistEntry,
  removeWhitelistEntry,
  displayEntry,
};
