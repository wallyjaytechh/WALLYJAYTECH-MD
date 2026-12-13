const fs = require('fs');
const path = require('path');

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

let autorecordLangMod = null;
try {
    autorecordLangMod = require('../language/autorecord_lang');
} catch (e) {}

let botSettings = {};
try {
    botSettings = require('../settings');
} catch (e) {}

const SUPPORTED_LANGUAGES = autorecordLangMod?.SUPPORTED_LANGUAGES || { en: true };
const isRtlLang =
    typeof autorecordLangMod?.isRtlLang === 'function'
        ? autorecordLangMod.isRtlLang
        : (code) => ['ar', 'he', 'fa', 'ur'].includes(String(code || '').toLowerCase());

const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const INFINITE_REFRESH_MS = 6000;

const EN_TEXT = {
    cmdName: 'autorecord',
    cmdOn: 'on',
    cmdOff: 'off',
    cmdMode: 'mode',
    cmdDuration: 'duration',
    cmdInfinite: 'infinite',
    cmdAll: 'all',
    cmdGroups: 'groups',
    cmdDms: 'dms',
    cmdInclude: 'include',
    cmdExclude: 'exclude',
    cmdAdd: 'add',
    cmdRemove: 'remove',
    cmdClear: 'clear',
    cmdList: 'list',
    cmdStatus: 'status',
    settingsTitle: 'AUTO-RECORD SETTINGS',
    cmdsTitle: 'COMMANDS',
    status: 'Status',
    mode: 'Mode',
    duration: 'Duration',
    infinite: 'Infinite',
    filter: 'Filter',
    sessions: 'Sessions',
    on: 'ON',
    off: 'OFF',
    onSign: '✅',
    offSign: '❌',
    allChats: 'All Chats',
    groups: 'Groups Only',
    dms: 'DMs Only',
    include: 'Include',
    exclude: 'Exclude',
    none: 'None',
    alreadyEnabledTitle: 'ALREADY ENABLED',
    alreadyEnabledLine: 'Auto-Record is already ON',
    alreadyDisabledTitle: 'ALREADY DISABLED',
    alreadyDisabledLine: 'Auto-Record is already OFF',
    alreadySetTitle: 'ALREADY SET',
    alreadyAddedTitle: 'ALREADY IN LIST',
    alreadyInListTip: 'Number is already saved',
    notInListTitle: 'NOT IN LIST',
    nothingToRemoveTip: 'Number was not found',
    alreadyEmptyTitle: 'ALREADY EMPTY',
    listEmptyTip: 'Number list is already empty',
    missingNumTitle: 'MISSING NUMBER',
    missingNumLine: 'Provide a valid phone number',
};

function getAutorecordText(langCode, key) {
    if (typeof autorecordLangMod?.getAutorecordText === 'function') {
        const val = autorecordLangMod.getAutorecordText(langCode, key);
        if (val) return val;
    }
    return EN_TEXT[key] || key;
}

function resolveAutorecordSubcommand(token, langCode = 'en') {
    if (typeof autorecordLangMod?.resolveAutorecordSubcommand === 'function') {
        const mapped = autorecordLangMod.resolveAutorecordSubcommand(token, langCode);
        if (mapped) return mapped;
    }
    return normalizeToken(token);
}

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecord.json');
const activeInfiniteRecordSessions = new Map();
let activeSockRef = null;
const MAX_CARD_LINE_LEN = 34;
const RLM = '\u200F';

const DEFAULT_CONFIG = {
    enabled: false,
    mode: 'all',
    duration: DEFAULT_DURATION,
    infinite: false,
    includeMode: false,
    numberList: [],
};

let activeUserId = process.env.USER_ID || null;

function normalizeToken(val) {
    return String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function resolveActiveLang(sock = null, message = null) {
    try {
        const rawSender = message?.key?.participant || message?.key?.remoteJid || '';
        const senderDigits = String(rawSender).split('@')[0].split(':')[0];
        if (langManager) {
            if (typeof langManager.getLastSelectedLanguage === 'function') {
                const lastLang = langManager.getLastSelectedLanguage(senderDigits);
                if (lastLang && SUPPORTED_LANGUAGES[String(lastLang).toLowerCase()]) {
                    return String(lastLang).toLowerCase();
                }
            }
            if (typeof langManager.getUserLanguage === 'function' && senderDigits) {
                const userLang = langManager.getUserLanguage(senderDigits);
                if (userLang && SUPPORTED_LANGUAGES[String(userLang).toLowerCase()]) {
                    return String(userLang).toLowerCase();
                }
            }
        }
    } catch (e) {}

    const fallback = String(
        sock?.slotMeta?.language ||
            botSettings?.botLanguage ||
            process.env.BOT_LANGUAGE ||
            'en'
    ).toLowerCase();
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
    const expectedCmd = normalizeToken(getAutorecordText(langCode, 'cmdName'));

    if (normalizedInput === expectedCmd) {
        return true;
    }

    if (normalizedInput === 'autorecord' && (langCode === 'en' || langCode === 'pcm')) {
        return true;
    }

    return false;
}

function getSupabaseCredentials() {
    const url = (
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        ''
    ).trim();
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
    return Array.from(
        new Set(
            arr
                .map((n) => normalizeDigits(n))
                .filter((n) => n.length >= 7)
        )
    );
}

function normalizeAutorecordConfig(raw = {}) {
    const mode = ['all', 'dms', 'groups'].includes(raw.mode) ? raw.mode : 'all';
    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur)
        ? parsedDur
        : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);
    const includeMode =
        raw.filterType === 'include'
            ? true
            : raw.filterType === 'exclude'
                ? false
                : Boolean(raw.includeMode);
    const numberList = cleanNumberArray(raw.numberList);

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        mode,
        duration,
        infinite,
        includeMode,
        numberList,
    };
}

function readAutorecordConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return normalizeAutorecordConfig(parsed);
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutorecordEnabled() {
    return Boolean(readAutorecordConfig().enabled);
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

async function syncSessionCountToSupabase(userIdOverride = null) {
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(userIdOverride);
    if (!supabaseUrl || !supabaseKey || !userId) return;

    try {
        const getRes = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            {
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
            }
        );
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existingControls =
            rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                ? rows[0].bot_controls
                : {};

        const count = activeInfiniteRecordSessions.size;
        const existingCfg =
            existingControls.autorecordConfig && typeof existingControls.autorecordConfig === 'object'
                ? existingControls.autorecordConfig
                : {};

        await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                    Prefer: 'return=minimal',
                },
                body: JSON.stringify({
                    bot_controls: {
                        ...existingControls,
                        autorecordActiveSessions: count,
                        autorecordConfig: {
                            ...existingCfg,
                            activeSessions: count,
                        },
                    },
                }),
            }
        );
    } catch (e) {}
}

async function pushAutorecordToSupabase(normalized, userIdOverride = null) {
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(userIdOverride);

    if (!supabaseUrl || !supabaseKey || !userId) return;

    try {
        const getRes = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            {
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
            }
        );
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existingControls =
            rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                ? rows[0].bot_controls
                : {};

        const count = activeInfiniteRecordSessions.size;
        const nextControls = {
            ...existingControls,
            autorecord: normalized.enabled,
            autorecordMode: normalized.mode,
            autorecordDuration: normalized.duration,
            autorecordInfinite: normalized.infinite,
            autorecordIncludeMode: normalized.includeMode,
            autorecordNumberList: normalized.numberList,
            autorecordActiveSessions: count,
            autorecordConfig: {
                ...normalized,
                activeSessions: count,
            },
        };

        await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
                body: JSON.stringify({ bot_controls: nextControls }),
            }
        );
    } catch (e) {
        console.error('autorecord push error:', e.message);
    }
}

function writeConfigDiskOnly(normalized) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function saveAutorecordConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutorecordConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    if (!normalized.enabled || !normalized.infinite) {
        stopAllInfiniteRecordings(true, activeSockRef);
    }
    pushAutorecordToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 2000;

async function syncAutorecordFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }

    const localCfg = readAutorecordConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        if (!localCfg.enabled || !localCfg.infinite) {
            stopAllInfiniteRecordings(true, sock || activeSockRef);
        }
        return localCfg;
    }
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);

    if (!supabaseUrl || !supabaseKey || !userId) {
        if (!localCfg.enabled || !localCfg.infinite) {
            stopAllInfiniteRecordings(true, sock || activeSockRef);
        }
        return localCfg;
    }

    try {
        const res = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            {
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
            }
        );
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        const remoteAr = remoteControls?.autorecordConfig;
        if (remoteAr && typeof remoteAr === 'object') {
            const normalizedRemote = normalizeAutorecordConfig({
                ...remoteAr,
                enabled:
                    typeof remoteAr.enabled === 'boolean'
                        ? remoteAr.enabled
                        : Boolean(remoteControls?.autorecord),
                mode: remoteAr.mode || remoteControls?.autorecordMode || 'all',
                duration: remoteAr.duration ?? remoteControls?.autorecordDuration ?? DEFAULT_DURATION,
                infinite:
                    typeof remoteAr.infinite === 'boolean'
                        ? remoteAr.infinite
                        : Boolean(remoteControls?.autorecordInfinite),
                includeMode:
                    typeof remoteAr.includeMode === 'boolean'
                        ? remoteAr.includeMode
                        : Boolean(remoteControls?.autorecordIncludeMode),
                numberList: Array.isArray(remoteAr.numberList)
                    ? remoteAr.numberList
                    : remoteControls?.autorecordNumberList || [],
            });
            if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
                writeConfigDiskOnly(normalizedRemote);
            }
            if (!normalizedRemote.enabled || !normalizedRemote.infinite) {
                stopAllInfiniteRecordings(true, sock || activeSockRef);
            }
            return normalizedRemote;
        }
    } catch (e) {
        console.error('autorecord sync error:', e.message);
    }

    if (!localCfg.enabled || !localCfg.infinite) {
        stopAllInfiniteRecordings(true, sock || activeSockRef);
    }
    return localCfg;
}

function fitSingleLine(text, maxLen = MAX_CARD_LINE_LEN) {
    const str = String(text || '').trim();
    if (str.length <= maxLen) return str;
    if (maxLen <= 1) return str.slice(0, maxLen);
    return `${str.slice(0, maxLen - 1).trimEnd()}…`;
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
        const safeLines = (section.lines || []).map((line) => fitSingleLine(line));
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

function formatAlreadyCard(title, statusLine, tipLine, langCode = 'en') {
    return buildStyledMessage(
        [{ title: `⚠️ ${title}`, lines: [statusLine, '', `💡 ${tipLine}`] }],
        null,
        null,
        langCode
    );
}

function formatUsageCard(title, detailLine, syntaxLine, langCode = 'en') {
    return buildStyledMessage(
        [{ title: `✕ ${title}`, lines: [detailLine, `• ${syntaxLine}`] }],
        null,
        null,
        langCode
    );
}

function formatBoolWithSign(isOn, langCode = 'en') {
    const sign = isOn ? getAutorecordText(langCode, 'onSign') : getAutorecordText(langCode, 'offSign');
    const word = isOn ? getAutorecordText(langCode, 'on') : getAutorecordText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutorecordText(langCode, 'cmdName');
    const onWord = getAutorecordText(langCode, 'cmdOn');
    const offWord = getAutorecordText(langCode, 'cmdOff');
    const modeWord = getAutorecordText(langCode, 'cmdMode');
    const durWord = getAutorecordText(langCode, 'cmdDuration');
    const infWord = getAutorecordText(langCode, 'cmdInfinite');
    const allWord = getAutorecordText(langCode, 'cmdAll');
    const dmsWord = getAutorecordText(langCode, 'cmdDms');
    const grpWord = getAutorecordText(langCode, 'cmdGroups');
    const incWord = getAutorecordText(langCode, 'cmdInclude');
    const excWord = getAutorecordText(langCode, 'cmdExclude');
    const addWord = getAutorecordText(langCode, 'cmdAdd');
    const remWord = getAutorecordText(langCode, 'cmdRemove');
    const listWord = getAutorecordText(langCode, 'cmdList');
    const statusWord = getAutorecordText(langCode, 'cmdStatus');

    return {
        title: getAutorecordText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${onWord} / ${offWord}`,
            `• .${cmd} ${modeWord} ${allWord}|${dmsWord}|${grpWord}`,
            `• .${cmd} ${durWord} 5|10|20|30`,
            `• .${cmd} ${durWord} ${infWord}`,
            `• .${cmd} ${incWord} ${addWord}|${remWord}`,
            `• .${cmd} ${excWord} ${addWord}|${remWord}`,
            `• .${cmd} ${listWord} / ${statusWord}`,
        ],
    };
}

function formatStatusCard(config, includeCommands = false, langCode = 'en') {
    const cfg = normalizeAutorecordConfig(config);
    const modeLabel =
        cfg.mode === 'groups'
            ? getAutorecordText(langCode, 'groups')
            : cfg.mode === 'dms'
                ? getAutorecordText(langCode, 'dms')
                : getAutorecordText(langCode, 'allChats');
    const filterLabel = cfg.includeMode
        ? getAutorecordText(langCode, 'include')
        : getAutorecordText(langCode, 'exclude');
    const durationLabel = cfg.infinite
        ? getAutorecordText(langCode, 'infinite')
        : `${cfg.duration}s`;

    const sections = [
        {
            title: getAutorecordText(langCode, 'settingsTitle'),
            lines: [
                `⚡ ${getAutorecordText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
                `🎯 ${getAutorecordText(langCode, 'mode')}: ${modeLabel}`,
                `⏱️ ${getAutorecordText(langCode, 'duration')}: ${durationLabel}`,
                `📋 ${getAutorecordText(langCode, 'filter')}: ${filterLabel} (${cfg.numberList.length})`,
                `🔄 ${getAutorecordText(langCode, 'sessions')}: ${activeInfiniteRecordSessions.size}`,
            ],
        },
    ];

    if (includeCommands) {
        sections.push(getCommandListSection(langCode));
    }

    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, langCode = 'en') {
    const cfg = normalizeAutorecordConfig(config);
    const tag = cfg.includeMode
        ? getAutorecordText(langCode, 'include')
        : getAutorecordText(langCode, 'exclude');
    const prefix = cfg.includeMode ? '+' : '-';
    const lines = cfg.numberList.length
        ? cfg.numberList.map((n, idx) => `${prefix} ${tag} ${idx + 1}: +${n}`)
        : [`${prefix} ${tag}: ${getAutorecordText(langCode, 'none')}`];

    return buildStyledMessage(
        [{ title: `${prefix} ${tag.toUpperCase()} (${cfg.numberList.length})`, lines }],
        null,
        null,
        langCode
    );
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function resolveTargetChatJid(sock, chatId, message) {
    let target = String(chatId || '').trim();
    const isGroup = target.endsWith('@g.us');
    if (isGroup || !target) return target;

    if (message?.key?.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) {
        return String(message.key.remoteJidAlt).trim();
    }

    if (target.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(target);
            const digits = normalizeDigits(String(pn || '').split('@')[0].split(':')[0]);
            if (digits.length >= 7) return `${digits}@s.whatsapp.net`;
        } catch (e) {}
    }

    return target;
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

function getPresenceTargets(targetChatId, message) {
    const set = new Set();
    if (targetChatId) set.add(String(targetChatId).trim());
    const rawRemote = message?.key?.remoteJid;
    if (rawRemote && rawRemote !== 'status@broadcast' && !String(rawRemote).endsWith('@g.us')) {
        set.add(String(rawRemote).trim());
    }
    return Array.from(set);
}

function stopInfiniteRecording(chatId, force = false, sock = null) {
    if (!force) return false;
    const session = activeInfiniteRecordSessions.get(chatId);
    if (session) {
        if (session.intervalId) clearInterval(session.intervalId);
        const targets = Array.isArray(session.targets) && session.targets.length ? session.targets : [chatId];
        activeInfiniteRecordSessions.delete(chatId);
        sendPresenceToTargets(sock || session.sock || activeSockRef, targets, 'paused').catch(() => {});
        syncSessionCountToSupabase().catch(() => {});
        return true;
    }
    return false;
}

function stopAllInfiniteRecordings(force = false, sock = null) {
    if (!force) return 0;
    let count = 0;
    for (const [chatId, session] of Array.from(activeInfiniteRecordSessions.entries())) {
        if (session?.intervalId) clearInterval(session.intervalId);
        const targets = Array.isArray(session?.targets) && session.targets.length ? session.targets : [chatId];
        activeInfiniteRecordSessions.delete(chatId);
        sendPresenceToTargets(sock || session?.sock || activeSockRef, targets, 'paused').catch(() => {});
        count++;
    }
    if (count > 0) {
        syncSessionCountToSupabase().catch(() => {});
    }
    return count;
}

async function startInfiniteRecording(sock, chatId, message = null) {
    if (sock) activeSockRef = sock;
    const latestCfg = readAutorecordConfig();
    if (!latestCfg.enabled || !latestCfg.infinite) {
        stopAllInfiniteRecordings(true, sock);
        return false;
    }

    stopInfiniteRecording(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const pulseRecording = async () => {
        const currentCfg = readAutorecordConfig();
        if (!currentCfg.enabled || !currentCfg.infinite) {
            stopInfiniteRecording(chatId, true, sock);
            return;
        }
        for (const jid of targets) {
            try {
                await (sock || activeSockRef)?.presenceSubscribe?.(jid);
            } catch (e) {}
            try {
                await (sock || activeSockRef)?.sendPresenceUpdate?.('available', jid);
            } catch (e) {}
            try {
                await (sock || activeSockRef)?.sendPresenceUpdate?.('recording', jid);
            } catch (e) {}
        }
    };

    try {
        await pulseRecording();
    } catch (e) {}

    if (!readAutorecordConfig().enabled || !readAutorecordConfig().infinite) {
        stopInfiniteRecording(chatId, true, sock);
        return false;
    }

    const session = {
        chatId,
        targets,
        sock,
        startTime: Date.now(),
        refreshCount: 0,
    };

    session.intervalId = setInterval(async () => {
        try {
            const currentCfg = readAutorecordConfig();
            if (!currentCfg.enabled || !currentCfg.infinite) {
                stopInfiniteRecording(chatId, true, sock);
                return;
            }
            await pulseRecording();
            session.refreshCount++;
        } catch (e) {
            // Keep running unless explicitly stopped or disabled
        }
    }, INFINITE_REFRESH_MS);

    activeInfiniteRecordSessions.set(chatId, session);
    await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});
    return true;
}

async function extractSenderNumber(sock, msg, remoteJid) {
    const candidates = [
        msg?.key?.participantAlt,
        msg?.key?.remoteJidAlt,
        msg?.key?.participant,
        remoteJid,
    ].filter(Boolean);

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

    const fallback = candidates[0] || '';
    return normalizeDigits(String(fallback).split('@')[0].split(':')[0]);
}

function shouldShowRecordingWithConfig(sock, chatId, message, cfg) {
    if (!cfg.enabled) return false;
    const isGroup = String(chatId || '').endsWith('@g.us');
    if (cfg.mode === 'dms' && isGroup) return false;
    if (cfg.mode === 'groups' && !isGroup) return false;

    if (message && Array.isArray(cfg.numberList) && cfg.numberList.length > 0) {
        const rawCandidate =
            message?.key?.participantAlt ||
            message?.key?.remoteJidAlt ||
            message?.key?.participant ||
            chatId;
        const phone = normalizeDigits(String(rawCandidate || '').split('@')[0].split(':')[0]);
        if (phone.length >= 7) {
            const found = cfg.numberList.some(
                (num) => phone === num || phone.endsWith(num) || num.endsWith(phone)
            );
            return cfg.includeMode ? found : !found;
        }
    }
    return true;
}

function shouldShowRecording(chatId, message) {
    try {
        const cfg = readAutorecordConfig();
        return shouldShowRecordingWithConfig(null, chatId, message, cfg);
    } catch (e) {
        return false;
    }
}

async function handleAutorecordForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutorecordFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) {
            stopAllInfiniteRecordings(true, sock);
            return false;
        }

        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast') return false;

        const isGroup = String(targetChatId).endsWith('@g.us');
        if (cfg.mode === 'dms' && isGroup) return false;
        if (cfg.mode === 'groups' && !isGroup) return false;

        if (message && cfg.numberList.length > 0) {
            const senderNumber = await extractSenderNumber(sock, message, targetChatId);
            if (senderNumber.length >= 7) {
                const found = cfg.numberList.some(
                    (num) =>
                        senderNumber === num ||
                        senderNumber.endsWith(num) ||
                        num.endsWith(senderNumber)
                );
                const allowed = cfg.includeMode ? found : !found;
                if (!allowed) return false;
            }
        }

        if (cfg.infinite) return await startInfiniteRecording(sock, targetChatId, message);

        stopAllInfiniteRecordings(true, sock);

        const targets = getPresenceTargets(targetChatId, message);
        const duration = VALID_DURATIONS.includes(cfg.duration) ? cfg.duration : DEFAULT_DURATION;
        const refreshMs = duration <= 10 ? 2000 : 5000;
        const totalLoops = Math.floor((duration * 1000) / refreshMs);

        for (const jid of targets) {
            try { await sock.presenceSubscribe(jid); } catch (e) {}
        }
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
    } catch (e) {
        return false;
    }
}

async function handleAutorecordForCommand(sock, chatId, message) {
    return handleAutorecordForMessage(sock, chatId, '', message);
}

async function showRecordingAfterCommand(sock, chatId, message) {
    return handleAutorecordForMessage(sock, chatId, '', message);
}

function parseNumberTokens(rawArgs) {
    return cleanNumberArray(rawArgs.join(',').split(','));
}

async function autorecordCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') {
        await langManager.syncFromSupabase(uid).catch(() => {});
    }
    const langCode = resolveActiveLang(sock, message);

    if (!isCommandAllowedForLang(message, langCode)) {
        return;
    }

    const targetChatId = await resolveTargetChatJid(sock, chatId, message);
    const current = await syncAutorecordFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutorecordSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutorecordSubcommand(effectiveArgs[1], langCode);
    const cmd = getAutorecordText(langCode, 'cmdName');

    if (!first) {
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(current, true, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'status') {
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(current, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'on' || first === 'enable') {
        if (current.enabled) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutorecordText(langCode, 'alreadyEnabledTitle'),
                        getAutorecordText(langCode, 'alreadyEnabledLine'),
                        `.${cmd} ${getAutorecordText(langCode, 'cmdOff')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutorecordConfig({ ...current, enabled: true }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        if (updated.infinite && shouldShowRecordingWithConfig(sock, targetChatId, null, updated)) {
            await startInfiniteRecording(sock, targetChatId, message);
        }
        return;
    }

    if (first === 'off' || first === 'disable') {
        stopAllInfiniteRecordings(true, sock);
        if (!current.enabled) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutorecordText(langCode, 'alreadyDisabledTitle'),
                        getAutorecordText(langCode, 'alreadyDisabledLine'),
                        `.${cmd} ${getAutorecordText(langCode, 'cmdOn')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutorecordConfig(
            { ...current, enabled: false, infinite: false },
            uid
        );
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'mode') {
        if (!['all', 'dms', 'groups'].includes(second)) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        'INVALID MODE',
                        'Choose all, dms, or groups',
                        `.${cmd} ${getAutorecordText(langCode, 'cmdMode')} ${getAutorecordText(langCode, 'cmdAll')}|${getAutorecordText(langCode, 'cmdDms')}|${getAutorecordText(langCode, 'cmdGroups')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        if (current.mode === second) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutorecordText(langCode, 'alreadySetTitle'),
                        second.toUpperCase(),
                        `.${cmd} ${getAutorecordText(langCode, 'cmdStatus')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutorecordConfig({ ...current, mode: second }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'duration') {
        if (second === 'infinite') {
            if (current.infinite) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutorecordText(langCode, 'alreadySetTitle'),
                            getAutorecordText(langCode, 'infinite'),
                            `.${cmd} ${getAutorecordText(langCode, 'cmdDuration')} 5|10|20|30`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutorecordConfig(
                { ...current, infinite: true },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            if (updated.enabled && shouldShowRecordingWithConfig(sock, targetChatId, null, updated)) {
                await startInfiniteRecording(sock, targetChatId, message);
            }
            return;
        }

        const dur = parseInt(second, 10);
        if (!VALID_DURATIONS.includes(dur)) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        'INVALID DURATION',
                        'Use 5, 10, 20, 30, or infinite',
                        `.${cmd} ${getAutorecordText(langCode, 'cmdDuration')} 5|10|20|30`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        stopAllInfiniteRecordings(true, sock);
        if (current.duration === dur && !current.infinite) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutorecordText(langCode, 'alreadySetTitle'),
                        `${dur}s`,
                        `.${cmd} ${getAutorecordText(langCode, 'cmdStatus')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutorecordConfig(
            { ...current, duration: dur, infinite: false },
            uid
        );
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'include' || first === 'exclude') {
        const isInc = first === 'include';
        const subKey = isInc ? 'cmdInclude' : 'cmdExclude';
        if (second === 'add') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutorecordText(langCode, 'missingNumTitle'),
                            getAutorecordText(langCode, 'missingNumLine'),
                            `.${cmd} ${getAutorecordText(langCode, subKey)} ${getAutotypingText ? getAutorecordText(langCode, 'cmdAdd') : 'add'} 2347012345678`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const existingSet = new Set(current.numberList || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            if (!newNums.length && current.includeMode === isInc) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutorecordText(langCode, 'alreadyAddedTitle'),
                            nums.map((n) => `+${n}`).join(', '),
                            getAutorecordText(langCode, 'alreadyInListTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutorecordConfig(
                {
                    ...current,
                    includeMode: isInc,
                    numberList: [...(current.numberList || []), ...newNums],
                },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatNumberListCard(updated, langCode) },
                { quoted: message }
            );
            return;
        }

        if (second === 'remove' || second === 'del' || second === 'delete') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutorecordText(langCode, 'missingNumTitle'),
                            getAutorecordText(langCode, 'missingNumLine'),
                            `.${cmd} ${getAutorecordText(langCode, subKey)} ${getAutorecordText(langCode, 'cmdRemove')} 2347012345678`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const removeSet = new Set(nums);
            const updated = saveAutorecordConfig(
                {
                    ...current,
                    includeMode: isInc,
                    numberList: (current.numberList || []).filter((n) => !removeSet.has(n)),
                },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatNumberListCard(updated, langCode) },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutorecordConfig({ ...current, includeMode: isInc }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (['list', 'includelist', 'excludelist', 'numbers'].includes(first)) {
        await sock.sendMessage(
            chatId,
            { text: formatNumberListCard(current, langCode) },
            { quoted: message }
        );
        return;
    }

    if (['clear', 'includeclear', 'excludeclear'].includes(first)) {
        if (!(current.numberList || []).length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutorecordText(langCode, 'alreadyEmptyTitle'),
                        getAutorecordText(langCode, 'listEmptyTip'),
                        `.${cmd} ${getAutorecordText(langCode, 'cmdInclude')} ${getAutorecordText(langCode, 'cmdAdd')} 2347012345678`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutorecordConfig({ ...current, numberList: [] }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatNumberListCard(updated, langCode) },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        { text: formatStatusCard(current, true, langCode) },
        { quoted: message }
    );
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutorecordConfig,
    readAutorecordConfig,
    isAutorecordEnabled,
    saveAutorecordConfig,
    shouldShowRecording,
    handleAutorecordForMessage,
    handleAutorecordForCommand,
    showRecordingAfterCommand,
    stopInfiniteRecording,
    stopAllInfiniteRecordings,
    startInfiniteRecording,
    autorecordCommand,
};
