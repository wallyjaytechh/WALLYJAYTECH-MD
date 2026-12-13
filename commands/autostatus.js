const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');

let getCurrentStyle = () => 2;
let getCurrentFont = () => 1;
let applyFont = (text) => text;

try {
    const menuStyleMod = require('./menustyle');
    if (typeof menuStyleMod.getCurrentStyle === 'function') {
        getCurrentStyle = menuStyleMod.getCurrentStyle;
    }
} catch (e) {}

try {
    const menuFontMod = require('./menufont');
    if (typeof menuFontMod.getCurrentFont === 'function') {
        getCurrentFont = menuFontMod.getCurrentFont;
    }
    if (typeof menuFontMod.applyFont === 'function') {
        applyFont = menuFontMod.applyFont;
    }
} catch (e) {}

let langManager = null;
try {
    langManager = require('../language/manager');
} catch (e) {}

let botSettings = {};
try {
    botSettings = require('../settings');
} catch (e) {}

const configPath = path.join(__dirname, '../data/autostatus.json');
const RTL_LANGUAGES = new Set(['ar', 'ur']);
const RLM = '\u200F';
const DEFAULT_EMOJI = '💚';

let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 3000;

const channelInfo = {
    contextInfo: {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: '120363420618370733@newsletter',
            newsletterName: 'WALLYJAYTECH-MD BOTS',
            serverMessageId: -1
        }
    }
};

const defaultConfig = {
    enabled: false,
    likeOn: false,
    selfOn: false,
    emoji: DEFAULT_EMOJI,
    includeMode: false,
    numberList: []
};

function hasDisallowedTextOrSymbol(str) {
    if (/[A-Za-z0-9\s!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(str)) {
        return true;
    }
    if (/[\u20A0-\u20CF\u2100-\u214F\u2190-\u21FF\u2200-\u22FF\u2500-\u25FF]/.test(str)) {
        return true;
    }
    return false;
}

function parseSingleEmojiStrict(rawVal) {
    const trimmed = String(rawVal ?? '').trim();
    if (!trimmed || hasDisallowedTextOrSymbol(trimmed)) return null;
    if (!/\p{Extended_Pictographic}/u.test(trimmed)) return null;

    let segments = [];
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
        segments = Array.from(segmenter.segment(trimmed), (s) => s.segment);
    } else {
        segments = Array.from(trimmed);
    }

    if (segments.length !== 1) return null;
    if (!/\p{Extended_Pictographic}/u.test(segments[0])) return null;
    return segments[0];
}

function sanitizeEmoji(rawVal) {
    return parseSingleEmojiStrict(rawVal) || DEFAULT_EMOJI;
}

function cleanNumberList(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(
        new Set(
            arr
                .map((n) => String(n || '').replace(/\D/g, ''))
                .filter((n) => n.length >= 7)
        )
    );
}

function normalizeConfig(raw = {}) {
    const enabled = Boolean(raw.enabled);
    const likeOn = enabled ? Boolean(raw.likeOn) : false;
    const selfOn = Boolean(raw.selfOn);
    const emoji = sanitizeEmoji(raw.emoji);
    const includeMode = Boolean(raw.includeMode);
    const numberList = cleanNumberList(raw.numberList);

    return {
        enabled,
        likeOn,
        selfOn,
        emoji,
        includeMode,
        numberList
    };
}

function getSupabaseCredentials() {
    const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    const key = (
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        ''
    ).trim();
    return { url, key };
}

async function resolveTargetUserId(userIdOverride = null) {
    if (userIdOverride) {
        activeUserId = userIdOverride;
        return userIdOverride;
    }
    if (activeSockRef?.slotMeta?.userId) {
        activeUserId = activeSockRef.slotMeta.userId;
        return activeSockRef.slotMeta.userId;
    }
    if (process.env.USER_ID) {
        activeUserId = process.env.USER_ID;
        return process.env.USER_ID;
    }
    if (activeUserId) return activeUserId;
    if (langManager && typeof langManager.resolveTargetUserId === 'function') {
        const found = await langManager.resolveTargetUserId().catch(() => null);
        if (found) {
            activeUserId = found;
            return found;
        }
    }
    return null;
}

function writeConfigDiskOnly(config) {
    try {
        const dataDir = path.dirname(configPath);
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
        const normalized = normalizeConfig(config);
        fs.writeFileSync(configPath, JSON.stringify({ ...normalized, _hash: JSON.stringify(defaultConfig) }, null, 2));
        return normalized;
    } catch (e) {
        console.error('❌ Failed to write config:', e.message);
        return normalizeConfig(config);
    }
}

async function pushAutostatusToSupabase(normalized, userIdOverride = null) {
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(userIdOverride);
    if (!supabaseUrl || !supabaseKey || !userId) return;

    try {
        const getRes = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
        );
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existing =
            rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                ? rows[0].bot_controls
                : {};

        const nextControls = {
            ...existing,
            autostatus: normalized.enabled,
            autostatusLikeOn: normalized.likeOn,
            autostatusSelfOn: normalized.selfOn,
            autostatusEmoji: normalized.emoji,
            autostatusIncludeMode: normalized.includeMode,
            autostatusNumberList: normalized.numberList,
            autostatusConfig: normalized,
        };

        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                apikey: supabaseKey,
                Authorization: `Bearer ${supabaseKey}`,
            },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
    } catch (e) {
        console.error('autostatus push error:', e.message);
    }
}

async function syncAutostatusFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;

    const localCfg = readConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        return localCfg;
    }
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) return localCfg;

    try {
        const res = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
        );
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const controls = rows?.[0]?.bot_controls;
        const remoteCfg = controls?.autostatusConfig;

        if (remoteCfg || typeof controls?.autostatus === 'boolean') {
            const normalizedRemote = normalizeConfig({
                enabled:
                    typeof remoteCfg?.enabled === 'boolean'
                        ? remoteCfg.enabled
                        : Boolean(controls.autostatus),
                likeOn: Boolean(remoteCfg?.likeOn ?? controls.autostatusLikeOn),
                selfOn: Boolean(remoteCfg?.selfOn ?? controls.autostatusSelfOn),
                emoji: remoteCfg?.emoji ?? controls.autostatusEmoji ?? DEFAULT_EMOJI,
                includeMode: Boolean(remoteCfg?.includeMode ?? controls.autostatusIncludeMode),
                numberList: Array.isArray(remoteCfg?.numberList)
                    ? remoteCfg.numberList
                    : controls.autostatusNumberList,
            });

            if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
                writeConfigDiskOnly(normalizedRemote);
            }
            return normalizedRemote;
        }
    } catch (e) {
        console.error('autostatus sync error:', e.message);
    }
    return localCfg;
}

function initConfig() {
    try {
        const dataDir = path.join(__dirname, '../data');
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

        const configHash = JSON.stringify(defaultConfig);

        if (!fs.existsSync(configPath)) {
            fs.writeFileSync(configPath, JSON.stringify({ ...defaultConfig, _hash: configHash }, null, 2));
        }

        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        let needsUpdate = false;

        for (const [key, value] of Object.entries(defaultConfig)) {
            if (config[key] === undefined) {
                config[key] = value;
                needsUpdate = true;
            }
        }
        if (config._hash !== configHash) needsUpdate = true;

        const normalized = normalizeConfig(config);
        if (needsUpdate) {
            fs.writeFileSync(configPath, JSON.stringify({ ...normalized, _hash: configHash }, null, 2));
            console.log('📝 Autostatus config migrated');
        }

        return normalized;
    } catch (error) {
        console.error('❌ Error reading config:', error);
        return { ...defaultConfig };
    }
}

function readConfig() {
    return initConfig();
}

function writeConfig(config, userIdOverride = null) {
    const normalized = writeConfigDiskOnly(config);
    pushAutostatusToSupabase(normalized, userIdOverride).catch(() => {});
    return true;
}

function resolveActiveLang(sock = null, message = null) {
    try {
        const rawSender = message?.key?.participant || message?.key?.remoteJid || '';
        const senderDigits = String(rawSender).split('@')[0].split(':')[0];
        if (langManager) {
            if (typeof langManager.getLastSelectedLanguage === 'function') {
                const lastLang = langManager.getLastSelectedLanguage(senderDigits);
                if (lastLang) return String(lastLang).toLowerCase();
            }
            if (typeof langManager.getUserLanguage === 'function' && senderDigits) {
                const userLang = langManager.getUserLanguage(senderDigits);
                if (userLang) return String(userLang).toLowerCase();
            }
        }
    } catch (e) {}

    return String(
        sock?.slotMeta?.language ||
        botSettings?.botLanguage ||
        process.env.BOT_LANGUAGE ||
        'en'
    ).toLowerCase();
}

function isRtlLang(langCode) {
    const base = String(langCode || 'en').trim().toLowerCase().split('-')[0];
    return RTL_LANGUAGES.has(base);
}

function applyRtlDirection(text, rtl = false) {
    if (!rtl || !text) return text;
    return String(text)
        .split('\n')
        .map((line) => (line.trim() ? `${RLM}${line}` : line))
        .join('\n');
}

function buildStyledMessage(sections, styleOverride = null, fontOverride = null, langCode = 'en') {
    const styleId = Number(styleOverride || getCurrentStyle() || 2);
    const rtl = isRtlLang(langCode);
    let fullMessage = '';

    for (const section of sections) {
        const safeLines = (section.lines || []).map((line) => String(line || '').trim());
        if (styleId === 1) {
            fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
            for (const line of safeLines) fullMessage += `├◇ ${line}\n`;
            fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
        } else if (styleId === 2) {
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
            fullMessage += `◈──────────────────────◈\n\n`;
        } else if (styleId === 3) {
            fullMessage += `╔══════════════════╗\n║ *${section.title}*\n║ ══════════════════\n`;
            for (const line of safeLines) fullMessage += `║ ${line}\n`;
            fullMessage += `╚══════════════════╝\n\n`;
        } else if (styleId === 4) {
            fullMessage += `╭──〔 *${section.title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
            for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
            fullMessage += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n`;
        } else if (styleId === 5) {
            fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
            for (const line of safeLines) fullMessage += `┊ ${line}\n`;
            fullMessage += `╰──────·••─────•────●○\n\n`;
        } else if (styleId === 6) {
            fullMessage += `╭──〈 *${section.title}* 〉──💕⃝🕊️\n`;
            for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
            fullMessage += `╰────────────────✌︎㋡\n\n`;
        } else if (styleId === 7) {
            fullMessage += `╔══════════════════❥❥❥\n✧  *${section.title}*\n╚══════════════════❥❥❥\n`;
            for (const line of safeLines) fullMessage += `✧  ${line}\n`;
            fullMessage += `\n`;
        } else {
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
            fullMessage += `◈──────────────────────◈\n\n`;
        }
    }

    if (styleId === 1) fullMessage += `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    else if (styleId === 2 || !styleId) fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
    else if (styleId === 3) fullMessage += `╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
    else if (styleId === 4) fullMessage += `╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
    else if (styleId === 5) fullMessage += `╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
    else if (styleId === 6) fullMessage += `╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
    else if (styleId === 7) fullMessage += `╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
    else fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;

    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage
            .split(/(https?:\/\/\S+)/g)
            .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
            .join('');
    } catch (e) {}

    return applyRtlDirection(fullMessage, rtl);
}

function formatStatusCard(config, includeCommands = false, langCode = 'en') {
    const cfg = normalizeConfig(config);
    const filterLabel =
        cfg.numberList.length > 0
            ? cfg.includeMode
                ? `Include (${cfg.numberList.length})`
                : `Exclude (${cfg.numberList.length})`
            : 'All Numbers';

    const lines = [
        `⚡ Status: ${cfg.enabled ? '✅ ON' : '❌ OFF'}`,
        `${cfg.emoji} Likes: ${cfg.likeOn ? '✅ ON' : '❌ OFF'}`,
        `🎯 Reaction Emoji: ${cfg.emoji}`,
        `👤 Self-View: ${cfg.selfOn ? '✅ ON' : '❌ OFF'}`,
        `📋 Filter: ${filterLabel}`,
        `🔢 Numbers: ${cfg.numberList.length ? cfg.numberList.map((n) => `+${n}`).join(', ') : 'None'}`,
    ];

    const sections = [{ title: 'AUTO-STATUS SETTINGS', lines }];
    if (includeCommands) {
        sections.push({
            title: 'AUTO-STATUS COMMANDS',
            lines: [
                '• .autostatus on',
                '• .autostatus off',
                '• .autostatus autostatuslike on|off',
                '• .autostatus reaction <single emoji>',
                '• .autostatus reaction reset',
                '• .autostatus self on|off',
                '• .autostatus include add <numbers>',
                '• .autostatus include remove <numbers>',
                '• .autostatus exclude add <numbers>',
                '• .autostatus exclude remove <numbers>',
                '• .autostatus includelist / excludelist',
                '• .autostatus includeclear / excludeclear',
            ],
        });
    }

    return buildStyledMessage(sections, null, null, langCode);
}

function extractPhoneNumber(jid) {
    if (!jid) return null;
    if (jid.endsWith('@lid')) return null;
    let phone = jid.split('@')[0];
    if (phone.includes(':')) phone = phone.split(':')[0];
    phone = phone.replace(/[^0-9]/g, '');
    return phone.length > 0 ? phone : null;
}

function isNumberInList(message) {
    const config = readConfig();
    if (!config.numberList || config.numberList.length === 0) return null;

    const isStatus = message.key.remoteJid === 'status@broadcast';
    let phone = null;

    if (isStatus) {
        const participant = message.key.participant;
        if (!participant) return null;

        if (participant.endsWith('@lid')) {
            if (message.key.remoteJidAlt?.includes('@s.whatsapp.net')) {
                phone = extractPhoneNumber(message.key.remoteJidAlt);
            }
        } else {
            phone = extractPhoneNumber(participant);
        }
    } else {
        const chatId = message.key.remoteJid;
        const isGroup = chatId.endsWith('@g.us');
        let senderJid = isGroup ? (message.key.participant || message.participant) : chatId;
        if (!senderJid) return null;

        if (senderJid.endsWith('@lid')) {
            if (message.key.remoteJidAlt?.includes('@s.whatsapp.net')) {
                phone = extractPhoneNumber(message.key.remoteJidAlt);
            } else if (message.key.participantAlt?.includes('@s.whatsapp.net')) {
                phone = extractPhoneNumber(message.key.participantAlt);
            }
        } else {
            phone = extractPhoneNumber(senderJid);
        }
    }

    if (!phone || phone.length < 7) return null;

    const found = config.numberList.some((num) => {
        const normalizedNum = num.replace(/[^0-9]/g, '');
        return phone === normalizedNum || phone.endsWith(normalizedNum) || normalizedNum.endsWith(phone);
    });

    return config.includeMode ? found : !found;
}

function shouldViewStatus(message, botJid) {
    try {
        const config = readConfig();
        if (!config.enabled) return false;
        if (!message.key || message.key.remoteJid !== 'status@broadcast') return false;

        const participant = message.key.participant || '';
        const participantNumber = participant.split('@')[0];
        const botNumber = botJid ? botJid.split('@')[0] : null;

        const isSelf =
            message.key.fromMe === true ||
            (botNumber && participantNumber === botNumber);

        if (isSelf && !config.selfOn) return false;

        if (!isSelf) {
            const listResult = isNumberInList(message);
            if (listResult !== null && !listResult) return false;
        }

        return true;
    } catch (e) {
        return false;
    }
}

async function isAutoStatusEnabled() {
    return readConfig().enabled;
}

async function isStatusLikeEnabled() {
    const cfg = readConfig();
    return Boolean(cfg.enabled && cfg.likeOn);
}

async function likeStatus(sock, msgKey) {
    try {
        const config = readConfig();
        if (!config.enabled || !config.likeOn) return;

        const participant = msgKey.participant || msgKey.remoteJid;
        if (!participant) return;

        const reactionEmoji = sanitizeEmoji(config.emoji);
        const myJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';

        await sock.relayMessage('status@broadcast', {
            reactionMessage: {
                key: {
                    remoteJid: 'status@broadcast',
                    id: msgKey.id,
                    participant: participant,
                    fromMe: false
                },
                text: reactionEmoji
            }
        }, {
            messageId: msgKey.id,
            statusJidList: [participant, myJid]
        });

        console.log(`${reactionEmoji} Liked: ${msgKey.id}`);
    } catch (error) {
        console.error('❌ Like error:', error.message);
    }
}

async function handleStatusUpdate(sock, status) {
    try {
        if (sock) activeSockRef = sock;
        if (!status.messages || status.messages.length === 0) return;

        const msg = status.messages[0];
        const config = await syncAutostatusFromSupabaseIfAvailable(sock, true);
        const botJid = sock.user?.id ? sock.user.id.split(':')[0] + '@s.whatsapp.net' : null;

        if (!shouldViewStatus(msg, botJid)) return;

        try {
            await sock.readMessages([msg.key]);
            console.log('✅ Viewed:', msg.key.id);

            try {
                await sock.sendReceipt({
                    key: {
                        remoteJid: 'status@broadcast',
                        id: msg.key.id,
                        participant: msg.key.participant
                    },
                    receipt: {
                        userJid: sock.user.id,
                        readTimestamp: Date.now()
                    }
                });
            } catch (receiptErr) {}

            if (config.likeOn) {
                await likeStatus(sock, msg.key);
            }
        } catch (err) {
            if (err.message?.includes('rate-overlimit')) {
                await new Promise((r) => setTimeout(r, 2000));
                await sock.readMessages([msg.key]);
            } else {
                console.error('❌ View error:', err.message);
            }
        }
    } catch (e) {
        console.error('❌ Status error:', e.message);
    }
}

async function handleBulkStatusUpdate(sock, statusMessages) {
    try {
        if (sock) activeSockRef = sock;
        const config = await syncAutostatusFromSupabaseIfAvailable(sock, true);
        if (!config.enabled) return;

        const botJid = sock.user?.id ? sock.user.id.split(':')[0] + '@s.whatsapp.net' : null;

        for (const msg of statusMessages) {
            if (!shouldViewStatus(msg, botJid)) continue;

            try {
                await sock.readMessages([msg.key]);
                console.log('✅ Viewed:', msg.key.id);

                try {
                    await sock.sendReceipt({
                        key: {
                            remoteJid: 'status@broadcast',
                            id: msg.key.id,
                            participant: msg.key.participant
                        },
                        receipt: {
                            userJid: sock.user.id,
                            readTimestamp: Date.now()
                        }
                    });
                } catch (e) {}

                if (config.likeOn) {
                    await likeStatus(sock, msg.key);
                }
            } catch (err) {
                if (err.message?.includes('rate-overlimit')) {
                    await new Promise((r) => setTimeout(r, 2000));
                }
            }
        }
    } catch (e) {
        console.error('❌ Bulk status error:', e.message);
    }
}

async function autoStatusCommand(sock, chatId, message, args) {
    try {
        if (sock) activeSockRef = sock;
        const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
        if (langManager && typeof langManager.syncFromSupabase === 'function') {
            await langManager.syncFromSupabase(uid).catch(() => {});
        }
        const langCode = resolveActiveLang(sock, message);

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = message.key.fromMe || await isOwnerOrSudo(senderId, sock, chatId);
        if (!isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: buildStyledMessage(
                        [{ title: 'ACCESS DENIED', lines: ['This command is only available for the owner.'] }],
                        null,
                        null,
                        langCode
                    ),
                    ...channelInfo
                },
                { quoted: message }
            );
            return;
        }

        const config = await syncAutostatusFromSupabaseIfAvailable(sock, true);

        if (!args || args.length === 0) {
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(config, true, langCode), ...channelInfo },
                { quoted: message }
            );
            return;
        }

        const cmd = String(args[0] || '').toLowerCase();

        if (cmd === 'on') {
            if (config.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [{ title: 'ALREADY ENABLED', lines: ['Auto-Status Viewer is already ON.', 'Use .autostatus off to disable.'] }],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }
            const next = { ...config, enabled: true };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else if (cmd === 'off') {
            if (!config.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [{ title: 'ALREADY DISABLED', lines: ['Auto-Status Viewer is already OFF.', 'Use .autostatus on to enable.'] }],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }
            const next = { ...config, enabled: false, likeOn: false };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else if (cmd === 'autostatuslike') {
            const likeState = String(args[1] || '').toLowerCase();
            if (!['on', 'off'].includes(likeState)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [{ title: 'INVALID USAGE', lines: ['Use .autostatus autostatuslike on|off'] }],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }
            if (likeState === 'on' && !config.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [{ title: 'AUTO-STATUS REQUIRED', lines: ['Enable Auto-Status first with .autostatus on before turning Likes ON.'] }],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }
            const next = { ...config, likeOn: likeState === 'on' };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else if (cmd === 'reaction') {
            const rawEmojiArg = args.slice(1).join('').trim();
            if (!rawEmojiArg) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [
                                {
                                    title: 'REACTION EMOJI',
                                    lines: [
                                        `Current Reaction: ${config.emoji} (Default: ${DEFAULT_EMOJI})`,
                                        '• .autostatus reaction <single emoji>',
                                        '• .autostatus reaction reset',
                                    ],
                                },
                            ],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }

            if (['reset', 'clear', 'default'].includes(rawEmojiArg.toLowerCase())) {
                const next = { ...config, emoji: DEFAULT_EMOJI };
                writeConfig(next, uid);
                await sock.sendMessage(
                    chatId,
                    { text: formatStatusCard(next, false, langCode), ...channelInfo },
                    { quoted: message }
                );
                return;
            }

            if (!config.enabled || !config.likeOn) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [
                                {
                                    title: 'LIKES MUST BE ON',
                                    lines: [
                                        'Turn Auto-Status and Likes ON first before setting a custom reaction emoji.',
                                        '• .autostatus on',
                                        '• .autostatus autostatuslike on',
                                    ],
                                },
                            ],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }

            const validSingle = parseSingleEmojiStrict(rawEmojiArg);
            if (!validSingle) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [
                                {
                                    title: 'INVALID EMOJI',
                                    lines: [
                                        'Provide exactly ONE valid emoji (no letters, numbers, symbols, or multiple emojis).',
                                        '• .autostatus reaction 🔥',
                                    ],
                                },
                            ],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }

            const next = { ...config, emoji: validSingle };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else if (cmd === 'self') {
            const selfState = String(args[1] || '').toLowerCase();
            if (!['on', 'off'].includes(selfState)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: buildStyledMessage(
                            [{ title: 'INVALID USAGE', lines: ['Use .autostatus self on|off'] }],
                            null,
                            null,
                            langCode
                        ),
                        ...channelInfo
                    },
                    { quoted: message }
                );
                return;
            }
            const next = { ...config, selfOn: selfState === 'on' };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else if (cmd === 'include' || cmd === 'exclude') {
            const isInc = cmd === 'include';
            const sub = String(args[1] || '').toLowerCase();
            if (sub === 'add') {
                const numbers = cleanNumberList(args.slice(2).join(',').split(','));
                if (!numbers.length) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: buildStyledMessage(
                                [{ title: 'MISSING NUMBER', lines: [`Use .autostatus ${cmd} add 2348012345678`] }],
                                null,
                                null,
                                langCode
                            ),
                            ...channelInfo
                        },
                        { quoted: message }
                    );
                    return;
                }
                const next = {
                    ...config,
                    includeMode: isInc,
                    numberList: cleanNumberList([...config.numberList, ...numbers]),
                };
                writeConfig(next, uid);
                await sock.sendMessage(
                    chatId,
                    { text: formatStatusCard(next, false, langCode), ...channelInfo },
                    { quoted: message }
                );
            } else if (sub === 'remove') {
                const numbers = cleanNumberList(args.slice(2).join(',').split(','));
                if (!numbers.length) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: buildStyledMessage(
                                [{ title: 'MISSING NUMBER', lines: [`Use .autostatus ${cmd} remove 2348012345678`] }],
                                null,
                                null,
                                langCode
                            ),
                            ...channelInfo
                        },
                        { quoted: message }
                    );
                    return;
                }
                const removeSet = new Set(numbers);
                const next = {
                    ...config,
                    includeMode: isInc,
                    numberList: config.numberList.filter((n) => !removeSet.has(n)),
                };
                writeConfig(next, uid);
                await sock.sendMessage(
                    chatId,
                    { text: formatStatusCard(next, false, langCode), ...channelInfo },
                    { quoted: message }
                );
            } else {
                const next = { ...config, includeMode: isInc };
                writeConfig(next, uid);
                await sock.sendMessage(
                    chatId,
                    { text: formatStatusCard(next, false, langCode), ...channelInfo },
                    { quoted: message }
                );
            }
        } else if (cmd === 'includelist' || cmd === 'excludelist') {
            const title = cmd === 'includelist' ? 'INCLUDE LIST' : 'EXCLUDE LIST';
            const lines = config.numberList.length
                ? config.numberList.map((n, i) => `${i + 1}. +${n}`)
                : ['No numbers configured.'];
            await sock.sendMessage(
                chatId,
                {
                    text: buildStyledMessage([{ title, lines }], null, null, langCode),
                    ...channelInfo
                },
                { quoted: message }
            );
        } else if (cmd === 'includeclear' || cmd === 'excludeclear') {
            const next = { ...config, numberList: [] };
            writeConfig(next, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(next, false, langCode), ...channelInfo },
                { quoted: message }
            );
        } else {
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(config, true, langCode), ...channelInfo },
                { quoted: message }
            );
        }
    } catch (e) {
        console.error('❌ Command error:', e.message);
    }
}

module.exports = {
    handleStatusUpdate,
    handleBulkStatusUpdate,
    autoStatusCommand,
    isAutoStatusEnabled,
    isStatusLikeEnabled,
    buildStyledMessage,
    readConfig,
    writeConfig
};
