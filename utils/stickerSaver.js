const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

let sharpLib = null;
try {
  sharpLib = require('sharp');
} catch {}

const slog = (...a) =>
  process.stderr.write(
    '[sticker-saver] ' +
      a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') +
      '\n'
  );

const STICKERS_DIR = path.join(__dirname, '..', 'assets', 'stickers');
const DEDUP_FILE = path.join(STICKERS_DIR, '.uploaded_hashes.json');

const OWNER_STICKER_NUMBER = String(
  process.env.OWNER_STICKER_NUMBER ||
    (process.env.STICKER_OWNER_NUMBERS || '').split(',')[0] ||
    ''
)
  .replace(/\D/g, '')
  .trim();

const DASHBOARD_URL = 'https://www.wallyjaytech-md.online';
const STICKER_UPLOAD_SECRET = String(process.env.STICKER_UPLOAD_SECRET || '').trim();
const STICKER_PACK = 'WALLYJAYTECH-MD';
const STICKER_AUTHOR = 'Wally Jay';

const MAX_CONCURRENT_JOBS = 2;
const MAX_UPLOAD_RETRIES = 3;

const seenMsgIds = new Set();
const seenMediaHashes = new Set();
const inFlightHashes = new Set();
let uploadedHashes = new Set();

const jobQueue = [];
let activeJobs = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadUploadedHashes() {
  try {
    if (!fs.existsSync(DEDUP_FILE)) return new Set();
    const raw = JSON.parse(fs.readFileSync(DEDUP_FILE, 'utf8'));
    if (Array.isArray(raw)) return new Set(raw.map(String));
  } catch {}
  return new Set();
}

function saveUploadedHashes() {
  try {
    const arr = Array.from(uploadedHashes).slice(-5000);
    uploadedHashes = new Set(arr);
    fs.writeFileSync(DEDUP_FILE, JSON.stringify(arr, null, 2));
  } catch {}
}

function normalizeDigits(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '').trim();
}

function isAllowedStickerSender(sock, msg) {
  const remoteJid = String(msg?.key?.remoteJid || '');
  if (
    !remoteJid ||
    remoteJid === 'status@broadcast' ||
    remoteJid.endsWith('@newsletter') ||
    remoteJid.endsWith('@g.us')
  ) {
    return false;
  }

  // Only allow stickers sent by you
  if (!msg?.key?.fromMe) {
    return false;
  }

  const botNum = normalizeDigits(sock?.user?.id || sock?.user?.jid || '');
  const botLid = normalizeDigits(sock?.user?.lid || '');

  // If OWNER_STICKER_NUMBER is configured, only that bot account can save
  if (OWNER_STICKER_NUMBER && botNum && botNum !== OWNER_STICKER_NUMBER) {
    return false;
  }

  // Only allow your own self-chat ("Message yourself")
  const selfIds = new Set([botNum, botLid, OWNER_STICKER_NUMBER].filter(Boolean));
  const targetDigits = normalizeDigits(remoteJid);
  const targetAltDigits = normalizeDigits(msg?.key?.remoteJidAlt || '');

  return (
    (Boolean(targetDigits) && selfIds.has(targetDigits)) ||
    (Boolean(targetAltDigits) && selfIds.has(targetAltDigits))
  );
}

function unwrapStickerMessage(rawMessage) {
  if (!rawMessage || typeof rawMessage !== 'object') return null;

  const topAudioSticker = rawMessage.audioStickerMessage || null;
  let m = rawMessage;
  let nestedAudioSticker = topAudioSticker;

  for (let i = 0; i < 6 && m && typeof m === 'object'; i++) {
    if (m.audioStickerMessage?.message) {
      nestedAudioSticker = m.audioStickerMessage;
      m = m.audioStickerMessage.message;
    } else if (m.ephemeralMessage?.message) {
      m = m.ephemeralMessage.message;
    } else if (m.viewOnceMessage?.message) {
      m = m.viewOnceMessage.message;
    } else if (m.viewOnceMessageV2?.message) {
      m = m.viewOnceMessageV2.message;
    } else if (m.viewOnceMessageV2Extension?.message) {
      m = m.viewOnceMessageV2Extension.message;
    } else if (m[134]?.[1]) {
      m = m[134][1];
    } else {
      break;
    }
  }

  const stickerMsg =
    m?.stickerMessage ||
    nestedAudioSticker?.stickerMessage ||
    topAudioSticker?.stickerMessage ||
    null;

  if (!stickerMsg) return null;

  const embeddedAudio =
    stickerMsg.audioMessage ||
    nestedAudioSticker?.audioMessage ||
    topAudioSticker?.audioMessage ||
    m?.audioMessage ||
    null;

  return { stickerMsg, embeddedAudio };
}

function isAnimatedWebpBuffer(buf) {
  return Boolean(buf && (buf.includes('ANIM') || buf.includes('ANMF')));
}

async function normalizeAnimatedWebpForChrome(rawBuf) {
  if (!sharpLib) {
    slog('sharp not loaded (using raw animated webp)');
    return rawBuf;
  }
  try {
    const converted = await sharpLib(rawBuf, {
      animated: true,
      limitInputPixels: false,
    })
      .webp({ quality: 75, effort: 4, loop: 0 })
      .toBuffer();

    if (converted && converted.length > 0) {
      return converted;
    }
  } catch (err) {
    slog('sharp normalize failed (using raw):', err?.message || String(err));
  }
  return rawBuf;
}

function getStickerFingerprint(stickerMsg, rawBuf) {
  if (stickerMsg?.fileSha256) {
    const sha = Buffer.isBuffer(stickerMsg.fileSha256)
      ? stickerMsg.fileSha256.toString('hex')
      : Buffer.from(stickerMsg.fileSha256).toString('hex');
    if (sha) return sha.slice(0, 16);
  }
  return crypto.createHash('sha1').update(rawBuf).digest('hex').slice(0, 12);
}

async function applyStickerExif(webpBuffer, pack = STICKER_PACK, author = STICKER_AUTHOR) {
  try {
    const webp = require('node-webpmux');
    const img = new webp.Image();
    await img.load(webpBuffer);

    const json = {
      'sticker-pack-id': 'wallyjaytech-md-stickers',
      'sticker-pack-name': pack,
      'sticker-pack-publisher': author,
      emojis: ['🤖'],
    };
    const exifAttr = Buffer.from([
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
      0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ]);
    const jsonBuff = Buffer.from(JSON.stringify(json), 'utf8');
    const exif = Buffer.concat([exifAttr, jsonBuff]);
    exif.writeUIntLE(jsonBuff.length, 14, 4);

    img.exif = exif;
    return await img.save(null);
  } catch {
    return webpBuffer;
  }
}

async function downloadStreamToBuffer(mediaMsg, mediaType, retries = 2) {
  let lastErr;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      const stream = await downloadContentFromMessage(mediaMsg, mediaType);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      if (buf.length > 0) return buf;
      throw new Error('Empty media stream');
    } catch (err) {
      lastErr = err;
      if (attempt <= retries) {
        await sleep(600 * attempt);
      }
    }
  }
  throw lastErr;
}

async function uploadStickerToDashboard({
  hash,
  base64,
  ownerNumber,
  audioBase64 = '',
  audioMimeType = '',
}) {
  const headers = {
    'Content-Type': 'application/json',
    'x-user-number': ownerNumber,
  };

  if (STICKER_UPLOAD_SECRET) {
    headers['x-sticker-secret'] = STICKER_UPLOAD_SECRET;
  }

  let lastErr;
  for (let attempt = 1; attempt <= MAX_UPLOAD_RETRIES; attempt++) {
    try {
      const res = await fetch(`${DASHBOARD_URL}/api/stickers/upload`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hash,
          base64,
          ownerNumber,
          packname: STICKER_PACK,
          author: STICKER_AUTHOR,
          audioBase64,
          audioMimeType,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;

      const errMsg = data?.error || `HTTP ${res.status}`;
      // Do not retry permanent client auth/validation errors
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error(errMsg);
      }
      throw new Error(errMsg);
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_UPLOAD_RETRIES) {
        slog(`Upload retry ${attempt}/${MAX_UPLOAD_RETRIES - 1} for wjt_${hash}.webp: ${err?.message}`);
        await sleep(1000 * attempt);
      }
    }
  }
  throw lastErr;
}

async function processStickerJob({ sock, stickerMsg, embeddedAudio }) {
  let hash = '';
  try {
    const rawBuf = await downloadStreamToBuffer(stickerMsg, 'sticker');
    if (!rawBuf.length) return;

    hash = getStickerFingerprint(stickerMsg, rawBuf);

    let audioBase64 = '';
    let audioMimeType = '';
    if (embeddedAudio) {
      try {
        const audioBuf = await downloadStreamToBuffer(embeddedAudio, 'audio');
        if (audioBuf.length) {
          audioBase64 = audioBuf.toString('base64');
          audioMimeType = embeddedAudio.mimetype || 'audio/ogg; codecs=opus';
        }
      } catch (audioErr) {
        slog(
          'Audio download failed (saving sticker only):',
          audioErr?.message || String(audioErr)
        );
      }
    }

    const alreadyKnown =
      inFlightHashes.has(hash) || seenMediaHashes.has(hash) || uploadedHashes.has(hash);
    if (alreadyKnown && !audioBase64) {
      slog(`Skipped duplicate wjt_${hash}.webp`);
      return;
    }

    inFlightHashes.add(hash);

    const buf = isAnimatedWebpBuffer(rawBuf)
      ? await normalizeAnimatedWebpForChrome(rawBuf)
      : await applyStickerExif(rawBuf);

    const fileName = `wjt_${hash}.webp`;
    const outPath = path.join(STICKERS_DIR, fileName);

    fs.writeFileSync(outPath, buf);

    const ownerNumber =
      OWNER_STICKER_NUMBER ||
      normalizeDigits(sock?.user?.id || sock?.user?.jid || '');

    const uploaded = await uploadStickerToDashboard({
      hash,
      base64: buf.toString('base64'),
      ownerNumber,
      audioBase64,
      audioMimeType,
    });

    seenMediaHashes.add(hash);
    uploadedHashes.add(hash);
    saveUploadedHashes();
    slog(
      `Uploaded ${uploaded?.fileName || fileName}${uploaded?.audioUrl ? ' + audio' : ''} (queue left: ${jobQueue.length})`
    );
  } catch (err) {
    slog(`Failed${hash ? ` wjt_${hash}.webp` : ''}:`, err?.message || String(err));
  } finally {
    if (hash) inFlightHashes.delete(hash);
  }
}

function pumpQueue() {
  while (activeJobs < MAX_CONCURRENT_JOBS && jobQueue.length > 0) {
    const job = jobQueue.shift();
    activeJobs++;
    processStickerJob(job)
      .catch(() => {})
      .finally(() => {
        activeJobs--;
        pumpQueue();
      });
  }
}

function enqueueStickerJob(job) {
  jobQueue.push(job);
  pumpQueue();
}

function attachSelfChatStickerSaver(sock) {
  fs.mkdirSync(STICKERS_DIR, { recursive: true });
  uploadedHashes = loadUploadedHashes();
  slog(
    `Listener attached (${uploadedHashes.size} known stickers, sharp=${Boolean(sharpLib)}, concurrency=${MAX_CONCURRENT_JOBS})`
  );

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return;

    for (const msg of messages || []) {
      const msgId = msg?.key?.id;
      if (msgId) {
        if (seenMsgIds.has(msgId)) continue;
        seenMsgIds.add(msgId);
        if (seenMsgIds.size > 2000) {
          const first = seenMsgIds.values().next().value;
          seenMsgIds.delete(first);
        }
      }

      const unwrapped = unwrapStickerMessage(msg.message);
      if (!unwrapped) continue;

      if (!isAllowedStickerSender(sock, msg)) {
        slog(`Ignored sticker from ${msg?.key?.remoteJid || 'unknown'}`);
        continue;
      }

      enqueueStickerJob({
        sock,
        stickerMsg: unwrapped.stickerMsg,
        embeddedAudio: unwrapped.embeddedAudio,
      });
    }
  });
}

module.exports = { attachSelfChatStickerSaver };
