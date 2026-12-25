const fs = require('fs');
const path = require('path');
const { SUPPORTED_LANGUAGES, isRtlLang, getAutorecordText, resolveAutorecordSubcommand } = require('../language/autorecord_lang');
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

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecord.json');
const AUTORECORDTYPE_CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecordtype.json');
const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const GROUP_LOCK_CACHE_TTL_MS = 30000;
const REMOTE_SYNC_INTERVAL_MS = 600000; // 10 minutes
const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

const activeInfiniteRecordSessions = new Map();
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

function disarmAutorecordtypeDisk() {
    try {
        if (fs.existsSync(AUTORECORDTYPE_CONFIG_PATH)) {
            const currentArt = JSON.parse(fs.readFileSync(AUTORECORDTYPE_CONFIG_PATH, 'utf8'));
            if (currentArt && currentArt.enabled) {
                fs.writeFileSync(
                    AUTORECORDTYPE_CONFIG_PATH,
                    JSON.stringify({ ...currentArt, enabled: false }, null, 2)
                );
            }
        }
    } catch (e) {}
}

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
    if (normalizedInput === 'autorecord') return true;
    const expectedCmd = getAutorecordText(langCode, 'cmdName');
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

function normalizeAutorecordConfig(raw = {}) {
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

function readAutorecordConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) return normalizeAutorecordConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutorecordEnabled() {
    return Boolean(readAutorecordConfig().enabled);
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

async function pushAutorecordToSupabase(normalized, userIdOverride = null, disarmMaster = false) {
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
        const count = activeInfiniteRecordSessions.size;
        const nextControls = {
            ...existingControls,
            ...(disarmMaster
                ? {
                      autorecordtype: false,
                      autorecordtypeConfig: {
                          ...(existingControls.autorecordtypeConfig || {}),
                          enabled: false,
                      },
                  }
                : {}),
            autorecord: normalized.enabled, autorecordMode: normalized.mode,
            autorecordUnlockedGroups: normalized.unlockedGroups, autorecordLockedGroups: normalized.lockedGroups,
            autorecordDuration: normalized.duration, autorecordInfinite: normalized.infinite,
            autorecordIncludeMode: normalized.includeMode, autorecordNumberList: normalized.numberList,
            autorecordActiveSessions: count, autorecordConfig: { ...normalized, activeSessions: count },
        };
        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
        lastCountPushAt = Date.now();
    } catch (e) { console.error('autorecord push error:', e.message); }
}

function writeConfigDiskOnly(normalized) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function saveAutorecordConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutorecordConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    disarmAutorecordtypeDisk();
    lastRemoteSyncAt = Date.now();
    if (!normalized.enabled || !normalized.infinite) stopAllInfiniteRecordings(true, activeSockRef);
    pushAutorecordToSupabase(normalized, userIdOverride, true).catch(() => {});
    return normalized;
}

async function syncAutorecordFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutorecordConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
        return localCfg;
    }
    lastRemoteSyncAt = now;
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
        return localCfg;
    }
    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (!remoteControls || typeof remoteControls !== 'object') {
            return localCfg;
        }
        const remoteAr =
            remoteControls.autorecordConfig && typeof remoteControls.autorecordConfig === 'object'
                ? remoteControls.autorecordConfig
                : {};
        const normalizedRemote = normalizeAutorecordConfig({
            ...remoteAr,
            enabled: typeof remoteControls.autorecord === 'boolean'
                ? remoteControls.autorecord
                : typeof remoteAr.enabled === 'boolean'
                    ? remoteAr.enabled
                    : localCfg.enabled,
            mode: remoteControls.autorecordMode || remoteAr.mode || localCfg.mode || 'all',
            duration: remoteControls.autorecordDuration ?? remoteAr.duration ?? localCfg.duration ?? DEFAULT_DURATION,
            infinite: typeof remoteControls.autorecordInfinite === 'boolean'
                ? remoteControls.autorecordInfinite
                : typeof remoteAr.infinite === 'boolean'
                    ? remoteAr.infinite
                    : localCfg.infinite,
            unlockedGroups: typeof remoteControls.autorecordUnlockedGroups === 'boolean'
                ? remoteControls.autorecordUnlockedGroups
                : typeof remoteControls.autorecordOpenGroups === 'boolean'
                    ? remoteControls.autorecordOpenGroups
                    : typeof remoteAr.unlockedGroups === 'boolean'
                        ? remoteAr.unlockedGroups
                        : remoteAr.openGroups,
            lockedGroups: typeof remoteControls.autorecordLockedGroups === 'boolean'
                ? remoteControls.autorecordLockedGroups
                : remoteAr.lockedGroups,
            includeMode: typeof remoteControls.autorecordIncludeMode === 'boolean'
                ? remoteControls.autorecordIncludeMode
                : typeof remoteAr.includeMode === 'boolean'
                    ? remoteAr.includeMode
                    : localCfg.includeMode,
            numberList: Array.isArray(remoteControls.autorecordNumberList)
                ? remoteControls.autorecordNumberList
                : Array.isArray(remoteAr.numberList)
                    ? remoteAr.numberList
                    : localCfg.numberList,
        });
        if (force || JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
            writeConfigDiskOnly(normalizedRemote);
        }
        if (!normalizedRemote.enabled || !normalizedRemote.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
        return normalizedRemote;
    } catch (e) { console.error('autorecord sync error:', e.message); }
    if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
    return localCfg;
}

async function syncAutorecordNow(sock = null) {
    return syncAutorecordFromSupabaseIfAvailable(sock, true);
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
    const sign = isOn ? getAutorecordText(langCode, 'onSign') : getAutorecordText(langCode, 'offSign');
    const word = isOn ? getAutorecordText(langCode, 'on') : getAutorecordText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutorecordText(langCode, 'cmdName');
    const onCmd = getAutorecordText(langCode, 'cmdOn');
    const offCmd = getAutorecordText(langCode, 'cmdOff');
    const durCmd = getAutorecordText(langCode, 'cmdDuration');
    const infCmd = getAutorecordText(langCode, 'cmdInfinite');
    const allCmd = getAutorecordText(langCode, 'cmdAll');
    const groupsCmd = getAutorecordText(langCode, 'cmdGroups');
    const dmsCmd = getAutorecordText(langCode, 'cmdDms');
    const incCmd = getAutorecordText(langCode, 'cmdInc');
    const excCmd = getAutorecordText(langCode, 'cmdExc');
    const addCmd = getAutorecordText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordText(langCode, 'cmdRemove');
    const clearCmd = getAutorecordText(langCode, 'cmdClear');
    const listCmd = getAutorecordText(langCode, 'cmdList');
    const statusCmd = getAutorecordText(langCode, 'cmdStatus');
    const numsHint = getAutorecordText(langCode, 'numsHint');
    const numHint = getAutorecordText(langCode, 'numHint');

    return {
        title: getAutorecordText(langCode, 'cmdsTitle'),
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
    if (!Array.isArray(nums) || nums.length === 0) return getAutorecordText(langCode, 'none');
    return nums.map((n) => `+${n}`).join(', ');
}

function formatStatusCard(config, includeCommands = false, langCode = 'en', clearedTarget = null) {
    const cfg = normalizeAutorecordConfig(config);
    const durLabel = cfg.infinite ? getAutorecordText(langCode, 'infinite') : `${cfg.duration}s`;
    const filterLabel = cfg.filterType === 'exclude' ? getAutorecordText(langCode, 'exclude') : getAutorecordText(langCode, 'include');
    const clearedLabel = clearedTarget === 'exclude' ? getAutorecordText(langCode, 'exclude') : clearedTarget === 'include' ? getAutorecordText(langCode, 'include') : null;

    const lines = [
        `⚡ ${getAutorecordText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `⏱️ ${getAutorecordText(langCode, 'duration')}: ${durLabel}`,
        `🌐 ${getAutorecordText(langCode, 'allChats')}: ${formatBoolWithSign(cfg.allChats, langCode)}`,
        `👥 ${getAutorecordText(langCode, 'groups')}: ${formatBoolWithSign(cfg.groups, langCode)}`,
        `🔓 Unlocked Groups: ${formatBoolWithSign(cfg.unlockedGroups, langCode)}`,
        `🔒 Locked Groups: ${formatBoolWithSign(cfg.lockedGroups, langCode)}`,
        `💬 ${getAutorecordText(langCode, 'dms')}: ${formatBoolWithSign(cfg.dms, langCode)}`,
        `📋 ${getAutorecordText(langCode, 'filter')}: ${filterLabel}`,
        `🔄 ${getAutorecordText(langCode, 'sessions')}: ${activeInfiniteRecordSessions.size}`,
    ];
    if (clearedLabel) lines.push(`🗑️ Cleared: ${clearedLabel} (0)`);
    lines.push(
        `➕ ${getAutorecordText(langCode, 'inc')}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutorecordText(langCode, 'exc')}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`
    );

    const sections = [{ title: getAutorecordText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutorecordConfig(config);
    const sections = [];
    const incTag = getAutorecordText(langCode, 'inc');
    const excTag = getAutorecordText(langCode, 'exc');
    const noneWord = getAutorecordText(langCode, 'none');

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

function stopInfiniteRecording(chatId, force = false, sock = null) {
    if (!force) return false;
    activeInfiniteRecordSessions.delete(chatId);
    return infinitePresence.stopMode(chatId, 'recording', sock || activeSockRef);
}

function stopAllInfiniteRecordings(force = false, sock = null) {
    if (!force) return 0;
    activeInfiniteRecordSessions.clear();
    return infinitePresence.stopAllForMode('recording', sock || activeSockRef);
}

async function startInfiniteRecording(sock, chatId, message = null) {
    if (sock) activeSockRef = sock;
    const isStillActive = async () => {
        const cfg = readAutorecordConfig();
        if (!cfg.enabled || !cfg.infinite) return false;
        return matchesChatTarget(sock || activeSockRef, chatId, cfg);
    };
    if (!(await isStillActive())) {
        stopAllInfiniteRecordings(true, sock);
        return false;
    }

    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    activeInfiniteRecordSessions.set(chatId, { chatId, targets, startTime: Date.now() });
    await infinitePresence.startMode(sock || activeSockRef, chatId, targets, 'recording', isStillActive);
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

async function shouldShowRecording(chatId, message, sock = null) {
    try {
        const cfg = readAutorecordConfig();
        if (!cfg.enabled) return false;
        if (!(await matchesChatTarget(sock || activeSockRef, chatId, cfg))) return false;
        if (message) {
            const raw = message?.key?.participantAlt || message?.key?.remoteJidAlt || message?.key?.participant || chatId;
            const phone = normalizeDigits(String(raw || '').split('@')[0].split(':')[0]);
            if (phone.length >= 7 && !matchesFilter(phone, cfg)) return false;
        }
        return true;
    } catch (e) { return false; }
}

async function handleAutorecordForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutorecordFromSupabaseIfAvailable(sock, false);
        if (!cfg.enabled) { stopAllInfiniteRecordings(true, sock); return false; }

        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast' || !(await matchesChatTarget(sock, targetChatId, cfg))) return false;

        if (message) {
            const senderNumber = await extractSenderNumber(sock, message, targetChatId);
            if (senderNumber.length >= 7 && !matchesFilter(senderNumber, cfg)) return false;
        }

        if (cfg.infinite) return await startInfiniteRecording(sock, targetChatId, message);
        stopAllInfiniteRecordings(true, sock);

        const targets = getPresenceTargets(targetChatId, message);
        const duration = VALID_DURATIONS.includes(cfg.duration) ? cfg.duration : DEFAULT_DURATION;
        const refreshMs = duration <= 10 ? 2000 : 5000;
        const totalLoops = Math.floor((duration * 1000) / refreshMs);

        for (const jid of targets) { try { await (sock || activeSockRef)?.presenceSubscribe?.(jid); } catch (e) {} }
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'available');
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'recording');

        for (let i = 0; i < totalLoops; i++) {
            await delay(refreshMs);
            const liveCfg = readAutorecordConfig();
            if (!liveCfg.enabled || liveCfg.infinite) {
                await sendPresenceToTargets(sock, targets, 'paused');
                return false;
            }
            await sendPresenceToTargets(sock, targets, 'recording');
        }
        await delay(1000);
        await sendPresenceToTargets(sock, targets, 'paused');
        return true;
    } catch (e) { return false; }
}

const handleAutorecordForCommand = (sock, chatId, message) => handleAutorecordForMessage(sock, chatId, '', message);
const showRecordingAfterCommand = (sock, chatId, message) => handleAutorecordForMessage(sock, chatId, '', message);
const parseNumberTokens = (rawArgs) => cleanNumberArray(rawArgs.join(',').split(','));
const formatNumListInline = (nums) => nums.map((n) => `+${n}`).join(', ');

function resolveListTarget(token, langCode = 'en') {
    const resolved = resolveAutorecordSubcommand(token, langCode);
    if (['+inc', 'inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
}

async function autorecordCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') await langManager.syncFromSupabase(uid).catch(() => {});
    const langCode = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, langCode)) return;

    const targetChatId = await resolveTargetChatJid(sock, chatId, message);
    const current = await syncAutorecordFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutorecordSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutorecordSubcommand(effectiveArgs[1], langCode);
    const restArgs = effectiveArgs.slice(1);

    const cmd = getAutorecordText(langCode, 'cmdName');
    const onCmd = getAutorecordText(langCode, 'cmdOn');
    const offCmd = getAutorecordText(langCode, 'cmdOff');
    const dmsCmd = getAutorecordText(langCode, 'cmdDms');
    const allCmd = getAutorecordText(langCode, 'cmdAll');
    const incCmd = getAutorecordText(langCode, 'cmdInc');
    const excCmd = getAutorecordText(langCode, 'cmdExc');
    const addCmd = getAutorecordText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordText(langCode, 'cmdRemove');
    const numsHint = getAutorecordText(langCode, 'numsHint');
    const numHint = getAutorecordText(langCode, 'numHint');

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
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyEnabledTitle'), getAutorecordText(langCode, 'alreadyEnabledLine'), `.${cmd} ${offCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, enabled: true }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        if (updated.infinite && (await shouldShowRecording(targetChatId, null, sock))) await startInfiniteRecording(sock, targetChatId, message);
        return;
    }
    if (first === 'off' || first === 'disable') {
        stopAllInfiniteRecordings(true, sock);
        if (!current.enabled) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyDisabledTitle'), getAutorecordText(langCode, 'alreadyDisabledLine'), `.${cmd} ${onCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, enabled: false, infinite: false }, uid);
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
        const updated = saveAutorecordConfig({ ...current, ...flags }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'all') {
        const updated = saveAutorecordConfig({ ...current, allChats: true, groups: true, unlockedGroups: true, lockedGroups: true, dms: true, mode: 'all' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'groups') {
        const updated = saveAutorecordConfig({ ...current, allChats: false, groups: true, unlockedGroups: true, lockedGroups: true, dms: false, mode: 'groups' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (['unlockedgroups', 'opengroups', 'openedgroups', 'unlocked', 'open'].includes(first)) {
        const nextUnlocked = second === 'off' ? false : second === 'on' ? true : !current.unlockedGroups;
        const nextGroups = Boolean(nextUnlocked || current.lockedGroups);
        const updated = saveAutorecordConfig({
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
        const updated = saveAutorecordConfig({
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
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*DMs*', `.${cmd} ${allCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, allChats: false, groups: false, unlockedGroups: false, lockedGroups: false, dms: true, mode: 'dms' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'duration') {
        if (second === 'infinite') {
            if (current.infinite) {
                await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), getAutorecordText(langCode, 'infinite'), `.${cmd} duration 5|10|20|30`, langCode) }, { quoted: message });
                return;
            }
            const updated = saveAutorecordConfig({ ...current, infinite: true }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            if (updated.enabled && (await shouldShowRecording(targetChatId, null, sock))) await startInfiniteRecording(sock, targetChatId, message);
            return;
        }
        const dur = parseInt(second, 10);
        if (!VALID_DURATIONS.includes(dur)) {
            await sock.sendMessage(chatId, { text: formatUsageCard('INVALID DURATION', 'Use 5, 10, 20, 30, or infinite', `.${cmd} duration 5|10|20|30`, langCode) }, { quoted: message });
            return;
        }
        stopAllInfiniteRecordings(true, sock);
        if (current.duration === dur && !current.infinite) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), `${dur}s`, `.${cmd} status`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, duration: dur, infinite: false }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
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
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${incCmd} ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current.includeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, includeNumbers: [...(current.includeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'include', langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (['+exc', 'addexc', 'excadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${excCmd} ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current.excludeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, excludeNumbers: [...(current.excludeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'exclude', langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (first === 'include' || first === 'exclude') {
        const listKey = first === 'include' ? 'includeNumbers' : 'excludeNumbers';
        const label = first === 'include' ? getAutorecordText(langCode, 'include') : getAutorecordText(langCode, 'exclude');
        if (second === 'add') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
            await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
            return;
        }
        if (['remove', 'del', 'delete'].includes(second)) {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const rem = new Set(nums);
            const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: (current[listKey] || []).filter((n) => !rem.has(n)) }, uid);
            await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
            return;
        }
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            if (current.filterType === first) {
                await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), `*${label}*`, `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include' }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }
    if (first === 'add') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} [${incCmd}|${excCmd}] ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (['remove', 'del', 'delete'].includes(first)) {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} [${incCmd}|${excCmd}] ${numHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const currentArr = current[listKey] || [];
        const existingSet = new Set(currentArr);
        const foundNums = nums.filter((n) => existingSet.has(n));
        const missingNums = nums.filter((n) => !existingSet.has(n));
        if (!foundNums.length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordText(langCode, 'nothingToRemoveTip'), langCode) }, { quoted: message });
            return;
        }
        const removeSet = new Set(foundNums);
        const updated = saveAutorecordConfig({ ...current, [listKey]: currentArr.filter((n) => !removeSet.has(n)) }, uid);
        const suffix = missingNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordText(langCode, 'nothingToRemoveTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
        return;
    }
    if (first === 'clear') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        if (!(current[listKey] || []).length) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyEmptyTitle'), getAutorecordText(langCode, 'listEmptyTip'), `.${cmd} +${addCmd} ${numHint}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, [listKey]: [] }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode, target) }, { quoted: message });
        return;
    }

    await sock.sendMessage(chatId, { text: buildStyledMessage([getCommandListSection(langCode)], null, null, langCode) }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutorecordConfig,
    readAutorecordConfig,
    isAutorecordEnabled,
    saveAutorecordConfig,
    syncAutorecordFromSupabaseIfAvailable,
    syncAutorecordNow,
    buildStyledMessage,
    formatStatusCard,
    formatNumberListCard,
    shouldShowRecording,
    handleAutorecordForMessage,
    handleAutorecordForCommand,
    showRecordingAfterCommand,
    stopInfiniteRecording,
    stopAllInfiniteRecordings,
    startInfiniteRecording,
    autorecordCommand,
};
