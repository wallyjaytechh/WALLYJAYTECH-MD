const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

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

const seenMsgIds = new Set();
const seenMediaHashes = new Set();
let uploadedHashes = new Set();
let ffmpegQueue = Promise.resolve();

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
  if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) {
    return false;
  }

  if (msg?.key?.fromMe) {
    const botNum = normalizeDigits(sock?.user?.id || sock?.user?.jid || '');
    if (OWNER_STICKER_NUMBER && botNum && botNum !== OWNER_STICKER_NUMBER) {
      return false;
    }
    return true;
  }

  const senderDigits = normalizeDigits(
    msg?.key?.participant ||
      msg?.key?.participantAlt ||
      msg?.key?.remoteJidAlt ||
      remoteJid
  );
  const botNum = normalizeDigits(sock?.user?.id || sock?.user?.jid || '');
  const botLid = normalizeDigits(sock?.user?.lid || '');
  const allowedOwner = OWNER_STICKER_NUMBER || botNum;

  if (!senderDigits) return false;
  if (allowedOwner && senderDigits === allowedOwner) return true;
  if (botLid && senderDigits === botLid) return true;

  return !remoteJid.endsWith('@g.us');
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

function normalizeAnimatedWebpForChrome(rawBuf) {
  const run = () =>
    new Promise((resolve) => {
      const tmpIn = path.join(
        os.tmpdir(),
        `wjt_in_${Date.now()}_${Math.random().toString(36).slice(2)}.webp`
      );
      const tmpOut = path.join(
        os.tmpdir(),
        `wjt_out_${Date.now()}_${Math.random().toString(36).slice(2)}.webp`
      );

      try {
        fs.writeFileSync(tmpIn, rawBuf);
        execFile(
          'ffmpeg',
          [
            '-y',
            '-i',
            tmpIn,
            '-vf',
            'format=rgba',
            '-vcodec',
            'libwebp',
            '-lossless',
            '0',
            '-q:v',
            '75',
            '-compression_level',
            '4',
            '-loop',
            '0',
            '-preset',
            'default',
            '-an',
            '-vsync',
            '0',
            tmpOut,
          ],
          { timeout: 45000 },
          (err) => {
            let out = rawBuf;
            if (err) {
              slog('ffmpeg normalize failed (using raw):', err.message || String(err));
            } else {
              try {
                if (fs.existsSync(tmpOut)) {
                  const converted = fs.readFileSync(tmpOut);
                  if (converted.length > 0) out = converted;
                }
              } catch {}
            }
            try {
              fs.unlinkSync(tmpIn);
            } catch {}
            try {
              fs.unlinkSync(tmpOut);
            } catch {}
            resolve(out);
          }
        );
      } catch (e) {
        slog('ffmpeg setup failed:', e?.message || String(e));
        resolve(rawBuf);
      }
    });

  const next = ffmpegQueue.then(run, run);
  ffmpegQueue = next.catch(() => {});
  return next;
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

async function downloadStreamToBuffer(mediaMsg, mediaType) {
  const stream = await downloadContentFromMessage(mediaMsg, mediaType);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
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
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function attachSelfChatStickerSaver(sock) {
  fs.mkdirSync(STICKERS_DIR, { recursive: true });
  uploadedHashes = loadUploadedHashes();
  slog(`Listener attached (${uploadedHashes.size} known stickers)`);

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

      try {
        const { stickerMsg, embeddedAudio } = unwrapped;
        const rawBuf = await downloadStreamToBuffer(stickerMsg, 'sticker');
        if (!rawBuf.length) continue;

        const hash = getStickerFingerprint(stickerMsg, rawBuf);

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

        const alreadyKnown = seenMediaHashes.has(hash) || uploadedHashes.has(hash);
        if (alreadyKnown && !audioBase64) {
          slog(`Skipped duplicate wjt_${hash}.webp`);
          continue;
        }
        seenMediaHashes.add(hash);

        const buf = isAnimatedWebpBuffer(rawBuf)
          ? await normalizeAnimatedWebpForChrome(rawBuf)
          : await applyStickerExif(rawBuf);

        const fileName = `wjt_${hash}.webp`;
        const outPath = path.join(STICKERS_DIR, fileName);

        fs.writeFileSync(outPath, buf);
        slog(`Saved ${fileName}`);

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

        uploadedHashes.add(hash);
        saveUploadedHashes();
        slog(
          `Uploaded ${uploaded?.fileName || fileName}${uploaded?.audioUrl ? ' + audio' : ''}`
        );
      } catch (err) {
        slog('Failed:', err?.message || String(err));
      }
    }
  });
}

module.exports = { attachSelfChatStickerSaver };
