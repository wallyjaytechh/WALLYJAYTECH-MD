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

const EN_TEXT = {
    cmdName: 'autotyping',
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
    ownerOnlyTitle: 'OWNER ONLY',
    ownerOnlyLine: 'Only owner/sudo can use this',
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
const MAX_CARD_LINE_LEN = 34;
const RLM = '\u200F';
const DEFAULT_DURATION = 60;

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
    const expectedCmd = getAutotypingText(langCode, 'cmdName');
    const normalized = normalizeToken(withoutPrefix);
    return normalized === normalizeToken(expectedCmd) || normalized === 'autotyping';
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
    const duration =
        Number.isFinite(parsedDur) && parsedDur >= 5 && parsedDur <= 120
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

        const nextControls = {
            ...existingControls,
            autotyping: normalized.enabled,
            autotypingMode: normalized.mode,
            autotypingDuration: normalized.duration,
            autotypingInfinite: normalized.infinite,
            autotypingIncludeMode: normalized.includeMode,
            autotypingNumberList: normalized.numberList,
            autotypingConfig: normalized,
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
    pushAutotypingToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 5000;

async function syncAutotypingFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }

    const localCfg = readAutotypingConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        return localCfg;
    }
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);

    if (!supabaseUrl || !supabaseKey || !userId) {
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
            return normalizedRemote;
        }
    } catch (e) {
        console.error('autotyping sync error:', e.message);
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
    return {
        title: getAutotypingText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} on / off`,
            `• .${cmd} mode all|dms|groups`,
            `• .${cmd} duration <5-120>`,
            `• .${cmd} infinite on|off|stop`,
            `• .${cmd} include add|remove`,
            `• .${cmd} exclude add|remove`,
            `• .${cmd} list / status`,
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

    const sections = [
        {
            title: getAutotypingText(langCode, 'settingsTitle'),
            lines: [
                `⚡ ${getAutotypingText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
                `🎯 ${getAutotypingText(langCode, 'mode')}: ${modeLabel}`,
                `⏱️ ${getAutotypingText(langCode, 'duration')}: ${cfg.infinite ? 'Infinite' : `${cfg.duration}s`}`,
                `♾️ ${getAutotypingText(langCode, 'infinite')}: ${formatBoolWithSign(cfg.infinite, langCode)}`,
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

function stopInfiniteTyping(chatId) {
    const session = activeInfiniteTypingSessions.get(chatId);
    if (session && session.intervalId) {
        clearInterval(session.intervalId);
        activeInfiniteTypingSessions.delete(chatId);
        return true;
    }
    return false;
}

function stopAllInfiniteTyping() {
    let count = 0;
    for (const [chatId, session] of activeInfiniteTypingSessions.entries()) {
        clearInterval(session.intervalId);
        activeInfiniteTypingSessions.delete(chatId);
        count++;
    }
    return count;
}

async function startInfiniteTyping(sock, chatId) {
    stopInfiniteTyping(chatId);
    try {
        await sock.presenceSubscribe(chatId);
        await delay(200);
        await sock.sendPresenceUpdate('available', chatId);
        await delay(300);
        await sock.sendPresenceUpdate('composing', chatId);
        const session = { chatId, startTime: Date.now(), refreshCount: 0 };
        session.intervalId = setInterval(async () => {
            try {
                await sock.sendPresenceUpdate('composing', chatId);
                session.refreshCount++;
            } catch (e) {
                stopInfiniteTyping(chatId);
            }
        }, 10000);
        activeInfiniteTypingSessions.set(chatId, session);
        return true;
    } catch (e) {
        return false;
    }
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
        const cfg = await syncAutotypingFromSupabaseIfAvailable(sock, false);
        if (!cfg.enabled) return false;

        const isGroup = String(chatId || '').endsWith('@g.us');
        if (cfg.mode === 'dms' && isGroup) return false;
        if (cfg.mode === 'groups' && !isGroup) return false;

        if (message && cfg.numberList.length > 0) {
            const senderNumber = await extractSenderNumber(sock, message, chatId);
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

        if (cfg.infinite) return await startInfiniteTyping(sock, chatId);

        const duration = cfg.duration || DEFAULT_DURATION;
        const refreshMs = duration <= 10 ? 2000 : 5000;
        const totalLoops = Math.floor((duration * 1000) / refreshMs);
        await sock.presenceSubscribe(chatId);
        await delay(200);
        await sock.sendPresenceUpdate('composing', chatId);
        for (let i = 0; i < totalLoops; i++) {
            await delay(refreshMs);
            await sock.sendPresenceUpdate('composing', chatId);
        }
        await delay(1000);
        await sock.sendPresenceUpdate('paused', chatId);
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

    const current = await syncAutotypingFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutotypingSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutotypingSubcommand(effectiveArgs[1], langCode);
    const restArgs = effectiveArgs.slice(1);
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
                        `.${cmd} off`,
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
        if (updated.infinite && shouldShowTypingWithConfig(sock, chatId, null, updated)) {
            await startInfiniteTyping(sock, chatId);
        }
        return;
    }

    if (first === 'off' || first === 'disable') {
        if (!current.enabled) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutotypingText(langCode, 'alreadyDisabledTitle'),
                        getAutotypingText(langCode, 'alreadyDisabledLine'),
                        `.${cmd} on`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        stopAllInfiniteTyping();
        const updated = saveAutotypingConfig(
            { ...current, enabled: false, infinite: false, duration: DEFAULT_DURATION },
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
                        `.${cmd} mode all|dms|groups`,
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
                        `.${cmd} status`,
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
                            'Infinite',
                            `.${cmd} infinite off`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutotypingConfig(
                { ...current, infinite: true, duration: DEFAULT_DURATION },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            if (updated.enabled && shouldShowTypingWithConfig(sock, chatId, null, updated)) {
                await startInfiniteTyping(sock, chatId);
            }
            return;
        }

        const dur = parseInt(second, 10);
        if (isNaN(dur) || dur < 5 || dur > 120) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        'INVALID DURATION',
                        'Use 5-120 seconds or infinite',
                        `.${cmd} duration 30`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        if (current.duration === dur && !current.infinite) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutotypingText(langCode, 'alreadySetTitle'),
                        `${dur}s`,
                        `.${cmd} status`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        stopAllInfiniteTyping();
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

    if (first === 'infinite') {
        if (second === 'on') {
            if (current.infinite) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutotypingText(langCode, 'alreadySetTitle'),
                            'Infinite ON',
                            `.${cmd} infinite off`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutotypingConfig(
                { ...current, infinite: true, duration: DEFAULT_DURATION },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            if (updated.enabled && shouldShowTypingWithConfig(sock, chatId, null, updated)) {
                await startInfiniteTyping(sock, chatId);
            }
            return;
        }
        if (second === 'off') {
            if (!current.infinite) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutotypingText(langCode, 'alreadySetTitle'),
                            'Infinite OFF',
                            `.${cmd} infinite on`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            stopAllInfiniteTyping();
            const updated = saveAutotypingConfig(
                { ...current, infinite: false, duration: DEFAULT_DURATION },
                uid
            );
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            return;
        }
        if (second === 'stop') {
            stopAllInfiniteTyping();
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(current, false, langCode) },
                { quoted: message }
            );
            return;
        }
    }

    if (first === 'include' || first === 'exclude') {
        const isInc = first === 'include';
        if (second === 'add') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutotypingText(langCode, 'missingNumTitle'),
                            getAutotypingText(langCode, 'missingNumLine'),
                            `.${cmd} ${first} add 2347012345678`,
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
                            `.${cmd} ${first} remove 2347012345678`,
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
                        `.${cmd} include add 2347012345678`,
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
