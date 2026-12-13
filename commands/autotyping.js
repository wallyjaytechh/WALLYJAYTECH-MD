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

let autotypingLangMod = null;
try {
    autotypingLangMod = require('../language/autotyping_lang');
} catch (e) {}

let botSettings = {};
try {
    botSettings = require('../settings');
} catch (e) {}

const SUPPORTED_LANGUAGES = autotypingLangMod?.SUPPORTED_LANGUAGES || { en: true };
const isRtlLang =
    typeof autotypingLangMod?.isRtlLang === 'function'
        ? autotypingLangMod.isRtlLang
        : (code) => ['ar', 'he', 'fa', 'ur'].includes(String(code || '').toLowerCase());

const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const INFINITE_REFRESH_MS = 6000;

const EN_TEXT = {
    cmdName: 'autotyping',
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
    settingsTitle: 'AUTO-TYPING SETTINGS',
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
    alreadyEnabledLine: 'Auto-Typing is already ON',
    alreadyDisabledTitle: 'ALREADY DISABLED',
    alreadyDisabledLine: 'Auto-Typing is already OFF',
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

function getAutotypingText(langCode, key) {
    if (typeof autotypingLangMod?.getAutotypingText === 'function') {
        const val = autotypingLangMod.getAutotypingText(langCode, key);
        if (val) return val;
    }
    return EN_TEXT[key] || key;
}

function resolveAutotypingSubcommand(token, langCode = 'en') {
    if (typeof autotypingLangMod?.resolveAutotypingSubcommand === 'function') {
        const mapped = autotypingLangMod.resolveAutotypingSubcommand(token, langCode);
        if (mapped) return mapped;
    }
    return normalizeToken(token);
}

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autotyping.json');
const activeInfiniteTypingSessions = new Map();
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
    const expectedCmd = normalizeToken(getAutotypingText(langCode, 'cmdName'));

    if (normalizedInput === expectedCmd) {
        return true;
    }

    if (normalizedInput === 'autotyping' && (langCode === 'en' || langCode === 'pcm')) {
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

function normalizeAutotypingConfig(raw = {}) {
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

function readAutotypingConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return normalizeAutotypingConfig(parsed);
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutotypingEnabled() {
    return Boolean(readAutotypingConfig().enabled);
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

        const count = activeInfiniteTypingSessions.size;
        const existingCfg =
            existingControls.autotypingConfig && typeof existingControls.autotypingConfig === 'object'
                ? existingControls.autotypingConfig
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
                        autotypingActiveSessions: count,
                        autotypingConfig: {
                            ...existingCfg,
                            activeSessions: count,
                        },
                    },
                }),
            }
        );
    } catch (e) {}
}

async function pushAutotypingToSupabase(normalized, userIdOverride = null) {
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

        const count = activeInfiniteTypingSessions.size;
        const nextControls = {
            ...existingControls,
            autotyping: normalized.enabled,
            autotypingMode: normalized.mode,
            autotypingDuration: normalized.duration,
            autotypingInfinite: normalized.infinite,
            autotypingIncludeMode: normalized.includeMode,
            autotypingNumberList: normalized.numberList,
            autotypingActiveSessions: count,
            autotypingConfig: {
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
        console.error('autotyping push error:', e.message);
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

function saveAutotypingConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutotypingConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    if (!normalized.enabled || !normalized.infinite) {
        stopAllInfiniteTyping(true, activeSockRef);
    }
    pushAutotypingToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 2000;

async function syncAutotypingFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }

    const localCfg = readAutotypingConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        if (!localCfg.enabled || !localCfg.infinite) {
            stopAllInfiniteTyping(true, sock || activeSockRef);
        }
        return localCfg;
    }
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);

    if (!supabaseUrl || !supabaseKey || !userId) {
        if (!localCfg.enabled || !localCfg.infinite) {
            stopAllInfiniteTyping(true, sock || activeSockRef);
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
        const remoteAt = remoteControls?.autotypingConfig;
        if (remoteAt && typeof remoteAt === 'object') {
            const normalizedRemote = normalizeAutotypingConfig({
                ...remoteAt,
                enabled:
                    typeof remoteAt.enabled === 'boolean'
                        ? remoteAt.enabled
                        : Boolean(remoteControls?.autotyping),
                mode: remoteAt.mode || remoteControls?.autotypingMode || 'all',
                duration: remoteAt.duration ?? remoteControls?.autotypingDuration ?? DEFAULT_DURATION,
                infinite:
                    typeof remoteAt.infinite === 'boolean'
                        ? remoteAt.infinite
                        : Boolean(remoteControls?.autotypingInfinite),
                includeMode:
                    typeof remoteAt.includeMode === 'boolean'
                        ? remoteAt.includeMode
                        : Boolean(remoteControls?.autotypingIncludeMode),
                numberList: Array.isArray(remoteAt.numberList)
                    ? remoteAt.numberList
                    : remoteControls?.autotypingNumberList || [],
            });
            if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
                writeConfigDiskOnly(normalizedRemote);
            }
            if (!normalizedRemote.enabled || !normalizedRemote.infinite) {
                stopAllInfiniteTyping(true, sock || activeSockRef);
            }
            return normalizedRemote;
        }
    } catch (e) {
        console.error('autotyping sync error:', e.message);
    }

    if (!localCfg.enabled || !localCfg.infinite) {
        stopAllInfiniteTyping(true, sock || activeSockRef);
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
    const sign = isOn ? getAutotypingText(langCode, 'onSign') : getAutotypingText(langCode, 'offSign');
    const word = isOn ? getAutotypingText(langCode, 'on') : getAutotypingText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutotypingText(langCode, 'cmdName');
    const onWord = getAutotypingText(langCode, 'cmdOn');
    const offWord = getAutotypingText(langCode, 'cmdOff');
    const modeWord = getAutotypingText(langCode, 'cmdMode');
    const durWord = getAutotypingText(langCode, 'cmdDuration');
    const infWord = getAutotypingText(langCode, 'cmdInfinite');
    const allWord = getAutotypingText(langCode, 'cmdAll');
    const dmsWord = getAutotypingText(langCode, 'cmdDms');
    const grpWord = getAutotypingText(langCode, 'cmdGroups');
    const incWord = getAutotypingText(langCode, 'cmdInclude');
    const excWord = getAutotypingText(langCode, 'cmdExclude');
    const addWord = getAutotypingText(langCode, 'cmdAdd');
    const remWord = getAutotypingText(langCode, 'cmdRemove');
    const listWord = getAutotypingText(langCode, 'cmdList');
    const statusWord = getAutotypingText(langCode, 'cmdStatus');

    return {
        title: getAutotypingText(langCode, 'cmdsTitle'),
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
    const cfg = normalizeAutotypingConfig(config);
    const modeLabel =
        cfg.mode === 'groups'
            ? getAutotypingText(langCode, 'groups')
            : cfg.mode === 'dms'
                ? getAutotypingText(langCode, 'dms')
                : getAutotypingText(langCode, 'allChats');
    const filterLabel = cfg.includeMode
        ? getAutotypingText(langCode, 'include')
        : getAutotypingText(langCode, 'exclude');
    const durationLabel = cfg.infinite
        ? getAutotypingText(langCode, 'infinite')
        : `${cfg.duration}s`;

    const sections = [
        {
            title: getAutotypingText(langCode, 'settingsTitle'),
            lines: [
                `⚡ ${getAutotypingText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
                `🎯 ${getAutotypingText(langCode, 'mode')}: ${modeLabel}`,
                `⏱️ ${getAutotypingText(langCode, 'duration')}: ${durationLabel}`,
                `📋 ${getAutotypingText(langCode, 'filter')}: ${filterLabel} (${cfg.numberList.length})`,
                `🔄 ${getAutotypingText(langCode, 'sessions')}: ${activeInfiniteTypingSessions.size}`,
            ],
        },
    ];

    if (includeCommands) {
        sections.push(getCommandListSection(langCode));
    }

    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, langCode = 'en') {
    const cfg = normalizeAutotypingConfig(config);
    const tag = cfg.includeMode
        ? getAutotypingText(langCode, 'include')
        : getAutotypingText(langCode, 'exclude');
    const prefix = cfg.includeMode ? '+' : '-';
    const lines = cfg.numberList.length
        ? cfg.numberList.map((n, idx) => `${prefix} ${tag} ${idx + 1}: +${n}`)
        : [`${prefix} ${tag}: ${getAutotypingText(langCode, 'none')}`];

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

function stopInfiniteTyping(chatId, force = false, sock = null) {
    if (!force) return false;
    const session = activeInfiniteTypingSessions.get(chatId);
    if (session) {
        if (session.intervalId) clearInterval(session.intervalId);
        const targets = Array.isArray(session.targets) && session.targets.length ? session.targets : [chatId];
        activeInfiniteTypingSessions.delete(chatId);
        sendPresenceToTargets(sock || session.sock || activeSockRef, targets, 'paused').catch(() => {});
        syncSessionCountToSupabase().catch(() => {});
        return true;
    }
    return false;
}

function stopAllInfiniteTyping(force = false, sock = null) {
    if (!force) return 0;
    let count = 0;
    for (const [chatId, session] of Array.from(activeInfiniteTypingSessions.entries())) {
        if (session?.intervalId) clearInterval(session.intervalId);
        const targets = Array.isArray(session?.targets) && session.targets.length ? session.targets : [chatId];
        activeInfiniteTypingSessions.delete(chatId);
        sendPresenceToTargets(sock || session?.sock || activeSockRef, targets, 'paused').catch(() => {});
        count++;
    }
    if (count > 0) {
        syncSessionCountToSupabase().catch(() => {});
    }
    return count;
}

async function startInfiniteTyping(sock, chatId, message = null) {
    if (sock) activeSockRef = sock;
    const latestCfg = readAutotypingConfig();
    if (!latestCfg.enabled || !latestCfg.infinite) {
        stopAllInfiniteTyping(true, sock);
        return false;
    }

    stopInfiniteTyping(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const pulseComposing = async () => {
        const currentCfg = readAutotypingConfig();
        if (!currentCfg.enabled || !currentCfg.infinite) {
            stopInfiniteTyping(chatId, true, sock);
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
                await (sock || activeSockRef)?.sendPresenceUpdate?.('composing', jid);
            } catch (e) {}
        }
    };

    try {
        await pulseComposing();
    } catch (e) {}

    if (!readAutotypingConfig().enabled || !readAutotypingConfig().infinite) {
        stopInfiniteTyping(chatId, true, sock);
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
            const currentCfg = readAutotypingConfig();
            if (!currentCfg.enabled || !currentCfg.infinite) {
                stopInfiniteTyping(chatId, true, sock);
                return;
            }
            await pulseComposing();
            session.refreshCount++;
        } catch (e) {
            // Keep running unless explicitly stopped or disabled
        }
    }, INFINITE_REFRESH_MS);

    activeInfiniteTypingSessions.set(chatId, session);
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

function shouldShowTypingWithConfig(sock, chatId, message, cfg) {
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

function shouldShowTyping(chatId, message) {
    try {
        const cfg = readAutotypingConfig();
        return shouldShowTypingWithConfig(null, chatId, message, cfg);
    } catch (e) {
        return false;
    }
}

async function handleAutotypingForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutotypingFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) {
            stopAllInfiniteTyping(true, sock);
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

        if (cfg.infinite) return await startInfiniteTyping(sock, targetChatId, message);

        stopAllInfiniteTyping(true, sock);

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
        await sendPresenceToTargets(sock, targets, 'composing');

        for (let i = 0; i < totalLoops; i++) {
            await delay(refreshMs);
            const liveCfg = readAutotypingConfig();
            if (!liveCfg.enabled || liveCfg.infinite) {
                await sendPresenceToTargets(sock, targets, 'paused');
                return false;
            }
            await sendPresenceToTargets(sock, targets, 'composing');
        }
        await delay(1000);
        await sendPresenceToTargets(sock, targets, 'paused');
        return true;
    } catch (e) {
        return false;
    }
}

async function handleAutotypingForCommand(sock, chatId, message) {
    return handleAutotypingForMessage(sock, chatId, '', message);
}

async function showTypingAfterCommand(sock, chatId, message) {
    return handleAutotypingForMessage(sock, chatId, '', message);
}

function parseNumberTokens(rawArgs) {
    return cleanNumberArray(rawArgs.join(',').split(','));
}

async function autotypingCommand(sock, chatId, message, args = [], userArgs = []) {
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
    const current = await syncAutotypingFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutotypingSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutotypingSubcommand(effectiveArgs[1], langCode);
    const cmd = getAutotypingText(langCode, 'cmdName');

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
                        getAutotypingText(langCode, 'alreadyEnabledTitle'),
                        getAutotypingText(langCode, 'alreadyEnabledLine'),
                        `.${cmd} ${getAutotypingText(langCode, 'cmdOff')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutotypingConfig({ ...current, enabled: true }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        if (updated.infinite && shouldShowTypingWithConfig(sock, targetChatId, null, updated)) {
            await startInfiniteTyping(sock, targetChatId, message);
        }
        return;
    }

    if (first === 'off' || first === 'disable') {
        stopAllInfiniteTyping(true, sock);
        if (!current.enabled) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutotypingText(langCode, 'alreadyDisabledTitle'),
                        getAutotypingText(langCode, 'alreadyDisabledLine'),
                        `.${cmd} ${getAutotypingText(langCode, 'cmdOn')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutotypingConfig(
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
                        `.${cmd} ${getAutotypingText(langCode, 'cmdMode')} ${getAutotypingText(langCode, 'cmdAll')}|${getAutotypingText(langCode, 'cmdDms')}|${getAutotypingText(langCode, 'cmdGroups')}`,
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
                        getAutotypingText(langCode, 'alreadySetTitle'),
                        second.toUpperCase(),
                        `.${cmd} ${getAutotypingText(langCode, 'cmdStatus')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutotypingConfig({ ...current, mode: second }, uid);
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
                            getAutotypingText(langCode, 'alreadySetTitle'),
                            getAutotypingText(langCode, 'infinite'),
                            `.${cmd} ${getAutotypingText(langCode, 'cmdDuration')} 5|10|20|30`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutotypingConfig(
                { ...current, infinite: true },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            if (updated.enabled && shouldShowTypingWithConfig(sock, targetChatId, null, updated)) {
                await startInfiniteTyping(sock, targetChatId, message);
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
                        `.${cmd} ${getAutotypingText(langCode, 'cmdDuration')} 5|10|20|30`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        stopAllInfiniteTyping(true, sock);
        if (current.duration === dur && !current.infinite) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutotypingText(langCode, 'alreadySetTitle'),
                        `${dur}s`,
                        `.${cmd} ${getAutotypingText(langCode, 'cmdStatus')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutotypingConfig(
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
                            getAutotypingText(langCode, 'missingNumTitle'),
                            getAutotypingText(langCode, 'missingNumLine'),
                            `.${cmd} ${getAutotypingText(langCode, subKey)} ${getAutotypingText(langCode, 'cmdAdd')} 2347012345678`,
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
                            getAutotypingText(langCode, 'alreadyAddedTitle'),
                            nums.map((n) => `+${n}`).join(', '),
                            getAutotypingText(langCode, 'alreadyInListTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutotypingConfig(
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
                            getAutotypingText(langCode, 'missingNumTitle'),
                            getAutotypingText(langCode, 'missingNumLine'),
                            `.${cmd} ${getAutotypingText(langCode, subKey)} ${getAutotypingText(langCode, 'cmdRemove')} 2347012345678`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const removeSet = new Set(nums);
            const updated = saveAutotypingConfig(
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

        const updated = saveAutotypingConfig({ ...current, includeMode: isInc }, uid);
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
                        getAutotypingText(langCode, 'alreadyEmptyTitle'),
                        getAutotypingText(langCode, 'listEmptyTip'),
                        `.${cmd} ${getAutotypingText(langCode, 'cmdInclude')} ${getAutotypingText(langCode, 'cmdAdd')} 2347012345678`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutotypingConfig({ ...current, numberList: [] }, uid);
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
    normalizeAutotypingConfig,
    readAutotypingConfig,
    isAutotypingEnabled,
    saveAutotypingConfig,
    shouldShowTyping,
    handleAutotypingForMessage,
    handleAutotypingForCommand,
    showTypingAfterCommand,
    stopInfiniteTyping,
    stopAllInfiniteTyping,
    startInfiniteTyping,
    autotypingCommand,
};
