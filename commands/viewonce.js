// commands/viewonce.js - FIXED VERSION
const { downloadContentFromMessage, normalizeMessageContent } = require('@whiskeysockets/baileys');
const { getCurrentFont, applyFont } = require('./menufont');
const { getCurrentStyle } = require('./menustyle');
const langManager = require('../language/manager');

const log = (...a) =>
    process.stderr.write(
        a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'
    );

let settings = {};
try { settings = require('../settings'); } catch (e) {}

// ---- TRANSLATIONS ----
const translations = {
    en: {
        title: 'VIEW ONCE REVEALER',
        processing: 'Processing view-once media...',
        not_view_once: 'This is not a view-once message!',
        revealed: '🔓 Media revealed in this chat',
        sent_owner: '✅ View-once media sent to owner DM! 🔒',
        unsupported: 'Unsupported view-once type!',
        image_revealed: '📸 View Once Image Revealed! 🔓',
        video_revealed: '🎥 View Once Video Revealed! 🔓',
        voice_revealed: '🎵 View Once Voice Revealed! 🔓',
        powered_by: 'Powered by WALLYJAYTECH-MD',
        no_media: '❌ Could not get this media. It may have expired or already been opened. Reply to a fresh view-once.',
        error: 'Error',
    },
};

function getTranslation(langCode, key) {
    return translations[langCode]?.[key] || translations.en[key] || key;
}

function buildStyledMessage(styleId, title, contentLines) {
    let menu = `╭──◆「 *${title}* 」◆\n├\n`;
    for (const line of contentLines) menu += `├◇ ${line}\n`;
    menu += `├\n╰─┬─★─☆─♪♪─★\n\n╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    return menu;
}

function streamToBuffer(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on('data', (c) => chunks.push(c));
        stream.on('end', () => resolve(Buffer.concat(chunks)));
        stream.on('error', reject);
    });
}

const hasMedia = (m) =>
    Boolean(m?.imageMessage?.mediaKey || m?.videoMessage?.mediaKey || m?.audioMessage?.mediaKey);

// ---- CACHE: grab view-once media the moment it arrives ----
const voCache = new Map(); // messageId -> { type, buffer, ptt, mimetype, at }
const VO_MAX = 60;
const VO_TTL_MS = 6 * 60 * 60 * 1000;

function unwrapMessage(raw) {
    let cur = raw;
    let sawVoWrapper = false;
    const wrappers = [
        'ephemeralMessage',
        'viewOnceMessage',
        'viewOnceMessageV2',
        'viewOnceMessageV2Extension',
        'documentWithCaptionMessage',
        'deviceSentMessage',
        'editedMessage',
        'associatedChildMessage',
        'botInvokeMessage',
        'groupStatusMessage',
        'groupStatusMessageV2',
    ];
    for (let i = 0; i < 8 && cur && typeof cur === 'object'; i++) {
        let unwrapped = false;
        for (const w of wrappers) {
            if (cur[w]?.message) {
                if (w.startsWith('viewOnceMessage')) sawVoWrapper = true;
                cur = cur[w].message;
                unwrapped = true;
                break;
            }
        }
        if (!unwrapped) break;
    }
    const norm = normalizeMessageContent(cur) || cur;
    return { inner: norm, sawVoWrapper };
}

function isViewOnceMsg(raw, inner, sawVoWrapper = false) {
    if (sawVoWrapper) return true;
    const json = JSON.stringify(raw || {});
    return Boolean(
        json.includes('viewOnceMessage') ||
        inner?.imageMessage?.viewOnce ||
        inner?.videoMessage?.viewOnce ||
        inner?.audioMessage?.viewOnce
    );
}

async function cacheViewOnce(sock, msg) {
    try {
        const id = msg?.key?.id;
        const jid = String(msg?.key?.remoteJid || '');
        if (!id || jid === 'status@broadcast') return;

        if (!msg?.message) {
            if (!jid.endsWith('@g.us') && !msg?.key?.fromMe) {
                log('💾 DM STUB (no message yet):', id, '| stubType:', msg?.messageStubType);
            }
            return;
        }

        if (voCache.has(id)) return;

        const { inner, sawVoWrapper } = unwrapMessage(msg.message);
        const isMedia = Boolean(inner?.imageMessage || inner?.videoMessage || inner?.audioMessage);
        const isVo = isViewOnceMsg(msg.message, inner, sawVoWrapper);

        if (isMedia || isVo || (!jid.endsWith('@g.us') && !msg?.key?.fromMe)) {
            log(
                '💾 INCOMING:',
                id,
                '| isVo:',
                isVo,
                '| hasMediaKey:',
                hasMedia(inner),
                '| rawKeys:',
                Object.keys(msg.message),
                '| innerKeys:',
                Object.keys(inner || {})
            );
        }

        if (!isVo || !hasMedia(inner)) return;

        let type, media;
        if (inner.imageMessage) { type = 'image'; media = inner.imageMessage; }
        else if (inner.videoMessage) { type = 'video'; media = inner.videoMessage; }
        else { type = 'audio'; media = inner.audioMessage; }

        const buffer = await streamToBuffer(await downloadContentFromMessage(media, type));
        voCache.set(id, { type, buffer, ptt: media.ptt === true, mimetype: media.mimetype, at: Date.now() });
        log('💾 View-once cached:', id, type, buffer.length, 'bytes | size:', voCache.size);

        for (const [k, v] of voCache) {
            if (Date.now() - v.at > VO_TTL_MS) voCache.delete(k);
        }
        while (voCache.size > VO_MAX) voCache.delete(voCache.keys().next().value);
    } catch (e) {
        log('💾 View-once cache failed:', e.message);
    }
}

function getOwnerJid(sock) {
    const owner = String(settings.ownerNumber || '').replace(/\D/g, '');
    if (owner.length >= 7) return `${owner}@s.whatsapp.net`;
    const me = String(sock?.user?.id || '').split(':')[0].split('@')[0].replace(/\D/g, '');
    return me ? `${me}@s.whatsapp.net` : null;
}

async function viewOnceCommand(sock, chatId, message) {
    try {
        const senderId = message.key.participant || message.key.remoteJid;
        const userId = senderId.split('@')[0];
        const userLang = langManager.getUserLanguage(userId);
        const t = (key) => getTranslation(userLang, key);

        const fontId = getCurrentFont();
        const styleId = getCurrentStyle();

        const rawText =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            '';
        const arg = String(rawText).trim().split(/\s+/)[1]?.toLowerCase() || '';
        const toDm = arg === 'dm';
        const silent = arg === 'silent';

        const ctx = message.message?.extendedTextMessage?.contextInfo;
        const quotedMessage = ctx?.quotedMessage;

        // ---- NO REPLY: SHOW USAGE ----
        if (!quotedMessage) {
            const content = [
                '📸 Reply to a view-once message with .vv',
                '',
                '*Usage:* .vv',
                '*Options:*',
                '  └ .vv        → Reveal in chat',
                '  └ .vv dm     → Send to owner DM',
                '  └ .vv silent → Reveal quietly to owner DM',
            ];
            let msg = buildStyledMessage(styleId, t('title'), content);
            msg = applyFont(msg, fontId);
            return await sock.sendMessage(chatId, { text: msg }, { quoted: message });
        }

        // ---- FIND THE MEDIA ----
        const cached = ctx?.stanzaId ? voCache.get(ctx.stanzaId) : null;
        log('💾 cache hit:', Boolean(cached), '| stanzaId:', ctx?.stanzaId, '| cache size:', voCache.size);

        let { inner } = unwrapMessage(quotedMessage);
        log('🔍 quoted keys:', Object.keys(quotedMessage), '→', Object.keys(inner || {}));

        if (cached) {
            const mediaMessage =
                cached.type === 'image' ? { image: cached.buffer, caption: `${t('image_revealed')}\n\n*${t('powered_by')}*` }
                : cached.type === 'video' ? { video: cached.buffer, caption: `${t('video_revealed')}\n\n*${t('powered_by')}*` }
                : { audio: cached.buffer, ptt: cached.ptt, mimetype: cached.mimetype || 'audio/ogg; codecs=opus' };

            if (toDm || silent) {
                const ownerJid = getOwnerJid(sock);
                if (!ownerJid) throw new Error('Owner number not found');
                await sock.sendMessage(ownerJid, mediaMessage);
                if (toDm) {
                    let m = buildStyledMessage(styleId, t('title'), [t('sent_owner')]);
                    await sock.sendMessage(chatId, { text: applyFont(m, fontId) }, { quoted: message });
                }
                return;
            }
            await sock.sendMessage(chatId, mediaMessage, { quoted: message });
            return;
        }

        // The quoted copy often has no media key; re-read the original from the store
        if (!hasMedia(inner) && ctx?.stanzaId) {
            try {
                const store = require('../lib/lightweight_store');
                const jidCandidates = Array.from(new Set([chatId, message?.key?.remoteJid].filter(Boolean)));
                let orig = null;
                for (const jid of jidCandidates) {
                    orig = await store.loadMessage(jid, ctx.stanzaId);
                    if (orig?.message) break;
                }
                if (orig?.message) ({ inner } = unwrapMessage(orig.message));
                log('🗂️ store fallback found:', Boolean(orig?.message), '| jids:', jidCandidates);
            } catch (e) {
                log('🗂️ store fallback error:', e.message);
            }
        }

        if (!hasMedia(inner)) {
            return await sock.sendMessage(chatId, { text: t('no_media') }, { quoted: message });
        }

        // ---- DOWNLOAD ----
        if (!silent) {
            await sock.sendMessage(chatId, { text: '⏳ ' + t('processing') }, { quoted: message });
        }

        let mediaMessage = null;

        if (inner.imageMessage) {
            const buffer = await streamToBuffer(await downloadContentFromMessage(inner.imageMessage, 'image'));
            mediaMessage = { image: buffer, caption: `${t('image_revealed')}\n\n*${t('powered_by')}*` };
        } else if (inner.videoMessage) {
            const buffer = await streamToBuffer(await downloadContentFromMessage(inner.videoMessage, 'video'));
            mediaMessage = { video: buffer, caption: `${t('video_revealed')}\n\n*${t('powered_by')}*` };
        } else if (inner.audioMessage) {
            const buffer = await streamToBuffer(await downloadContentFromMessage(inner.audioMessage, 'audio'));
            mediaMessage = {
                audio: buffer,
                ptt: inner.audioMessage.ptt === true,
                mimetype: inner.audioMessage.mimetype || 'audio/ogg; codecs=opus',
            };
        } else {
            let msg = buildStyledMessage(styleId, t('error'), ['❌ ' + t('unsupported')]);
            msg = applyFont(msg, fontId);
            return await sock.sendMessage(chatId, { text: msg }, { quoted: message });
        }

        // ---- SEND ----
        if (toDm || silent) {
            const ownerJid = getOwnerJid(sock);
            if (!ownerJid) throw new Error('Owner number not found');
            await sock.sendMessage(ownerJid, mediaMessage);
            if (toDm) {
                let msg = buildStyledMessage(styleId, t('title'), [t('sent_owner')]);
                msg = applyFont(msg, fontId);
                await sock.sendMessage(chatId, { text: msg }, { quoted: message });
            }
            return;
        }

        await sock.sendMessage(chatId, mediaMessage, { quoted: message });
        let msg = buildStyledMessage(styleId, t('title'), [t('revealed')]);
        msg = applyFont(msg, fontId);
        await sock.sendMessage(chatId, { text: msg }, { quoted: message });
    } catch (error) {
        log('ViewOnce Error:', error.message);
        await sock.sendMessage(chatId, { text: `❌ Error: ${error.message}` }, { quoted: message });
    }
}

module.exports = viewOnceCommand;
module.exports.cacheViewOnce = cacheViewOnce;
