const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const STICKERS_DIR = path.join(__dirname, '..', 'assets', 'stickers');
const OWNER_STICKER_NUMBER = String(process.env.OWNER_STICKER_NUMBER || '')
  .replace(/\D/g, '')
  .trim();

function normalizeDigits(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '').trim();
}

function isOwnerSelfChat(sock, msg) {
  if (!msg?.key?.fromMe) return false;

  const botNum = normalizeDigits(sock?.user?.id || sock?.user?.jid || '');
  const botLid = normalizeDigits(sock?.user?.lid || '');
  const chatNum = normalizeDigits(msg?.key?.remoteJid || '');

  const inSelfChat = Boolean(
    chatNum && (chatNum === botNum || (botLid && chatNum === botLid))
  );
  if (!inSelfChat) return false;

  if (OWNER_STICKER_NUMBER && botNum !== OWNER_STICKER_NUMBER) {
    return false;
  }

  return true;
}

function unwrapStickerMessage(rawMessage) {
  let m = rawMessage;
  for (let i = 0; i < 4 && m && typeof m === 'object'; i++) {
    if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
    else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
    else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
    else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
    else break;
  }
  return m?.stickerMessage || null;
}

function attachSelfChatStickerSaver(sock) {
  fs.mkdirSync(STICKERS_DIR, { recursive: true });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return;

    for (const msg of messages || []) {
      if (!isOwnerSelfChat(sock, msg)) continue;

      const stickerMsg = unwrapStickerMessage(msg.message);
      if (!stickerMsg) continue;

      try {
        const stream = await downloadContentFromMessage(stickerMsg, 'sticker');
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const buf = Buffer.concat(chunks);
        if (!buf.length) continue;

        const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
        const fileName = `wjt_${hash}.webp`;
        const outPath = path.join(STICKERS_DIR, fileName);

        if (!fs.existsSync(outPath)) {
          fs.writeFileSync(outPath, buf);
          console.log(`[sticker-saver] Saved ${fileName}`);
        }
      } catch (err) {
        console.error('[sticker-saver] Failed:', err?.message || err);
      }
    }
  });
}

module.exports = { attachSelfChatStickerSaver };
 
