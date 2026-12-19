const fs = require('fs');
const path = require('path');
const {
    SUPPORTED_LANGUAGES,
    isRtlLang,
    getAutoreadText,
    resolveAutoreadSubcommand,
} = require('../language/autoread_lang');

let getCurrentStyle = () => 2;
let getCurrentFont = () => 1;
let applyFont = (text) => text;

try {
    const menuStyleMod = require('./menustyle');
    if (typeof menuStyleMod.getCurrentStyle === 'function') getCurrentStyle = menuStyleMod.getCurrentStyle;
} catch (e) {}

try {
    const menuFontMod = require('./menufont');
    if (typeof menuFontMod.getCurrentFont === 'function') getCurrentFont = menuFontMod.getCurrentFont;
    if (typeof menuFontMod.applyFont === 'function') applyFont = menuFontMod.applyFont;
} catch (e) {}

let langManager = null;
try { langManager = require('../language/manager'); } catch (e) {}

let botSettings = {};
try { botSettings = require('../settings'); } catch (e) {}

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autoread.json');
const RLM = '\u200F';

function normalizeToken(val) {
    return String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function resolveActiveLang(sock = null, message = null) {
    try {
        const rawSender = message?.key?.participant || message?.key?.remoteJid || '';
        const senderDigits = String(rawSender).split('@')[0].split(':')[0];
        if (langManager) {
            if (typeof langManager.getLastSelectedLanguage === 'function') {
                const lastLang = langManager.getLastSelectedLanguage(senderDigits);
                if (lastLang && SUPPORTED_LANGUAGES[String(lastLang).toLowerCase()]) return String(lastLang).toLowerCase();
            }
            if (typeof langManager.getUserLanguage === 'function' && senderDigits) {
                const userLang = langManager.getUserLanguage(senderDigits);
                if (userLang && SUPPORTED_LANGUAGES[String(userLang).toLowerCase()]) return String(userLang).toLowerCase();
            }
        }
    } catch (e) {}
    const fallback = String(sock?.slotMeta?.language || botSettings?.botLanguage || process.env.BOT_LANGUAGE || 'en').toLowerCase();
    return SUPPORTED_LANGUAGES[fallback] ? fallback : 'en';
}

function isCommandAllowedForLang(message, langCode) {
    const rawText = String(
        message?.message?.conversation ||
        message?.message?.extendedTextMessage?.text ||
        message?.message?.imageMessage?.caption ||
        message?.message?.videoMessage?.caption ||
        ''
    ).trim();
    const firstPart = rawText.split(/\s+/)[0] || '';
    const withoutPrefix = firstPart.replace(/^[./!#]+/, '');
    if (!withoutPrefix) return true;
    const n = normalizeToken(withoutPrefix);
    const active = String(langCode || 'en').toLowerCase();
    const expectedCmd = getAutoreadText(active, 'cmdName');
    return Boolean(expectedCmd && n === normalizeToken(expectedCmd)) || (n === 'autoread' && (active === 'en' || active === 'pcm'));
}

const DEFAULT_CONFIG = {
    enabled: false,
    style: 'viewed',
    markViewed: true,
    voiceNoteReadType: 'played',
    allChats: true,
    groups: true,
    dms: true,
    mode: 'all',
    filterType: 'include',
    includeMode: true,
    numberList: [],
    includeNumbers: [],
    excludeNumbers: [],
};

let activeUserId = process.env.USER_ID || null;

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

function normalizeDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

function cleanNumberArray(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((n) => normalizeDigits(n)).filter((n) => n.length >= 7)));
}

function normalizeVoiceNoteReadType(raw = {}) {
    const candidate = raw.voiceNoteReadType ?? raw.voiceNoteMode ?? raw.autoreadVoiceNoteMode ?? raw.pttReadType ?? '';
    const normalized = String(candidate || '').toLowerCase().trim();
    if (['unplayed', 'not_played', 'notplayed', 'unread_ptt'].includes(normalized) || raw.markVoiceNotePlayed === false) {
        return 'unplayed';
    }
    return 'played';
}

function normalizeAutoreadConfig(raw = {}) {
    const filterType = raw.filterType === 'exclude' ? 'exclude' : raw.filterType === 'include' ? 'include' : typeof raw.includeMode === 'boolean' ? (raw.includeMode ? 'include' : 'exclude') : 'include';
    const legacyList = cleanNumberArray(raw.numberList);
    const rawInclude = cleanNumberArray(raw.includeNumbers);
    const rawExclude = cleanNumberArray(raw.excludeNumbers);
    const includeNumbers = rawInclude.length > 0 || Array.isArray(raw.includeNumbers) ? rawInclude : (filterType === 'include' ? legacyList : []);
    const excludeNumbers = rawExclude.length > 0 || Array.isArray(raw.excludeNumbers) ? rawExclude : (filterType === 'exclude' ? legacyList : []);
    const style = raw.style === 'blue_tick_only' || raw.markViewed === false ? 'blue_tick_only' : 'viewed';
    const voiceNoteReadType = normalizeVoiceNoteReadType(raw);

    let allChats = typeof raw.allChats === 'boolean' ? raw.allChats : true;
    let groups = typeof raw.groups === 'boolean' ? raw.groups : true;
    let dms = typeof raw.dms === 'boolean' ? raw.dms : true;

    if (typeof raw.allChats !== 'boolean' && raw.mode) {
        if (raw.mode === 'groups') { allChats = false; groups = true; dms = false; }
        else if (raw.mode === 'dms') { allChats = false; groups = false; dms = true; }
        else { allChats = true; groups = true; dms = true; }
    }

    const mode = !allChats && groups && !dms ? 'groups' : !allChats && !groups && dms ? 'dms' : 'all';

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        style,
        markViewed: style === 'viewed',
        voiceNoteReadType,
        allChats,
        groups,
        dms,
        mode,
        filterType,
        includeMode: filterType === 'include',
        numberList: filterType === 'include' ? includeNumbers : excludeNumbers,
        includeNumbers,
        excludeNumbers,
    };
}

function readAutoreadConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) return normalizeAutoreadConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutoreadEnabled() {
    return Boolean(readAutoreadConfig().enabled);
}

async function resolveTargetUserId(userIdOverride = null) {
    if (userIdOverride) { activeUserId = userIdOverride; return userIdOverride; }
    if (process.env.USER_ID) { activeUserId = process.env.USER_ID; return process.env.USER_ID; }
    if (activeUserId) return activeUserId;
    if (langManager && typeof langManager.resolveTargetUserId === 'function') {
        const found = await langManager.resolveTargetUserId().catch(() => null);
        if (found) { activeUserId = found; return found; }
    }
    return null;
}

async function pushAutoreadToSupabase(normalized, userIdOverride = null) {
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(userIdOverride);
    if (!supabaseUrl || !supabaseKey || !userId) return;
    try {
        const getRes = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existingControls = rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object' ? rows[0].bot_controls : {};
        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
            body: JSON.stringify({
                bot_controls: {
                    ...existingControls,
                    autoread: normalized.enabled,
                    autoreadStyle: normalized.style,
                    autoreadVoiceNoteMode: normalized.voiceNoteReadType,
                    autoreadConfig: normalized,
                },
            }),
        });
    } catch (e) { console.error('autoread push error:', e.message); }
}

function writeConfigDiskOnly(normalized) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function saveAutoreadConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutoreadConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    pushAutoreadToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 5000;

async function syncAutoreadFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutoreadConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) return localCfg;
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) return localCfg;

    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        const remoteAr = remoteControls?.autoreadConfig;
        if (remoteAr && typeof remoteAr === 'object') {
            const normalizedRemote = normalizeAutoreadConfig({
                ...remoteAr,
                enabled: typeof remoteAr.enabled === 'boolean' ? remoteAr.enabled : Boolean(remoteControls?.autoread),
                style: remoteAr.style || remoteControls?.autoreadStyle || 'viewed',
                voiceNoteReadType: remoteAr.voiceNoteReadType ?? remoteAr.voiceNoteMode ?? remoteControls?.autoreadVoiceNoteMode ?? 'played',
            });
            if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) writeConfigDiskOnly(normalizedRemote);
            return normalizedRemote;
        }
    } catch (e) { console.error('autoread sync error:', e.message); }
    return localCfg;
}

function applyRtlDirection(text, rtl = false) {
    if (!rtl || !text) return text;
    return String(text).split('\n').map((line) => (line.trim() ? `${RLM}${line}` : line)).join('\n');
}

function buildStyledMessage(sections, styleOverride = null, fontOverride = null, langCode = 'en') {
    const styleId = Number(styleOverride || getCurrentStyle() || 2);
    const rtl = isRtlLang(langCode);
    let fullMessage = '';
    for (const section of sections) {
        const safeLines = (section.lines || []).map((line) => String(line || '').trim());
        fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
        for (const line of safeLines) fullMessage += `▤ ${line}\n`;
        fullMessage += `◈──────────────────────◈\n\n`;
    }
    fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage.split(/(https?:\/\/\S+)/g).map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId))).join('');
    } catch (e) {}
    return applyRtlDirection(fullMessage, rtl);
}

function formatAlreadyCard(title, statusLine, tipLine, langCode = 'en') {
    return buildStyledMessage([{ title: `⚠️ ${title}`, lines: [statusLine, '', `💡 ${tipLine}`] }], null, null, langCode);
}

function formatUsageCard(title, detailLine, syntaxLine, langCode = 'en') {
    return buildStyledMessage([{ title: `✕ ${title}`, lines: [detailLine, `• ${syntaxLine}`] }], null, null, langCode);
}

function formatBoolWithSign(isOn, langCode = 'en') {
    const sign = isOn ? getAutoreadText(langCode, 'onSign') : getAutoreadText(langCode, 'offSign');
    const word = isOn ? getAutoreadText(langCode, 'on') : getAutoreadText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutoreadText(langCode, 'cmdName');
    return {
        title: getAutoreadText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${getAutoreadText(langCode, 'cmdOn')}`,
            `• .${cmd} ${getAutoreadText(langCode, 'cmdOff')}`,
            `• .${cmd} ${getAutoreadText(langCode, 'cmdBluetick')}`,
            `• .${cmd} ${getAutoreadText(langCode, 'cmdViewed')}`,
            `• .${cmd} ${getAutoreadText(langCode, 'cmdStatus')}`,
        ],
    };
}

function formatCompactNums(nums, langCode = 'en') {
    if (!Array.isArray(nums) || nums.length === 0) return getAutoreadText(langCode, 'none');
    return nums.map((n) => `+${n}`).join(', ');
}

function formatStatusCard(config, includeCommands = false, langCode = 'en', clearedTarget = null) {
    const cfg = normalizeAutoreadConfig(config);
    const lines = [
        `⚡ ${getAutoreadText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `👁️ ${getAutoreadText(langCode, 'style')}: ${cfg.style === 'blue_tick_only' ? getAutoreadText(langCode, 'blueTick') : getAutoreadText(langCode, 'viewed')}`,
        `➕ ${getAutoreadText(langCode, 'inc')}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutoreadText(langCode, 'exc')}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`,
    ];
    if (clearedTarget) lines.push(`🗑️ Cleared: ${clearedTarget} (0)`);
    const sections = [{ title: getAutoreadText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutoreadConfig(config);
    const sections = [];
    if (target === 'include' || target === 'both') {
        sections.push({ title: `INCLUDE (${cfg.includeNumbers.length})`, lines: cfg.includeNumbers.map((n) => `+${n}`) });
    }
    if (target === 'exclude' || target === 'both') {
        sections.push({ title: `EXCLUDE (${cfg.excludeNumbers.length})`, lines: cfg.excludeNumbers.map((n) => `+${n}`) });
    }
    return buildStyledMessage(sections, null, null, langCode);
}

async function extractSenderNumber(sock, msg, remoteJid) {
    const candidates = [msg?.key?.participantAlt, msg?.key?.remoteJidAlt, msg?.key?.participant, remoteJid].filter(Boolean);
    for (const jid of candidates) {
        const str = String(jid);
        if (str.endsWith('@s.whatsapp.net')) {
            const digits = normalizeDigits(str.split('@')[0].split(':')[0]);
            if (digits.length >= 7) return digits;
        }
    }
    return normalizeDigits(String(candidates[0] || '').split('@')[0].split(':')[0]);
}

function matchesChatTarget(remoteJid, cfg) {
    if (cfg.allChats || (cfg.groups && cfg.dms)) return true;
    const isGroup = String(remoteJid || '').endsWith('@g.us');
    return isGroup ? Boolean(cfg.groups) : Boolean(cfg.dms);
}

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') {
        return !cfg.includeNumbers.length || cfg.includeNumbers.some((entry) => entry === senderNumber || senderNumber.endsWith(entry));
    }
    return !cfg.excludeNumbers.length || !cfg.excludeNumbers.some((entry) => entry === senderNumber || senderNumber.endsWith(entry));
}

function isVoiceNoteMessage(msg) {
    const audio = msg?.message?.audioMessage || msg?.message?.ephemeralMessage?.message?.audioMessage || null;
    return Boolean(audio && audio.ptt);
}

async function sendPlayedReceiptIfVoiceNote(sock, msg, remoteJid, cfg) {
    if (cfg.voiceNoteReadType !== 'played' || !isVoiceNoteMessage(msg)) return;
    const participant = msg.key?.participant || undefined;
    const msgId = msg.key?.id;
    if (!msgId) return;
    try {
        if (typeof sock.sendReadReceipt === 'function') await sock.sendReadReceipt(remoteJid, participant, [msgId], 'played');
        else if (typeof sock.sendReceipt === 'function') await sock.sendReceipt(remoteJid, participant, [msgId], 'played');
    } catch (e) {}
}

async function handleAutoreadMessage(sock, msg, overrideConfig = null) {
    try {
        if (!sock || !msg?.key || msg.key.fromMe) return false;
        const remoteJid = msg.key.remoteJid || '';
        if (!remoteJid || remoteJid === 'status@broadcast') return false;

        const cfg = overrideConfig ? normalizeAutoreadConfig(overrideConfig) : await syncAutoreadFromSupabaseIfAvailable(sock, false);
        if (!cfg.enabled) return false;

        if (!remoteJid.endsWith('@newsletter')) {
            if (!matchesChatTarget(remoteJid, cfg)) return false;
            const senderNumber = await extractSenderNumber(sock, msg, remoteJid);
            if (!matchesFilter(senderNumber, cfg)) return false;
        }

        if (typeof sock.sendReceipt === 'function') {
            await sock.sendReceipt(remoteJid, msg.key.participant || undefined, [msg.key.id], 'read');
        } else if (typeof sock.readMessages === 'function') {
            await sock.readMessages([msg.key]);
        } else {
            return false;
        }

        await sendPlayedReceiptIfVoiceNote(sock, msg, remoteJid, cfg);

        if (cfg.style === 'blue_tick_only' && typeof sock.chatModify === 'function') {
            const ts = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? Math.floor(Date.now() / 1000));
            const cleanKey = { remoteJid, fromMe: false, id: msg.key.id, ...(msg.key.participant ? { participant: msg.key.participant } : {}) };
            setTimeout(async () => {
                try { await sock.chatModify({ markRead: false, lastMessages: [{ key: cleanKey, messageTimestamp: ts }] }, remoteJid); } catch (e) {}
            }, 1500);
        }
        return true;
    } catch (e) {
        return false;
    }
}

async function handleAutoread(sock, message, overrideConfig = null) {
    return handleAutoreadMessage(sock, message, overrideConfig);
}

const parseNumberTokens = (rawArgs) => cleanNumberArray(rawArgs.join(',').split(','));
const resolveListTarget = (token, langCode = 'en') => {
    const resolved = resolveAutoreadSubcommand(token, langCode);
    if (['+inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
};

async function autoreadCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    const langCode = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, langCode)) return;

    const current = await syncAutoreadFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutoreadSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutoreadSubcommand(effectiveArgs[1], langCode);
    const restArgs = effectiveArgs.slice(1);
    const cmd = getAutoreadText(langCode, 'cmdName');

    if (!first) return sock.sendMessage(chatId, { text: formatStatusCard(current, true, langCode) }, { quoted: message });
    if (first === 'status') return sock.sendMessage(chatId, { text: formatStatusCard(current, false, langCode) }, { quoted: message });
    if (first === 'on' || first === 'enable') {
        const updated = saveAutoreadConfig({ ...current, enabled: true }, uid);
        return sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
    }
    if (first === 'off' || first === 'disable') {
        const updated = saveAutoreadConfig({ ...current, enabled: false }, uid);
        return sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
    }
    if (first === 'bluetick' || first === 'blue_tick_only' || first === 'unread') {
        const updated = saveAutoreadConfig({ ...current, enabled: true, style: 'blue_tick_only', markViewed: false }, uid);
        return sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
    }
    if (first === 'viewed' || first === 'markviewed' || first === 'read') {
        const updated = saveAutoreadConfig({ ...current, enabled: true, style: 'viewed', markViewed: true }, uid);
        return sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
    }
    if (first === 'remove' || first === 'del' || first === 'delete') {
        const target = resolveListTarget(second, langCode) || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(target ? effectiveArgs.slice(2) : restArgs);
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const rem = new Set(nums);
        const updated = saveAutoreadConfig({ ...current, [listKey]: (current[listKey] || []).filter((n) => !rem.has(n)) }, uid);
        return sock.sendMessage(chatId, { text: formatNumberListCard(updated, target, langCode) }, { quoted: message });
    }
    if (first === 'clear') {
        const target = resolveListTarget(second, langCode) || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        if (!(current[listKey] || []).length) {
            return sock.sendMessage(chatId, { text: formatAlreadyCard(getAutoreadText(langCode, 'alreadyEmptyTitle'), getAutoreadText(langCode, 'listEmptyTip'), `.${cmd} status`, langCode) }, { quoted: message });
        }
        const updated = saveAutoreadConfig({ ...current, [listKey]: [] }, uid);
        return sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode, target) }, { quoted: message });
    }
    return sock.sendMessage(chatId, { text: buildStyledMessage([getCommandListSection(langCode)], null, null, langCode) }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutoreadConfig,
    readAutoreadConfig,
    isAutoreadEnabled,
    saveAutoreadConfig,
    buildStyledMessage,
    formatStatusCard,
    formatNumberListCard,
    handleAutoreadMessage,
    handleAutoread,
    autoreadCommand,
};
