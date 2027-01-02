function normalizePhoneNumber(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}

function parseBlacklistNumbers(value) {
  const values = Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/);
  return [...new Set(values.map(normalizePhoneNumber).filter(Boolean))];
}

const parseAllowedNumbers = parseBlacklistNumbers;

function isMainBotMode(env = process.env) {
  return ['utama', 'main', '1', 'true', 'on'].includes(String(env.BOT_MODE || '').trim().toLowerCase())
    || ['1', 'true', 'on'].includes(String(env.MAIN_BOT_MODE || '').trim().toLowerCase());
}

function jidNumber(jid) {
  return normalizePhoneNumber(String(jid || '').split('@')[0]);
}

function evaluateMainBotMessage({
  env = process.env,
  enabled = true,
  fromMe = false,
  remoteJid = '',
  participant = '',
  participantAlt = '',
  remoteJidAlt = '',
  resolvedSenderJid = '',
  blacklistNumbers = env.BOT_BLACKLIST_NUMBERS || env.BOT_ALLOWED_NUMBERS,
  ownerNumber = env.OWNER_NUMBER,
  selfJids = [],
} = {}) {
  const jid = String(remoteJid || '');
  const isPrivate = jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid');
  if (!isPrivate) return { action: 'ignore', reason: 'bukan-chat-pribadi' };

  const normalizedOwner = normalizePhoneNumber(ownerNumber);
  const selfNumbers = new Set([
    normalizedOwner,
    ...selfJids.map(jidNumber),
  ].filter(Boolean));
  const remoteNumber = jidNumber(jid);
  const remoteAltNumber = jidNumber(remoteJidAlt);
  const isSelfChat = Boolean(
    (remoteNumber && selfNumbers.has(remoteNumber))
    || (remoteAltNumber && selfNumbers.has(remoteAltNumber))
    || selfJids.includes(jid),
  );

  if (fromMe) {
    return isSelfChat
      ? { action: 'control', reason: 'chat-sendiri' }
      : { action: 'ignore', reason: 'pesan-sendiri' };
  }

  if (!enabled) return { action: 'ignore', reason: 'mode-bot-mati' };

  const allowedNumbers = new Set(parseBlacklistNumbers(blacklistNumbers));
  const senderNumbers = [
    participant,
    participantAlt,
    remoteJid,
    remoteJidAlt,
    resolvedSenderJid,
  ].map(jidNumber).filter(Boolean);
  const senderNumber = senderNumbers.find((number) => allowedNumbers.has(number)) || '';

  return senderNumber
    ? { action: 'allow', reason: 'nomor-diizinkan', senderNumber }
    : { action: 'ignore', reason: 'nomor-tidak-diizinkan' };
}

function maskPhoneNumber(value) {
  const number = normalizePhoneNumber(value);
  return number ? `••••${number.slice(-4)}` : '••••';
}

module.exports = {
  normalizePhoneNumber,
  parseBlacklistNumbers,
  parseAllowedNumbers,
  isMainBotMode,
  evaluateMainBotMessage,
  maskPhoneNumber,
};
