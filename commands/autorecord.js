const fs = require('fs');
const path = require('path');
const {
    SUPPORTED_LANGUAGES,
    isRtlLang,
    getAutorecordText,
    resolveAutorecordSubcommand,
} = require('../language/autorecord_lang');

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
const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const INFINITE_REFRESH_MS = 6000;
const RLM = '\u200F';

const activeInfiniteRecordSessions = new Map();
let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;

const DEFAULT_CONFIG = {
    enabled: false,
    mode: 'all',
    duration: DEFAULT_DURATION,
    infinite: false,
    allChats: true,
    groups: true,
    dms: true,
    filterType: 'include', // 'include' | 'exclude'
    includeMode: true,
    numberList: [],
    includeNumbers: [],
    excludeNumbers: [],
};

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
    const filterType =
        raw.filterType === 'exclude'
            ? 'exclude'
            : raw.filterType === 'include'
                ? 'include'
                : typeof raw.includeMode === 'boolean'
                    ? (raw.includeMode ? 'include' : 'exclude')
                    : 'include';

    const legacyList = cleanNumberArray(raw.numberList);
    const rawInclude = cleanNumberArray(raw.includeNumbers);
    const rawExclude = cleanNumberArray(raw.excludeNumbers);

    const includeNumbers =
        rawInclude.length > 0 || Array.isArray(raw.includeNumbers)
            ? rawInclude
            : (filterType === 'include' ? legacyList : []);

    const excludeNumbers =
        rawExclude.length > 0 || Array.isArray(raw.excludeNumbers)
            ? rawExclude
            : (filterType === 'exclude' ? legacyList : []);

    let allChats = typeof raw.allChats === 'boolean' ? raw.allChats : true;
    let groups = typeof raw.groups === 'boolean' ? raw.groups : true;
    let dms = typeof raw.dms === 'boolean' ? raw.dms : true;

    if (typeof raw.allChats !== 'boolean' && raw.mode) {
        if (raw.mode === 'groups') {
            allChats = false;
            groups = true;
            dms = false;
        } else if (raw.mode === 'dms') {
            allChats = false;
            groups = false;
            dms = true;
        } else {
            allChats = true;
            groups = true;
            dms = true;
        }
    }

    const mode =
        !allChats && groups && !dms
            ? 'groups'
            : !allChats && !groups && dms
                ? 'dms'
                : 'all';

    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur) ? parsedDur : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        mode,
        duration,
        infinite,
        allChats,
        groups,
        dms,
        filterType,
        includeMode: filterType === 'include',
        numberList: filterType === 'include' ? includeNumbers : excludeNumbers,
        includeNumbers,
        excludeNumbers,
    };
}

function readAutorecordConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            return normalizeAutorecordConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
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

async function pushAutorecordToSupabase(normalized, userIdOverride = null) {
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
            autorecordConfig: { ...normalized, activeSessions: count },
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

async function syncSessionCountToSupabase(userIdOverride = null) {
    const normalized = readAutorecordConfig();
    await pushAutorecordToSupabase(normalized, userIdOverride);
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
    if (!normalized.enabled || !normalized.infinite) {
        stopAllInfiniteRecordings(true, activeSockRef);
    }
    pushAutorecordToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 3000;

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
        const res = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
        );
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        const remoteAr = remoteControls?.autorecordConfig;
        if (remoteAr && typeof remoteAr === 'object') {
            const normalizedRemote = normalizeAutorecordConfig({
                ...remoteAr,
                enabled: typeof remoteAr.enabled === 'boolean' ? remoteAr.enabled : Boolean(remoteControls?.autorecord),
                mode: remoteAr.mode || remoteControls?.autorecordMode || 'all',
                duration: remoteAr.duration ?? remoteControls?.autorecordDuration ?? DEFAULT_DURATION,
                infinite: typeof remoteAr.infinite === 'boolean' ? remoteAr.infinite : Boolean(remoteControls?.autorecordInfinite),
                includeMode: typeof remoteAr.includeMode === 'boolean' ? remoteAr.includeMode : Boolean(remoteControls?.autorecordIncludeMode),
                numberList: Array.isArray(remoteAr.numberList) ? remoteAr.numberList : remoteControls?.autorecordNumberList || [],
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

    if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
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
    return buildStyledMessage([{ title: `⚠️ ${title}`, lines: [statusLine, '', `💡 ${tipLine}`] }], null, null, langCode);
}

function formatUsageCard(title, detailLine, syntaxLine, langCode = 'en') {
    return buildStyledMessage([{ title: `✕ ${title}`, lines: [detailLine, `• ${syntaxLine}`] }], null, null, langCode);
}

function formatBoolWithSign(isOn, langCode = 'en') {
    const sign = isOn ? (getAutorecordText(langCode, 'onSign') || '✓') : (getAutorecordText(langCode, 'offSign') || '✕');
    const word = isOn ? getAutorecordText(langCode, 'on') : getAutorecordText(langCode, 'off');
    return `${sign} ${word}`;
}

function markCmd(isActive, text) {
    return `${isActive ? '▪' : '•'} ${text}`;
}

function getCommandListSection(config, langCode = 'en') {
    const cfg = normalizeAutorecordConfig(config);
    const cmd = getAutorecordText(langCode, 'cmdName');
    const onCmd = getAutorecordText(langCode, 'cmdOn');
    const offCmd = getAutorecordText(langCode, 'cmdOff');
    const modeCmd = getAutorecordText(langCode, 'cmdMode') || 'mode';
    const durCmd = getAutorecordText(langCode, 'cmdDuration') || 'duration';
    const infCmd = getAutorecordText(langCode, 'cmdInfinite') || 'infinite';
    const allCmd = getAutorecordText(langCode, 'cmdAll');
    const groupsCmd = getAutorecordText(langCode, 'cmdGroups');
    const dmsCmd = getAutorecordText(langCode, 'cmdDms');
    const incCmd = getAutorecordText(langCode, 'cmdInc') || 'inc';
    const excCmd = getAutorecordText(langCode, 'cmdExc') || 'exc';
    const addCmd = getAutorecordText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordText(langCode, 'cmdRemove');
    const clearCmd = getAutorecordText(langCode, 'cmdClear');
    const listCmd = getAutorecordText(langCode, 'cmdList');
    const statusCmd = getAutorecordText(langCode, 'cmdStatus');
    const numsHint = getAutorecordText(langCode, 'numsHint') || '<numbers>';
    const numHint = getAutorecordText(langCode, 'numHint') || '<number>';

    return {
        title: getAutorecordText(langCode, 'cmdsTitle'),
        lines: [
            markCmd(cfg.enabled, `.${cmd} ${onCmd}`),
            markCmd(!cfg.enabled, `.${cmd} ${offCmd}`),
            markCmd(cfg.enabled && cfg.mode === 'all', `.${cmd} ${modeCmd} ${allCmd}`),
            markCmd(cfg.enabled && cfg.mode === 'groups', `.${cmd} ${modeCmd} ${groupsCmd}`),
            markCmd(cfg.enabled && cfg.mode === 'dms', `.${cmd} ${modeCmd} ${dmsCmd}`),
            markCmd(cfg.enabled && !cfg.infinite && cfg.duration === 5, `.${cmd} ${durCmd} 5`),
            markCmd(cfg.enabled && !cfg.infinite && cfg.duration === 10, `.${cmd} ${durCmd} 10`),
            markCmd(cfg.enabled && !cfg.infinite && cfg.duration === 20, `.${cmd} ${durCmd} 20`),
            markCmd(cfg.enabled && !cfg.infinite && cfg.duration === 30, `.${cmd} ${durCmd} 30`),
            markCmd(cfg.enabled && cfg.infinite, `.${cmd} ${durCmd} ${infCmd}`),
            markCmd(cfg.filterType === 'include', `.${cmd} +${incCmd} ${numsHint}`),
            markCmd(cfg.filterType === 'exclude', `.${cmd} -${excCmd} ${numsHint}`),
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
    const durLabel = cfg.infinite
        ? (getAutorecordText(langCode, 'infinite') || 'Infinite')
        : `${cfg.duration}s`;
    const filterLabel =
        cfg.filterType === 'exclude'
            ? getAutorecordText(langCode, 'exclude')
            : getAutorecordText(langCode, 'include');

    const clearedLabel =
        clearedTarget === 'exclude'
            ? getAutorecordText(langCode, 'exclude')
            : clearedTarget === 'include'
                ? getAutorecordText(langCode, 'include')
                : null;

    const lines = [
        `⚡ ${getAutorecordText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `⏱️ ${getAutorecordText(langCode, 'duration') || 'Duration'}: ${durLabel}`,
        `🌐 ${getAutorecordText(langCode, 'allChats')}: ${formatBoolWithSign(cfg.allChats, langCode)}`,
        `👥 ${getAutorecordText(langCode, 'groups')}: ${formatBoolWithSign(cfg.groups, langCode)}`,
        `💬 ${getAutorecordText(langCode, 'dms')}: ${formatBoolWithSign(cfg.dms, langCode)}`,
        `📋 ${getAutorecordText(langCode, 'filter')}: ${filterLabel}`,
        `🔄 ${getAutorecordText(langCode, 'sessions') || 'Sessions'}: ${activeInfiniteRecordSessions.size}`,
    ];

    if (clearedLabel) {
        lines.push(`🗑️ Cleared: ${clearedLabel} (0)`);
    }

    lines.push(
        `➕ ${getAutorecordText(langCode, 'inc') || 'Inc'}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutorecordText(langCode, 'exc') || 'Exc'}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`
    );

    const sections = [{ title: getAutorecordText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(cfg, langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutorecordConfig(config);
    const sections = [];
    const incTag = getAutorecordText(langCode, 'inc') || 'Inc';
    const excTag = getAutorecordText(langCode, 'exc') || 'Exc';
    const noneWord = getAutorecordText(langCode, 'none');

    if (target === 'include' || target === 'both') {
        const incLines = cfg.includeNumbers.length
            ? cfg.includeNumbers.map((n, idx) => `+ ${incTag} ${idx + 1}: +${n}`)
            : [`+ ${incTag}: ${noneWord}`];
        sections.push({ title: `+ ${incTag.toUpperCase()} (${cfg.includeNumbers.length})`, lines: incLines });
    }

    if (target === 'exclude' || target === 'both') {
        const excLines = cfg.excludeNumbers.length
            ? cfg.excludeNumbers.map((n, idx) => `- ${excTag} ${idx + 1}: +${n}`)
            : [`- ${excTag}: ${noneWord}`];
        sections.push({ title: `- ${excTag.toUpperCase()} (${cfg.excludeNumbers.length})`, lines: excLines });
    }

    return buildStyledMessage(sections, null, null, langCode);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function resolveTargetChatJid(sock, chatId, message) {
    const target = String(chatId || '').trim();
    if (!target || target.endsWith('@g.us')) return target;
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

function getPresenceTargets(targetChatId, message) {
    const set = new Set();
    if (targetChatId) set.add(String(targetChatId).trim());
    const rawRemote = message?.key?.remoteJid;
    if (rawRemote && rawRemote !== 'status@broadcast' && !String(rawRemote).endsWith('@g.us')) {
        set.add(String(rawRemote).trim());
    }
    return Array.from(set);
}

async function sendPresenceToTargets(sock, jids, state) {
    const activeSock = sock || activeSockRef;
    if (!activeSock || typeof activeSock.sendPresenceUpdate !== 'function') return;
    for (const jid of jids) {
        try { await activeSock.sendPresenceUpdate(state, jid); } catch (e) {}
    }
}

function stopInfiniteRecording(chatId, force = false, sock = null) {
    if (!force) return false;
    const session = activeInfiniteRecordSessions.get(chatId);
    if (!session) return false;
    if (session.intervalId) clearInterval(session.intervalId);
    const targets = Array.isArray(session.targets) && session.targets.length ? session.targets : [chatId];
    activeInfiniteRecordSessions.delete(chatId);
    sendPresenceToTargets(sock || session.sock || activeSockRef, targets, 'paused').catch(() => {});
    syncSessionCountToSupabase().catch(() => {});
    return true;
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
    if (count > 0) syncSessionCountToSupabase().catch(() => {});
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
            try { await (sock || activeSockRef)?.presenceSubscribe?.(jid); } catch (e) {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('available', jid); } catch (e) {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('recording', jid); } catch (e) {}
        }
    };

    try { await pulseRecording(); } catch (e) {}
    if (!readAutorecordConfig().enabled || !readAutorecordConfig().infinite) {
        stopInfiniteRecording(chatId, true, sock);
        return false;
    }

    const session = { chatId, targets, sock, startTime: Date.now(), refreshCount: 0 };
    session.intervalId = setInterval(async () => {
        try {
            const currentCfg = readAutorecordConfig();
            if (!currentCfg.enabled || !currentCfg.infinite) {
                stopInfiniteRecording(chatId, true, sock);
                return;
            }
            await pulseRecording();
            session.refreshCount++;
        } catch (e) {}
    }, INFINITE_REFRESH_MS);

    activeInfiniteRecordSessions.set(chatId, session);
    await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});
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

function matchesChatTarget(remoteJid, cfg) {
    if (cfg.allChats || (cfg.groups && cfg.dms)) return true;
    const isGroup = String(remoteJid || '').endsWith('@g.us');
    return isGroup ? Boolean(cfg.groups) : Boolean(cfg.dms);
}

function numberMatchesList(senderNumber, list) {
    if (!senderNumber || !Array.isArray(list) || list.length === 0) return false;
    return list.some((entry) => entry === senderNumber || senderNumber.endsWith(entry) || entry.endsWith(senderNumber));
}

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') {
        if (!cfg.includeNumbers.length) return true;
        return numberMatchesList(senderNumber, cfg.includeNumbers);
    }
    if (!cfg.excludeNumbers.length) return true;
    return !numberMatchesList(senderNumber, cfg.excludeNumbers);
}

function shouldShowRecording(chatId, message) {
    try {
        const cfg = readAutorecordConfig();
        if (!cfg.enabled || !matchesChatTarget(chatId, cfg)) return false;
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
        const cfg = await syncAutorecordFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) { stopAllInfiniteRecordings(true, sock); return false; }

        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast') return false;
        if (!matchesChatTarget(targetChatId, cfg)) return false;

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

        for (const jid of targets) { try { await sock.presenceSubscribe(jid); } catch (e) {} }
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

const handleAutorecordForCommand = (sock, chatId, message) => handleAutorecordForMessage(sock, chatId, '', message);
const showRecordingAfterCommand = (sock, chatId, message) => handleAutorecordForMessage(sock, chatId, '', message);

function parseNumberTokens(rawArgs) {
    return cleanNumberArray(rawArgs.join(',').split(','));
}

function resolveListTarget(token, langCode = 'en') {
    const resolved = resolveAutorecordSubcommand(token, langCode);
    if (['+inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
}

function formatNumListInline(nums) {
    return nums.map((n) => `+${n}`).join(', ');
}

async function autorecordCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') {
        await langManager.syncFromSupabase(uid).catch(() => {});
    }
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
    const incCmd = getAutorecordText(langCode, 'cmdInc') || 'inc';
    const excCmd = getAutorecordText(langCode, 'cmdExc') || 'exc';
    const addCmd = getAutorecordText(langCode, 'cmdAdd');
    const removeCmd = getAutorecordText(langCode, 'cmdRemove');
    const numsHint = getAutorecordText(langCode, 'numsHint') || '<numbers>';
    const numHint = getAutorecordText(langCode, 'numHint') || '<number>';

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
        if (updated.infinite && shouldShowRecording(targetChatId, null)) await startInfiniteRecording(sock, targetChatId, message);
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
        const nextFlags =
            second === 'groups'
                ? { allChats: false, groups: true, dms: false, mode: 'groups' }
                : second === 'dms'
                    ? { allChats: false, groups: false, dms: true, mode: 'dms' }
                    : { allChats: true, groups: true, dms: true, mode: 'all' };
        const updated = saveAutorecordConfig({ ...current, ...nextFlags }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }

    if (first === 'all') {
        if (current.allChats && current.groups && current.dms) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*All Chats*', `.${cmd} ${dmsCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, allChats: true, groups: true, dms: true, mode: 'all' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }

    if (first === 'groups') {
        if (!current.allChats && current.groups && !current.dms) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*Groups Only*', `.${cmd} ${allCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, allChats: false, groups: true, dms: false, mode: 'groups' }, uid);
        await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
        return;
    }

    if (first === 'dms') {
        if (!current.allChats && !current.groups && current.dms) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*DMs Only*', `.${cmd} ${allCmd}`, langCode) }, { quoted: message });
            return;
        }
        const updated = saveAutorecordConfig({ ...current, allChats: false, groups: false, dms: true, mode: 'dms' }, uid);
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
            if (updated.enabled && shouldShowRecording(targetChatId, null)) await startInfiniteRecording(sock, targetChatId, message);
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
        const target = resolveListTarget(second, langCode) || 'both';
        await sock.sendMessage(chatId, { text: formatNumberListCard(current, target, langCode) }, { quoted: message });
        return;
    }

    if (['inc', 'exc'].includes(first) && ['list', 'numbers', 'nums', 'show'].includes(second)) {
        const target = first === 'inc' ? 'include' : 'exclude';
        await sock.sendMessage(chatId, { text: formatNumberListCard(current, target, langCode) }, { quoted: message });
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

        if (newNums.length === 0) {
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

        if (newNums.length === 0) {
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
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} ${first} ${addCmd} ${numsHint}`, langCode) }, { quoted: message });
                return;
            }
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
            await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
            return;
        }

        if (second === 'remove' || second === 'del' || second === 'delete') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) {
                await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} ${first} ${removeCmd} ${numHint}`, langCode) }, { quoted: message });
                return;
            }
            const removeSet = new Set(nums);
            const updated = saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: (current[listKey] || []).filter((n) => !removeSet.has(n)) }, uid);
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
        const targetArgs = explicitTarget ? effectiveArgs.slice(2) : restArgs;
        const nums = parseNumberTokens(targetArgs);

        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} [${incCmd}|${excCmd}] ${numsHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));

        if (newNums.length === 0) {
            await sock.sendMessage(chatId, { text: formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode) }, { quoted: message });
            return;
        }

        const updated = saveAutorecordConfig({ ...current, [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
        return;
    }

    if (first === 'remove' || first === 'del' || first === 'delete') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const targetArgs = explicitTarget ? effectiveArgs.slice(2) : restArgs;
        const nums = parseNumberTokens(targetArgs);

        if (!nums.length) {
            await sock.sendMessage(chatId, { text: formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} [${incCmd}|${excCmd}] ${numHint}`, langCode) }, { quoted: message });
            return;
        }
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const currentArr = current[listKey] || [];
        const existingSet = new Set(currentArr);
        const foundNums = nums.filter((n) => existingSet.has(n));
        const missingNums = nums.filter((n) => !existingSet.has(n));

        if (foundNums.length === 0) {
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

    const helpText = buildStyledMessage([getCommandListSection(current, langCode)], null, null, langCode);
    await sock.sendMessage(chatId, { text: helpText }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutorecordConfig,
    readAutorecordConfig,
    isAutorecordEnabled,
    saveAutorecordConfig,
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
