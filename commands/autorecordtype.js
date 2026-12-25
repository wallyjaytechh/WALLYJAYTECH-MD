const fs = require('fs');
const path = require('path');
const { SUPPORTED_LANGUAGES, isRtlLang, getAutorecordtypeText, resolveAutorecordtypeSubcommand } = require('../language/autorecordtype_lang');
const infinitePresence = require('../lib/infinitePresence');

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

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecordtype.json');
const TYPING_PATH = path.join(__dirname, '..', 'data', 'autotyping.json');
const RECORD_PATH = path.join(__dirname, '..', 'data', 'autorecord.json');

const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const SWITCH_INTERVAL_MS = 5000;
const SHORT_FIVE_STEP_MS = 2500;
const GROUP_LOCK_CACHE_TTL_MS = 30000;
const REMOTE_SYNC_INTERVAL_MS = 600000;
const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

const activeAlternatingSessions = new Map();
const groupLockCache = new Map();
let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
let lastCountPushAt = 0;
let countPushTimer = null;
let lastRemoteSyncAt = 0;

const DEFAULT_CONFIG = {
    enabled: false,
    mode: 'all',
    duration: DEFAULT_DURATION,
    infinite: false,
    allChats: true,
    groups: true,
    unlockedGroups: true,
    lockedGroups: true,
    dms: true,
    filterType: 'include',
    includeMode: true,
    numberList: [],
    includeNumbers: [],
    excludeNumbers: [],
};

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
    const normalizedInput = normalizeToken(withoutPrefix);
    if (normalizedInput === 'autorecordtype') return true;
    const expectedCmd = getAutorecordtypeText(langCode, 'cmdName');
    return normalizedInput === normalizeToken(expectedCmd);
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

function normalizeDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

function cleanNumberArray(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((n) => normalizeDigits(n)).filter((n) => n.length >= 7)));
}

function normalizeAutorecordtypeConfig(raw = {}) {
    const filterType = raw.filterType === 'exclude' ? 'exclude' : raw.filterType === 'include' ? 'include' : typeof raw.includeMode === 'boolean' ? (raw.includeMode ? 'include' : 'exclude') : 'include';
    const legacyList = cleanNumberArray(raw.numberList);
    const rawInclude = cleanNumberArray(raw.includeNumbers);
    const rawExclude = cleanNumberArray(raw.excludeNumbers);
    const includeNumbers = rawInclude.length > 0 || Array.isArray(raw.includeNumbers) ? rawInclude : (filterType === 'include' ? legacyList : []);
    const excludeNumbers = rawExclude.length > 0 || Array.isArray(raw.excludeNumbers) ? rawExclude : (filterType === 'exclude' ? legacyList : []);

    let allChats = typeof raw.allChats === 'boolean' ? raw.allChats : true;
    let groups = typeof raw.groups === 'boolean' ? raw.groups : true;
    let dms = typeof raw.dms === 'boolean' ? raw.dms : true;
    if (raw.mode === 'groups') {
        allChats = false; groups = true; dms = false;
    } else if (raw.mode === 'dms') {
        allChats = false; groups = false; dms = true;
    } else if (raw.mode === 'all') {
        allChats = true; groups = true; dms = true;
    }

    const unlockedGroups = typeof raw.unlockedGroups === 'boolean'
        ? raw.unlockedGroups
        : typeof raw.openGroups === 'boolean'
            ? raw.openGroups
            : typeof raw.openedGroups === 'boolean'
                ? raw.openedGroups
                : groups;
    const lockedGroups = typeof raw.lockedGroups === 'boolean'
        ? raw.lockedGroups
        : groups;

    if (raw.mode !== 'dms') {
        groups = Boolean(unlockedGroups || lockedGroups);
    }
    const mode = raw.mode === 'dms'
        ? 'dms'
        : !allChats && groups && !dms
            ? 'groups'
            : !allChats && !groups && dms
                ? 'dms'
                : 'all';
    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur) ? parsedDur : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        mode, duration, infinite, allChats, groups, unlockedGroups, lockedGroups, dms, filterType,
        includeMode: filterType === 'include',
        numberList: filterType === 'include' ? includeNumbers : excludeNumbers,
        includeNumbers, excludeNumbers,
    };
}

function readJsonFileNormalized(filePath) {
    try {
        if (fs.existsSync(filePath)) return normalizeAutorecordtypeConfig(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function writeJsonFileDiskOnly(filePath, normalized) {
    try {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function readAutorecordtypeConfig() {
    return readJsonFileNormalized(CONFIG_PATH);
}

function isAutorecordtypeEnabled() {
    return Boolean(readAutorecordtypeConfig().enabled);
}

async function resolveTargetUserId(userIdOverride = null) {
    if (userIdOverride) { activeUserId = userIdOverride; return userIdOverride; }
    if (activeSockRef?.slotMeta?.userId) { activeUserId = activeSockRef.slotMeta.userId; return activeSockRef.slotMeta.userId; }
    if (process.env.USER_ID) { activeUserId = process.env.USER_ID; return process.env.USER_ID; }
    if (activeUserId) return activeUserId;
    if (langManager && typeof langManager.resolveTargetUserId === 'function') {
        const found = await langManager.resolveTargetUserId().catch(() => null);
        if (found) { activeUserId = found; return found; }
    }
    return null;
}

async function pushAutorecordtypeToSupabase(normalized, userIdOverride = null) {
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
        const count = activeAlternatingSessions.size;
        const subEnabled = Boolean(normalized.enabled);
        const subPayload = { ...normalized, enabled: subEnabled, activeSessions: subEnabled ? count : 0 };

        const nextControls = {
            ...existingControls,
            autorecordtype: normalized.enabled, autorecordtypeMode: normalized.mode,
            autorecordtypeUnlockedGroups: normalized.unlockedGroups, autorecordtypeLockedGroups: normalized.lockedGroups,
            autorecordtypeDuration: normalized.duration, autorecordtypeInfinite: normalized.infinite,
            autorecordtypeIncludeMode: normalized.includeMode, autorecordtypeNumberList: normalized.numberList,
            autorecordtypeActiveSessions: count, autorecordtypeConfig: { ...normalized, activeSessions: count },

            autotyping: subEnabled, autotypingMode: normalized.mode,
            autotypingUnlockedGroups: normalized.unlockedGroups, autotypingLockedGroups: normalized.lockedGroups,
            autotypingDuration: normalized.duration, autotypingInfinite: normalized.infinite,
            autotypingIncludeMode: normalized.includeMode, autotypingNumberList: normalized.numberList,
            autotypingActiveSessions: subEnabled ? count : 0, autotypingConfig: subPayload,

            autorecord: subEnabled, autorecordMode: normalized.mode,
            autorecordUnlockedGroups: normalized.unlockedGroups, autorecordLockedGroups: normalized.lockedGroups,
            autorecordDuration: normalized.duration, autorecordInfinite: normalized.infinite,
            autorecordIncludeMode: normalized.includeMode, autorecordNumberList: normalized.numberList,
            autorecordActiveSessions: subEnabled ? count : 0, autorecordConfig: subPayload,
        };

        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
        lastCountPushAt = Date.now();
    } catch (e) { console.error('autorecordtype push error:', e.message); }
}

function syncSessionCountToSupabase(userIdOverride = null) {
    const elapsed = Date.now() - lastCountPushAt;
    if (elapsed >= 30000) {
        return pushAutorecordtypeToSupabase(readAutorecordtypeConfig(), userIdOverride);
    }
    if (!countPushTimer) {
        countPushTimer = setTimeout(() => {
            countPushTimer = null;
            pushAutorecordtypeToSupabase(readAutorecordtypeConfig(), userIdOverride).catch(() => {});
        }, 30000 - elapsed);
    }
    return Promise.resolve();
}

function saveAutorecordtypeConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutorecordtypeConfig(nextConfig);
    const subCfg = {
        ...normalized,
        enabled: Boolean(normalized.enabled),
        duration: normalized.duration,
        infinite: Boolean(normalized.infinite),
    };

    writeJsonFileDiskOnly(CONFIG_PATH, normalized);
    writeJsonFileDiskOnly(TYPING_PATH, subCfg);
    writeJsonFileDiskOnly(RECORD_PATH, subCfg);

    lastRemoteSyncAt = Date.now();
    if (!normalized.enabled) stopAllAlternatingSessions(true, activeSockRef);
    pushAutorecordtypeToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

function extractRemoteSubConfig(controls = {}, prefix) {
    const cfgObj = controls[`${prefix}Config`] && typeof controls[`${prefix}Config`] === 'object'
        ? controls[`${prefix}Config`]
        : {};
    return normalizeAutorecordtypeConfig({
        ...cfgObj,
        enabled: typeof controls[prefix] === 'boolean'
            ? controls[prefix]
            : typeof cfgObj.enabled === 'boolean'
                ? cfgObj.enabled
                : DEFAULT_CONFIG.enabled,
        mode: controls[`${prefix}Mode`] || cfgObj.mode || 'all',
        duration: controls[`${prefix}Duration`] ?? cfgObj.duration ?? DEFAULT_DURATION,
        infinite: typeof controls[`${prefix}Infinite`] === 'boolean'
            ? controls[`${prefix}Infinite`]
            : Boolean(cfgObj.infinite),
        unlockedGroups: typeof controls[`${prefix}UnlockedGroups`] === 'boolean'
            ? controls[`${prefix}UnlockedGroups`]
            : typeof controls[`${prefix}OpenGroups`] === 'boolean'
                ? controls[`${prefix}OpenGroups`]
                : typeof cfgObj.unlockedGroups === 'boolean'
                    ? cfgObj.unlockedGroups
                    : cfgObj.openGroups,
        lockedGroups: typeof controls[`${prefix}LockedGroups`] === 'boolean'
            ? controls[`${prefix}LockedGroups`]
            : cfgObj.lockedGroups,
        includeMode: typeof controls[`${prefix}IncludeMode`] === 'boolean'
            ? controls[`${prefix}IncludeMode`]
            : Boolean(cfgObj.includeMode),
        numberList: Array.isArray(controls[`${prefix}NumberList`])
            ? controls[`${prefix}NumberList`]
            : Array.isArray(cfgObj.numberList)
                ? cfgObj.numberList
                : [],
    });
}

async function syncAutorecordtypeFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutorecordtypeConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
        return localCfg;
    }
    lastRemoteSyncAt = now;
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) {
        if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
        return localCfg;
    }
    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (remoteControls && typeof remoteControls === 'object') {
            const normalizedRemote = extractRemoteSubConfig(remoteControls, 'autorecordtype');
            if (force || JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
                writeJsonFileDiskOnly(CONFIG_PATH, normalizedRemote);
            }
            if (!normalizedRemote.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
            return normalizedRemote;
        }
    } catch (e) { console.error('autorecordtype sync error:', e.message); }
    if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
    return localCfg;
}

async function syncAutorecordtypeNow(sock = null) {
    return syncAutorecordtypeFromSupabaseIfAvailable(sock, true);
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
        if (styleId === 1) {
            if (rtl) {
                fullMessage += `╮──◆「 *${section.title}* 」◆\n┤\n`;
                for (const line of safeLines) fullMessage += `┤◇ ${line}\n`;
                fullMessage += `┤\n╯─┴─★─☆─♪♪─◆\n\n`;
            } else {
                fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
                for (const line of safeLines) fullMessage += `├◇ ${line}\n`;
                fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
            }
        } else if (styleId === 2) {
            if (rtl) {
                fullMessage += `◈──────────────────────◈\n*${section.title}*\n◈──────────────────────◈\n\n`;
                for (const line of safeLines) fullMessage += `▤ ${line}\n`;
                fullMessage += `◈──────────────────────◈\n\n`;
            } else {
                fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
                for (const line of safeLines) fullMessage += `▤ ${line}\n`;
                fullMessage += `◈──────────────────────◈\n\n`;
            }
        } else if (styleId === 3) {
            if (rtl) {
                fullMessage += `╗══════════════════╔\n║ *${section.title}*\n║ ══════════════════\n`;
                for (const line of safeLines) fullMessage += `║ ${line}\n`;
                fullMessage += `╝══════════════════╚\n\n`;
            } else {
                fullMessage += `╔══════════════════╗\n║ *${section.title}*\n║ ══════════════════\n`;
                for (const line of safeLines) fullMessage += `║ ${line}\n`;
                fullMessage += `╚══════════════════╝\n\n`;
            }
        } else if (styleId === 4) {
            if (rtl) {
                fullMessage += `╮──〔 *${section.title}* 〕─┈꧁𓊉\n║     ╮──────────────┈❀\n`;
                for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
                fullMessage += `║     ╯──────────────┈❀\n╯───────────────────┈꧁𓊉\n\n`;
            } else {
                fullMessage += `╭──〔 *${section.title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
                for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
                fullMessage += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n`;
            }
        } else if (styleId === 5) {
            if (rtl) {
                fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╮──────────●●◀\n`;
                for (const line of safeLines) fullMessage += `┊ ${line}\n`;
                fullMessage += `╯──────·••─────•────●○\n\n`;
            } else {
                fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
                for (const line of safeLines) fullMessage += `┊ ${line}\n`;
                fullMessage += `╰──────·••─────•────●○\n\n`;
            }
        } else if (styleId === 6) {
            if (rtl) {
                fullMessage += `╮──〈 *${section.title}* 〉──💕⃝🕊️\n`;
                for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
                fullMessage += `╯────────────────✌︎㋡\n\n`;
            } else {
                fullMessage += `╭──〈 *${section.title}* 〉──💕⃝🕊️\n`;
                for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
                fullMessage += `╰────────────────✌︎㋡\n\n`;
            }
        } else if (styleId === 7) {
            if (rtl) {
                fullMessage += `${RLI}╗══════════════════❥❥❥${PDI}\n✧  *${section.title}*\n${RLI}╝══════════════════❥❥❥${PDI}\n`;
                for (const line of safeLines) fullMessage += `✧  ${line}\n`;
                fullMessage += `\n`;
            } else {
                fullMessage += `╔══════════════════❥❥❥\n✧  *${section.title}*\n╚══════════════════❥❥❥\n`;
                for (const line of safeLines) fullMessage += `✧  ${line}\n`;
                fullMessage += `\n`;
            }
        } else {
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
            fullMessage += `◈──────────────────────◈\n\n`;
        }
    }

    if (styleId === 1) {
        fullMessage += rtl
            ? `╮──◆「 *WALLYJAYTECH-MD* 」◆\n╯───★─☆─♪♪─◆`
            : `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    } else if (styleId === 2 || !styleId) {
        fullMessage += rtl
            ? `◈──────────────────────◈\n*WALLYJAYTECH-MD*\n◈──────────────────────◈`
            : `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
    } else if (styleId === 3) {
        fullMessage += rtl
            ? `╗══════════════════╔\n║ *WALLYJAYTECH-MD*\n╝══════════════════╚`
            : `╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
    } else if (styleId === 4) {
        fullMessage += rtl
            ? `╮─〔 *WALLYJAYTECH-MD* 〕──┈꧁𓊉\n╯─────────────────┈꧁𓊉`
            : `╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
    } else if (styleId === 5) {
        fullMessage += rtl
            ? `╮──────────●●◀\n┊ *WALLYJAYTECH-MD*\n╯──────·••─────•────●○`
            : `╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
    } else if (styleId === 6) {
        fullMessage += rtl
            ? `╮──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╯──────────────✌︎㋡`
            : `╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
    } else if (styleId === 7) {
        fullMessage += rtl
            ? `${RLI}╗══════════════════❥❥❥${PDI}\n✧  *WALLYJAYTECH-MD*\n${RLI}╝══════════════════❥❥❥${PDI}`
            : `╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
    } else fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;

    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage
            .split(/(https?:\/\/\S+)/g)
            .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
            .join('');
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
    const sign = isOn ? getAutorecordtypeText(langCode, 'onSign') : getAutorecordtypeText(langCode, 'offSign');
    const word = isOn ? getAutorecordtypeText(langCode, 'on') : getAutorecordtypeText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutorecordtypeText(langCode, 'cmdName');
    const onCmd = getAutorecordtypeText(langCode, 'cmdOn');
    const offCmd = getAutorecordtypeText(langCode, 'cmdOff');
    const durCmd = getAutorecordtypeText(langCode, 'cmdDuration');
    const infCmd = getAutorecordtypeText(langCode, 'cmdInfinite');
    const allCmd = getAutorecordtypeText(langCode, 'cmdAll');
    const groupsCmd = getAutorecordtypeText(langCode, 'cmdGroups');
    const dmsCmd = getAutorecordtypeText(langCode, 'cmdDms');
    const incCmd = getAutorecordtypeText(langCode, 'cmdInc');
    const excCmd = getAutorecordtypeText(langCode, 'cmdExc');
    const addCmd = getAutorecordtypeText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordtypeText(langCode, 'cmdRemove');
    const clearCmd = getAutorecordtypeText(langCode, 'cmdClear');
    const listCmd = getAutorecordtypeText(langCode, 'cmdList');
    const statusCmd = getAutorecordtypeText(langCode, 'cmdStatus');
    const numsHint = getAutorecordtypeText(langCode, 'numsHint');
    const numHint = getAutorecordtypeText(langCode, 'numHint');

    return {
        title: getAutorecordtypeText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${onCmd}`,
            `• .${cmd} ${offCmd}`,
            `• .${cmd} ${durCmd} 5`,
            `• .${cmd} ${durCmd} 10`,
            `• .${cmd} ${durCmd} 20`,
            `• .${cmd} ${durCmd} 30`,
            `• .${cmd} ${durCmd} ${infCmd}`,
            `• .${cmd} ${allCmd}`,
            `• .${cmd} ${groupsCmd}`,
            `• .${cmd} unlockedgroups`,
            `• .${cmd} lockedgroups`,
            `• .${cmd} ${dmsCmd}`,
            `• .${cmd} +${incCmd} ${numsHint}`,
            `• .${cmd} -${excCmd} ${numsHint}`,
            `• .${cmd} +${addCmd} ${numHint}`,
            `• .${cmd} -${removeCmd} ${numHint}`,
            `• .${cmd} ${clearCmd}`,
            `• .${cmd} ${listCmd} ${incCmd}`,
            `• .${cmd} ${listCmd} ${excCmd}`,
            `• .${cmd} ${statusCmd}`,
        ],
    };
}

function formatCompactNums(nums, langCode = 'en') {
    if (!Array.isArray(nums) || nums.length === 0) return getAutorecordtypeText(langCode, 'none');
    return nums.map((n) => `+${n}`).join(', ');
}

function formatStatusCard(config, includeCommands = false, langCode = 'en', clearedTarget = null) {
    const cfg = normalizeAutorecordtypeConfig(config);
    const durLabel = cfg.infinite ? getAutorecordtypeText(langCode, 'infinite') : `${cfg.duration}s`;
    const filterLabel = cfg.filterType === 'exclude' ? getAutorecordtypeText(langCode, 'exclude') : getAutorecordtypeText(langCode, 'include');
    const clearedLabel = clearedTarget === 'exclude' ? getAutorecordtypeText(langCode, 'exclude') : clearedTarget === 'include' ? getAutorecordtypeText(langCode, 'include') : null;

    const lines = [
        `⚡ ${getAutorecordtypeText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `⏱️ ${getAutorecordtypeText(langCode, 'duration')}: ${durLabel}`,
        `🌐 ${getAutorecordtypeText(langCode, 'allChats')}: ${formatBoolWithSign(cfg.allChats, langCode)}`,
        `👥 ${getAutorecordtypeText(langCode, 'groups')}: ${formatBoolWithSign(cfg.groups, langCode)}`,
        `🔓 Unlocked Groups: ${formatBoolWithSign(cfg.unlockedGroups, langCode)}`,
        `🔒 Locked Groups: ${formatBoolWithSign(cfg.lockedGroups, langCode)}`,
        `💬 ${getAutorecordtypeText(langCode, 'dms')}: ${formatBoolWithSign(cfg.dms, langCode)}`,
        `📋 ${getAutorecordtypeText(langCode, 'filter')}: ${filterLabel}`,
        `🔄 ${getAutorecordtypeText(langCode, 'sessions')}: ${activeAlternatingSessions.size}`,
    ];
    if (clearedLabel) lines.push(`🗑️ Cleared: ${clearedLabel} (0)`);
    lines.push(
        `➕ ${getAutorecordtypeText(langCode, 'inc')}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutorecordtypeText(langCode, 'exc')}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`
    );

    const sections = [{ title: getAutorecordtypeText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutorecordtypeConfig(config);
    const sections = [];
    const incTag = getAutorecordtypeText(langCode, 'inc');
    const excTag = getAutorecordtypeText(langCode, 'exc');
    const noneWord = getAutorecordtypeText(langCode, 'none');

    if (target === 'include' || target === 'both') {
        const incLines = cfg.includeNumbers.length ? cfg.includeNumbers.map((n, idx) => `+ ${incTag} ${idx + 1}: +${n}`) : [`+ ${incTag}: ${noneWord}`];
        sections.push({ title: `+ ${incTag.toUpperCase()} (${cfg.includeNumbers.length})`, lines: incLines });
    }
    if (target === 'exclude' || target === 'both') {
        const excLines = cfg.excludeNumbers.length ? cfg.excludeNumbers.map((n, idx) => `- ${excTag} ${idx + 1}: +${n}`) : [`- ${excTag}: ${noneWord}`];
        sections.push({ title: `- ${excTag.toUpperCase()} (${cfg.excludeNumbers.length})`, lines: excLines });
    }
    return buildStyledMessage(sections, null, null, langCode);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function isGroupLockedChat(sock, chatId) {
    const jid = String(chatId || '').trim();
    if (!jid.endsWith('@g.us')) return false;

    const cached = groupLockCache.get(jid);
    if (cached && Date.now() - cached.fetchedAt < GROUP_LOCK_CACHE_TTL_MS) {
        return cached.locked;
    }

    const activeSock = sock || activeSockRef;
    if (!activeSock || typeof activeSock.groupMetadata !== 'function') {
        return false;
    }

    try {
        const meta = await activeSock.groupMetadata(jid);
        const rawAnnounce = meta?.announce ?? meta?.data?.announce;
        const locked = rawAnnounce === true || rawAnnounce === 1 || String(rawAnnounce).toLowerCase() === 'true';
        groupLockCache.set(jid, { locked, fetchedAt: Date.now() });
        return locked;
    } catch (e) {
        return cached ? cached.locked : false;
    }
}

async function resolveTargetChatJid(sock, chatId, message) {
    const target = String(chatId || '').trim();
    if (!target || target.endsWith('@g.us')) return target;
    if (message?.key?.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) return String(message.key.remoteJidAlt).trim();
    if (target.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(target);
            const digits = normalizeDigits(String(pn || '').split('@')[0].split(':')[0]);
            if (digits.length >= 7) return `${digits}@s.whatsapp.net`;
        } catch (e) {}
    }
    return target;
}

function getPresenceTargets(targetChatId, message) {
    const set = new Set();
    if (targetChatId) set.add(String(targetChatId).trim());
    const rawRemote = message?.key?.remoteJid;
    if (rawRemote && rawRemote !== 'status@broadcast') set.add(String(rawRemote).trim());
    return Array.from(set);
}

async function sendPresenceToTargets(sock, jids, state) {
    const activeSock = sock || activeSockRef;
    if (!activeSock || typeof activeSock.sendPresenceUpdate !== 'function') return;
    for (const jid of jids) {
        try {
            await activeSock.sendPresenceUpdate(state, jid);
        } catch (e) {}
    }
}

function stopAlternatingSession(chatId, force = false, sock = null) {
    if (!force) return false;
    const session = activeAlternatingSessions.get(chatId);
    if (session?.timerId) clearTimeout(session.timerId);
    activeAlternatingSessions.delete(chatId);
    infinitePresence.stopMode(chatId, 'recording', sock || activeSockRef);
    infinitePresence.stopMode(chatId, 'composing', sock || activeSockRef);
    return Boolean(session);
}

function stopAllAlternatingSessions(force = false, sock = null) {
    if (!force) return 0;
    let count = 0;
    for (const [chatId, session] of Array.from(activeAlternatingSessions.entries())) {
        if (session?.timerId) clearTimeout(session.timerId);
        activeAlternatingSessions.delete(chatId);
        count++;
    }
    infinitePresence.stopAllForMode('recording', sock || activeSockRef);
    infinitePresence.stopAllForMode('composing', sock || activeSockRef);
    return count;
}

async function startAlternatingSession(sock, chatId, message = null) {
    if (sock) activeSockRef = sock;
    const cfg = readAutorecordtypeConfig();
    if (!cfg.enabled) {
        stopAllAlternatingSessions(true, sock);
        return false;
    }

    if (!(await matchesChatTarget(sock, chatId, cfg))) {
        stopAlternatingSession(chatId, true, sock);
        return false;
    }

    stopAlternatingSession(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const isInfinite = Boolean(cfg.infinite);
    const durSec = VALID_DURATIONS.includes(cfg.duration) ? cfg.duration : DEFAULT_DURATION;
    const stepMs = isInfinite ? SWITCH_INTERVAL_MS : durSec === 5 ? SHORT_FIVE_STEP_MS : SWITCH_INTERVAL_MS;
    const endAt = isInfinite ? Infinity : Date.now() + durSec * 1000;
    let isRecording = true;

    const session = { chatId, targets, startTime: Date.now(), infinite: isInfinite, timerId: null };
    activeAlternatingSessions.set(chatId, session);

    for (const jid of targets) { try { await (sock || activeSockRef)?.presenceSubscribe?.(jid); } catch (e) {} }
    await delay(200);
    await sendPresenceToTargets(sock, targets, 'available');
    await delay(200);
    await sendPresenceToTargets(sock, targets, 'recording');

    const finishSession = async () => {
        stopAlternatingSession(chatId, true, sock);
        await sendPresenceToTargets(sock, targets, 'paused');
    };

    const scheduleNext = () => {
        const remainingMs = isInfinite ? stepMs : endAt - Date.now();
        if (remainingMs <= 0) {
            finishSession().catch(() => {});
            return;
        }
        const waitMs = Math.min(stepMs, remainingMs);
        session.timerId = setTimeout(async () => {
            try {
                const live = readAutorecordtypeConfig();
                if (!live.enabled || Boolean(live.infinite) !== isInfinite) {
                    stopAlternatingSession(chatId, true, sock);
                    return;
                }
                if (!isInfinite && Date.now() >= endAt) {
                    await finishSession();
                    return;
                }
                isRecording = !isRecording;
                await sendPresenceToTargets(sock, targets, isRecording ? 'recording' : 'composing');
                if (!isInfinite && endAt - Date.now() <= 0) {
                    await finishSession();
                    return;
                }
                scheduleNext();
            } catch (e) {
                stopAlternatingSession(chatId, true, sock);
            }
        }, waitMs);
    };

    scheduleNext();
    return true;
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
    for (const jid of candidates) {
        const str = String(jid);
        if (str.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
            try {
                const pn = await sock.signalRepository.lidMapping.getPNForLID(str);
                const digits = normalizeDigits(String(pn || '').split('@')[0].split(':')[0]);
                if (digits.length >= 7) return digits;
            } catch (e) {}
        }
    }
    return normalizeDigits(String(candidates[0] || '').split('@')[0].split(':')[0]);
}

async function matchesChatTarget(sock, remoteJid, cfg) {
    const jid = String(remoteJid || '').trim();
    const isGroup = jid.endsWith('@g.us');

    if (!isGroup) {
        return Boolean(cfg.allChats || cfg.dms);
    }

    if (!cfg.allChats && !cfg.groups) {
        return false;
    }

    const locked = await isGroupLockedChat(sock, jid);
    return locked ? Boolean(cfg.lockedGroups) : Boolean(cfg.unlockedGroups);
}

function numberMatchesList(senderNumber, list) {
    if (!senderNumber || !Array.isArray(list) || list.length === 0) return false;
    return list.some((entry) => entry === senderNumber || senderNumber.endsWith(entry) || entry.endsWith(senderNumber));
}

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') return !cfg.includeNumbers.length || numberMatchesList(senderNumber, cfg.includeNumbers);
    return !cfg.excludeNumbers.length || !numberMatchesList(senderNumber, cfg.excludeNumbers);
}

async function shouldShowAutorecordtype(chatId, message, sock = null) {
    try {
        const activeSock = sock || activeSockRef;
        const cfg = readAutorecordtypeConfig();
        if (!cfg.enabled) return false;
        if (!(await matchesChatTarget(activeSock, chatId, cfg))) return false;
        if (message) {
            const phone = await extractSenderNumber(activeSock, message, chatId);
            if (phone.length >= 7 && !matchesFilter(phone, cfg)) return false;
        }
        return true;
    } catch (e) { return false; }
}

async function handleAutorecordtypeForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutorecordtypeFromSupabaseIfAvailable(sock, false);
        if (!cfg.enabled) { stopAllAlternatingSessions(true, sock); return false; }

        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast' || !(await matchesChatTarget(sock, targetChatId, cfg))) return false;

        if (message) {
            const senderNumber = await extractSenderNumber(sock, message, targetChatId);
            if (senderNumber.length >= 7 && !matchesFilter(senderNumber, cfg)) return false;
        }

        return await startAlternatingSession(sock, targetChatId, message);
    } catch (e) { return false; }
}

const handleAutorecordtypeForCommand = (sock, chatId, message) => handleAutorecordtypeForMessage(sock, chatId, '', message);
const showAutorecordtypeAfterCommand = (sock, chatId, message) => handleAutorecordtypeForMessage(sock, chatId, '', message);
const parseNumberTokens = (rawArgs) => cleanNumberArray(rawArgs.join(',').split(','));
const formatNumListInline = (nums) => nums.map((n) => `+${n}`).join(', ');

function resolveListTarget(token, langCode = 'en') {
    const resolved = resolveAutorecordtypeSubcommand(token, langCode);
    if (['+inc', 'inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
}

async function autorecordtypeCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') await langManager.syncFromSupabase(uid).catch(() => {});
    const langCode = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, langCode)) return;

    const targetChatId = await resolveTargetChatJid(sock, chatId, message);
    const current = await syncAutorecordtypeFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutorecordtypeSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutorecordtypeSubcommand(effectiveArgs[1], langCode);
    const restArgs = effectiveArgs.slice(1);

    const cmd = getAutorecordtypeText(langCode, 'cmdName');
    const onCmd = getAutorecordtypeText(langCode, 'cmdOn');
    const offCmd = getAutorecordtypeText(langCode, 'cmdOff');
    const allCmd = getAutorecordtypeText(langCode, 'cmdAll');
    const incCmd = getAutorecordtypeText(langCode, 'cmdInc');
    const excCmd = getAutorecordtypeText(langCode, 'cmdExc');
    const addCmd = getAutorecordtypeText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordtypeText(langCode, 'cmdRemove');
    const numsHint = getAutorecordtypeText(langCode, 'numsHint');
    const numHint = getAutorecordtypeText(langCode, 'numHint');

    if (!first) {
        await sock.sendMessage(chatId, { text: formatStatusCard(current, true, langCode) }, { quoted: message });
        return;
    }
    if (first === 'status') {
        await sock.sendMessage(chatId, { text: formatStatusCard(current, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'on' || first === 'enable') {
        if (current.enabled) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyEnabledTitle'), getAutorecordtypeText(langCode, 'alreadyEnabledLine'), `.${cmd} ${offCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, enabled: true }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        if (await shouldShowAutorecordtype(targetChatId, null, sock)) await startAlternatingSession(sock, targetChatId, message);
        return;
    }
    if (first === 'off' || first === 'disable') {
        stopAllAlternatingSessions(true, sock);
        if (!current.enabled) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyDisabledTitle'), getAutorecordtypeText(langCode, 'alreadyDisabledLine'), `.${cmd} ${onCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, enabled: false, infinite: false }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'mode') {
        if (!['all', 'groups', 'dms'].includes(second)) {
            await sock.sendMessage(chatId, { text: formatUsageCard('INVALID MODE', 'Choose all, groups, or dms', `.${cmd} mode all|groups|dms`, langCode) }, { quoted: message });
            return;
        }
        const flags = second === 'groups'
            ? { allChats: false, groups: true, unlockedGroups: true, lockedGroups: true, dms: false, mode: 'groups' }
            : second === 'dms'
                ? { allChats: false, groups: false, unlockedGroups: false, lockedGroups: false, dms: true, mode: 'dms' }
                : { allChats: true, groups: true, unlockedGroups: true, lockedGroups: true, dms: true, mode: 'all' };
        const updated = saveAutorecordtypeConfig({ ...current, ...flags }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'all') {
        const updated = saveAutorecordtypeConfig({ ...current, allChats: true, groups: true, unlockedGroups: true, lockedGroups: true, dms: true, mode: 'all' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'groups') {
        const updated = saveAutorecordtypeConfig({ ...current, allChats: false, groups: true, unlockedGroups: true, lockedGroups: true, dms: false, mode: 'groups' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (['unlockedgroups', 'opengroups', 'openedgroups', 'unlocked', 'open'].includes(first)) {
        const nextUnlocked = second === 'off' ? false : second === 'on' ? true : !current.unlockedGroups;
        const nextGroups = Boolean(nextUnlocked || current.lockedGroups);
        const updated = saveAutorecordtypeConfig({
            ...current,
            allChats: false,
            groups: nextGroups,
            unlockedGroups: nextUnlocked,
            mode: nextGroups && !current.dms ? 'groups' : current.mode,
        }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (['lockedgroups', 'locked'].includes(first)) {
        const nextLocked = second === 'off' ? false : second === 'on' ? true : !current.lockedGroups;
        const nextGroups = Boolean(current.unlockedGroups || nextLocked);
        const updated = saveAutorecordtypeConfig({
            ...current,
            allChats: false,
            groups: nextGroups,
            lockedGroups: nextLocked,
            mode: nextGroups && !current.dms ? 'groups' : current.mode,
        }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'dms') {
        if (!current.allChats && !current.groups && current.dms) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadySetTitle'), '*DMs*', `.${cmd} ${allCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, allChats: false, groups: false, unlockedGroups: false, lockedGroups: false, dms: true, mode: 'dms' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'duration') {
        if (second === 'infinite') {
            if (current.infinite) {
                await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadySetTitle'), getAutorecordtypeText(langCode, 'infinite'), `.${cmd} duration 5|10|20|30`, langCode) }, { quoted: message });
                return;
            }
            const updated = saveAutorecordtypeConfig({ ...current, infinite: true }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            if (updated.enabled && (await shouldShowAutorecordtype(targetChatId, null, sock))) await startAlternatingSession(sock, targetChatId, message);
            return;
        }
        const dur = parseInt(second, 10);
        if (!VALID_DURATIONS.includes(dur)) {
            await sock.sendMessage(chatId, { text: formatUsageCard('INVALID DURATION', 'Use 5, 10, 20, 30, or infinite', `.${cmd} duration 5|10|20|30`, langCode) }, { quoted: message });
            return;
        }
        stopAllAlternatingSessions(true, sock);
        if (current.duration === dur && !current.infinite) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadySetTitle'), `${dur}s`, `.${cmd} status`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, duration: dur, infinite: false }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        if (updated.enabled && (await shouldShowAutorecordtype(targetChatId, null, sock))) await startAlternatingSession(sock, targetChatId, message);
        return;
    }
    if (['list', 'numbers', 'nums', 'show'].includes(first)) {
        await sock.sendMessage(chatId, { text: formatNumberListCard(current, resolveListTarget(second, langCode) || 'both', langCode) }, { quoted: message });
        return;
    }
    if (['inc', 'exc'].includes(first) && ['list', 'numbers', 'nums', 'show'].includes(second)) {
        await sock.sendMessage(chatId, { text: formatNumberListCard(current, first === 'inc' ? 'include' : 'exclude', langCode) }, { quoted: message });
        return;
    }
    if (['+inc', 'addinc', 'incadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} +${incCmd} ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current.includeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, includeNumbers: [...(current.includeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'include', langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (['+exc', 'addexc', 'excadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} -${excCmd} ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current.excludeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, excludeNumbers: [...(current.excludeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'exclude', langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (first === 'include' || first === 'exclude') {
        const listKey = first === 'include' ? 'includeNumbers' : 'excludeNumbers';
        const label = first === 'include' ? getAutorecordtypeText(langCode, 'include') : getAutorecordtypeText(langCode, 'exclude');
        if (second === 'add') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const updated = saveAutorecordtypeConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
            await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
            return;
        }
        if (['remove', 'del', 'delete'].includes(second)) {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const rem = new Set(nums);
            const updated = saveAutorecordtypeConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: (current[listKey] || []).filter((n) => !rem.has(n)) }, uid);
            await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
            return;
        }
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            if (current.filterType === first) {
                await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadySetTitle'), `*${label}*`, `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const updated = saveAutorecordtypeConfig({ ...current, filterType: first, includeMode: first === 'include' }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const updated = saveAutorecordtypeConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'add') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} [${incCmd}|${excCmd}] ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordtypeText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (['remove', 'del', 'delete'].includes(first)) {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordtypeText(langCode, 'missingNumTitle'), getAutorecordtypeText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} [${incCmd}|${excCmd}] ${numHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const currentArr = current[listKey] || [];
        const existingSet = new Set(currentArr);
        const foundNums = nums.filter((n) => existingSet.has(n));
        const missingNums = nums.filter((n) => !existingSet.has(n));
        if (!foundNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordtypeText(langCode, 'nothingToRemoveTip'), langCode) }, { quoted: message });
            return;
        }
        const removeSet = new Set(foundNums);
        const updated = saveAutorecordtypeConfig({ ...current, [listKey]: currentArr.filter((n) => !removeSet.has(n)) }, uid);
        const suffix = missingNums.length ? `\n${formatAlreadyCard(getAutorecordtypeText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordtypeText(langCode, 'nothingToRemoveTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (first === 'clear') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        if (!(current[listKey] || []).length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordtypeText(langCode, 'alreadyEmptyTitle'), getAutorecordtypeText(langCode, 'listEmptyTip'), `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordtypeConfig({ ...current, [listKey]: [] }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode, target) }, { quoted: message });
        return;
    }

    await sock.sendMessage(chatId, { text: buildStyledMessage([getCommandListSection(langCode)], null, null, langCode) }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutorecordtypeConfig,
    readAutorecordtypeConfig,
    isAutorecordtypeEnabled,
    saveAutorecordtypeConfig,
    syncAutorecordtypeFromSupabaseIfAvailable,
    syncAutorecordtypeNow,
    buildStyledMessage,
    formatStatusCard,
    formatNumberListCard,
    shouldShowAutorecordtype,
    handleAutorecordtypeForMessage,
    handleAutorecordtypeForCommand,
    showAutorecordtypeAfterCommand,
    stopAlternatingSession,
    stopAllAlternatingSessions,
    startAlternatingSession,
    autorecordtypeCommand,
};
