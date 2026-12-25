const fs = require('fs');
const path = require('path');
const { proto } = require('@whiskeysockets/baileys');
const {
    SUPPORTED_LANGUAGES,
    isRtlLang,
    getAutostatusText,
    resolveAutostatusSubcommand,
} = require('../language/autostatus_lang');
const {
    DEFAULT_STATUS_EMOJI,
    EMOJI_CATEGORIES,
    ALLOWED_STATUS_EMOJIS,
    isAllowedStatusEmoji,
    resolveStatusEmoji,
    pickRandomStatusEmoji,
} = require('../lib/autostatusEmojis');
const isOwnerOrSudo = require('../lib/isOwner');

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

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autostatus.json');
const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

const GROQ_API_KEY =
    process.env.GROQ_API_KEY ||
    botSettings?.groqApiKey ||
    '';

const GROQ_MODEL =
    process.env.GROQ_MODEL ||
    botSettings?.groqModel ||
    'openai/gpt-oss-20b';

const rawProxyBase = String(
    botSettings?.geminiProxyUrl || 'https://gemini-proxy-ten-gilt.vercel.app'
)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1\/gemini$/i, '')
    .replace(/\/v1$/i, '');

const PROXY_QUESTION_URL = `${rawProxyBase || 'https://gemini-proxy-ten-gilt.vercel.app'}/v1/question-reply`;

let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 600000; // 10 minutes
let bgSyncTimer = null;

const DEFAULT_CONFIG = {
    enabled: false,
    likeOn: false,
    stickerReactionOn: false,
    questionResponseOn: false,
    responseEmojiOn: false,
    viewMode: 'viewed',
    emoji: DEFAULT_STATUS_EMOJI,
    randomEmoji: false,
    responseEmoji: DEFAULT_STATUS_EMOJI,
    randomResponseEmoji: false,
    filterType: 'exclude',
    includeMode: false,
    numberList: [],
    includeNumbers: [],
    excludeNumbers: [],
};

function logQuestionDebug(msg) {
    process.stderr.write(`[Q-DEBUG] ${msg}\n`);
}

function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
    if (typeof AbortController !== 'function') return fetch(url, options);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function normalizeToken(val) {
    return String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function normalizeViewMode(val) {
    const clean = String(val || '').trim().toLowerCase();
    if (['unopened', 'silent', 'keep_unopened', 'keepunopened', 'unread', 'tick_only', 'tickonly'].includes(clean)) {
        return 'unopened';
    }
    return 'viewed';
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
    const active = String(langCode || 'en').toLowerCase();
    const expectedCmd = getAutostatusText(active, 'cmdName');
    return (
        Boolean(expectedCmd && normalizedInput === normalizeToken(expectedCmd)) ||
        (normalizedInput === 'autostatus' && (active === 'en' || active === 'pcm'))
    );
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

function normalizeAutostatusConfig(raw = {}) {
    const hasExplicitIncludeMode = typeof raw.includeMode === 'boolean';
    const hasExplicitFilterType = raw.filterType === 'include' || raw.filterType === 'exclude';

    const includeMode = hasExplicitIncludeMode
        ? raw.includeMode
        : hasExplicitFilterType
          ? raw.filterType === 'include'
          : DEFAULT_CONFIG.includeMode;
    const filterType = includeMode ? 'include' : 'exclude';

    const legacyList = cleanNumberArray(raw.numberList);
    const rawInclude = cleanNumberArray(raw.includeNumbers);
    const rawExclude = cleanNumberArray(raw.excludeNumbers);

    const includeNumbers =
        Array.isArray(raw.includeNumbers) && rawInclude.length > 0
            ? rawInclude
            : Array.isArray(raw.includeNumbers)
              ? rawInclude
              : includeMode
                ? legacyList
                : [];

    const excludeNumbers =
        Array.isArray(raw.excludeNumbers) && rawExclude.length > 0
            ? rawExclude
            : Array.isArray(raw.excludeNumbers)
              ? rawExclude
              : !includeMode
                ? legacyList
                : [];

    const numberList =
        Array.isArray(raw.numberList) && raw.numberList.length > 0
            ? legacyList
            : includeMode
              ? includeNumbers
              : excludeNumbers;

    const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled;
    const likeOn = enabled ? Boolean(raw.likeOn) : false;
    const stickerReactionOn = enabled ? Boolean(raw.stickerReactionOn ?? raw.autostatusStickerReactionOn) : false;
    const questionResponseOn = enabled ? Boolean(raw.questionResponseOn ?? raw.autostatusQuestionResponseOn) : false;
    const responseEmojiOn = enabled ? Boolean(raw.responseEmojiOn ?? raw.autostatusResponseEmojiOn) : false;
    const rawViewMode = normalizeViewMode(raw.viewMode ?? raw.autostatusViewMode);
    const viewMode = enabled ? rawViewMode : 'viewed';
    const emoji = resolveStatusEmoji(raw.emoji);
    const randomEmoji = enabled && likeOn ? Boolean(raw.randomEmoji ?? raw.autostatusRandomEmoji) : false;
    const responseEmoji = resolveStatusEmoji(raw.responseEmoji ?? raw.autostatusResponseEmoji);
    const randomResponseEmoji =
        enabled && responseEmojiOn
            ? Boolean(raw.randomResponseEmoji ?? raw.autostatusRandomResponseEmoji)
            : false;

    return {
        enabled,
        likeOn,
        stickerReactionOn,
        questionResponseOn,
        responseEmojiOn,
        viewMode,
        emoji,
        randomEmoji,
        responseEmoji,
        randomResponseEmoji,
        filterType,
        includeMode,
        numberList,
        includeNumbers,
        excludeNumbers,
    };
}

function readAutostatusConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            return normalizeAutostatusConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutoStatusEnabled() {
    return Boolean(readAutostatusConfig().enabled);
}

function isStatusLikeEnabled() {
    const cfg = readAutostatusConfig();
    return Boolean(cfg.enabled && cfg.likeOn);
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

async function pushAutostatusToSupabase(normalized, userIdOverride = null) {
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
        const nextControls = {
            ...existingControls,
            autostatus: normalized.enabled,
            autostatusLikeOn: normalized.likeOn,
            autostatusStickerReactionOn: normalized.stickerReactionOn,
            autostatusQuestionResponseOn: normalized.questionResponseOn,
            autostatusResponseEmojiOn: normalized.responseEmojiOn,
            autostatusViewMode: normalized.viewMode,
            autostatusEmoji: normalized.emoji,
            autostatusRandomEmoji: normalized.randomEmoji,
            autostatusResponseEmoji: normalized.responseEmoji,
            autostatusRandomResponseEmoji: normalized.randomResponseEmoji,
            autostatusFilterType: normalized.filterType,
            autostatusIncludeMode: normalized.includeMode,
            autostatusNumberList: normalized.numberList,
            autostatusIncludeNumbers: normalized.includeNumbers,
            autostatusExcludeNumbers: normalized.excludeNumbers,
            autostatusConfig: normalized,
        };
        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
    } catch (e) { process.stderr.write(`autostatus push error: ${e.message}\n`); }
}

function writeConfigDiskOnly(normalized) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function saveAutostatusConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutostatusConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    lastRemoteSyncAt = Date.now();
    pushAutostatusToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

async function syncAutostatusFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutostatusConfig();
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
        if (!remoteControls || typeof remoteControls !== 'object') return localCfg;

        const remoteAs =
            remoteControls.autostatusConfig && typeof remoteControls.autostatusConfig === 'object'
                ? remoteControls.autostatusConfig
                : {};

        const resolvedIncludeMode =
            typeof remoteControls.autostatusIncludeMode === 'boolean'
                ? remoteControls.autostatusIncludeMode
                : typeof remoteAs.includeMode === 'boolean'
                  ? remoteAs.includeMode
                  : remoteAs.filterType === 'include';

        const normalizedRemote = normalizeAutostatusConfig({
            ...remoteAs,
            enabled:
                typeof remoteControls.autostatus === 'boolean'
                    ? remoteControls.autostatus
                    : typeof remoteAs.enabled === 'boolean'
                      ? remoteAs.enabled
                      : localCfg.enabled,
            likeOn:
                typeof remoteControls.autostatusLikeOn === 'boolean'
                    ? remoteControls.autostatusLikeOn
                    : typeof remoteAs.likeOn === 'boolean'
                      ? remoteAs.likeOn
                      : localCfg.likeOn,
            stickerReactionOn:
                typeof remoteControls.autostatusStickerReactionOn === 'boolean'
                    ? remoteControls.autostatusStickerReactionOn
                    : Boolean(remoteAs.stickerReactionOn),
            questionResponseOn:
                typeof remoteControls.autostatusQuestionResponseOn === 'boolean'
                    ? remoteControls.autostatusQuestionResponseOn
                    : Boolean(remoteAs.questionResponseOn),
            responseEmojiOn:
                typeof remoteControls.autostatusResponseEmojiOn === 'boolean'
                    ? remoteControls.autostatusResponseEmojiOn
                    : Boolean(remoteAs.responseEmojiOn),
            viewMode: remoteControls.autostatusViewMode ?? remoteAs.viewMode ?? localCfg.viewMode ?? 'viewed',
            emoji: remoteControls.autostatusEmoji ?? remoteAs.emoji ?? localCfg.emoji ?? DEFAULT_STATUS_EMOJI,
            randomEmoji:
                typeof remoteControls.autostatusRandomEmoji === 'boolean'
                    ? remoteControls.autostatusRandomEmoji
                    : Boolean(remoteAs.randomEmoji),
            responseEmoji: remoteControls.autostatusResponseEmoji ?? remoteAs.responseEmoji ?? localCfg.responseEmoji ?? DEFAULT_STATUS_EMOJI,
            randomResponseEmoji:
                typeof remoteControls.autostatusRandomResponseEmoji === 'boolean'
                    ? remoteControls.autostatusRandomResponseEmoji
                    : Boolean(remoteAs.randomResponseEmoji),
            includeMode: resolvedIncludeMode,
            filterType: resolvedIncludeMode ? 'include' : 'exclude',
            numberList: Array.isArray(remoteControls.autostatusNumberList)
                ? remoteControls.autostatusNumberList
                : Array.isArray(remoteAs.numberList)
                  ? remoteAs.numberList
                  : localCfg.numberList,
            includeNumbers: Array.isArray(remoteControls.autostatusIncludeNumbers)
                ? remoteControls.autostatusIncludeNumbers
                : Array.isArray(remoteAs.includeNumbers)
                  ? remoteAs.includeNumbers
                  : localCfg.includeNumbers,
            excludeNumbers: Array.isArray(remoteControls.autostatusExcludeNumbers)
                ? remoteControls.autostatusExcludeNumbers
                : Array.isArray(remoteAs.excludeNumbers)
                  ? remoteAs.excludeNumbers
                  : localCfg.excludeNumbers,
        });

        if (force || JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
            writeConfigDiskOnly(normalizedRemote);
        }
        return normalizedRemote;
    } catch (e) { process.stderr.write(`autostatus sync error: ${e.message}\n`); }
    return localCfg;
}

async function syncAutostatusNow(sock = null) {
    return syncAutostatusFromSupabaseIfAvailable(sock, true);
}

function ensureBackgroundSync(sock) {
    if (sock) activeSockRef = sock;
    if (bgSyncTimer) return;
    bgSyncTimer = setInterval(() => {
        if (activeSockRef) {
            syncAutostatusFromSupabaseIfAvailable(activeSockRef, false).catch(() => {});
        }
    }, REMOTE_SYNC_INTERVAL_MS);
    if (typeof bgSyncTimer.unref === 'function') bgSyncTimer.unref();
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
    const sign = isOn ? getAutostatusText(langCode, 'onSign') : getAutostatusText(langCode, 'offSign');
    const word = isOn ? getAutostatusText(langCode, 'on') : getAutostatusText(langCode, 'off');
    return `${sign} ${word}`;
}

function formatViewModeLabel(viewMode, langCode = 'en') {
    return normalizeViewMode(viewMode) === 'unopened'
        ? `🙈 ${getAutostatusText(langCode, 'unopenedMode')}`
        : `👁️ ${getAutostatusText(langCode, 'viewedMode')}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutostatusText(langCode, 'cmdName');
    const onCmd = getAutostatusText(langCode, 'cmdOn');
    const offCmd = getAutostatusText(langCode, 'cmdOff');
    const viewCmd = getAutostatusText(langCode, 'cmdView');
    const viewedCmd = getAutostatusText(langCode, 'cmdViewed');
    const unopenedCmd = getAutostatusText(langCode, 'cmdUnopened');
    const likeCmd = getAutostatusText(langCode, 'cmdLike');
    const stickerCmd = getAutostatusText(langCode, 'cmdSticker');
    const reactionCmd = getAutostatusText(langCode, 'cmdReaction');
    const responseCmd = getAutostatusText(langCode, 'cmdResponse');
    const randomCmd = getAutostatusText(langCode, 'cmdRandom');
    const resetCmd = getAutostatusText(langCode, 'cmdReset');
    const emojisCmd = getAutostatusText(langCode, 'cmdEmojis');
    const incCmd = getAutostatusText(langCode, 'cmdInc');
    const excCmd = getAutostatusText(langCode, 'cmdExc');
    const addCmd = getAutostatusText(langCode, 'cmdAdd');
    const removeCmd = getAutostatusText(langCode, 'cmdRemove');
    const clearCmd = getAutostatusText(langCode, 'cmdClear');
    const listCmd = getAutostatusText(langCode, 'cmdList');
    const statusCmd = getAutostatusText(langCode, 'cmdStatus');
    const numsHint = getAutostatusText(langCode, 'numsHint');
    const numHint = getAutostatusText(langCode, 'numHint');
    const emojiHint = getAutostatusText(langCode, 'emojiHint');

    return {
        title: getAutostatusText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${onCmd}`,
            `• .${cmd} ${offCmd}`,
            `• .${cmd} ${viewCmd} ${viewedCmd}`,
            `• .${cmd} ${viewCmd} ${unopenedCmd}`,
            `• .${cmd} ${likeCmd} ${onCmd}`,
            `• .${cmd} ${likeCmd} ${offCmd}`,
            `• .${cmd} ${stickerCmd} ${onCmd}`,
            `• .${cmd} ${stickerCmd} ${offCmd}`,
            `• .${cmd} question ${onCmd}`,
            `• .${cmd} question ${offCmd}`,
            `• .${cmd} ${reactionCmd} ${emojiHint}`,
            `• .${cmd} ${reactionCmd} ${randomCmd} ${onCmd}`,
            `• .${cmd} ${reactionCmd} ${randomCmd} ${offCmd}`,
            `• .${cmd} ${reactionCmd} ${resetCmd}`,
            `• .${cmd} ${responseCmd} ${onCmd}`,
            `• .${cmd} ${responseCmd} ${offCmd}`,
            `• .${cmd} ${responseCmd} ${emojiHint}`,
            `• .${cmd} ${responseCmd} ${randomCmd} ${onCmd}`,
            `• .${cmd} ${responseCmd} ${randomCmd} ${offCmd}`,
            `• .${cmd} ${responseCmd} ${resetCmd}`,
            `• .${cmd} ${emojisCmd}`,
            `• .${cmd} +${incCmd} ${numsHint}`,
            `• .${cmd} -${excCmd} ${numsHint}`,
            `• .${cmd} +${addCmd} ${numHint}`,
            `• .${cmd} -${removeCmd} ${numHint}`,
            `• .${cmd} ${clearCmd} ${incCmd}`,
            `• .${cmd} ${clearCmd} ${excCmd}`,
            `• .${cmd} ${listCmd} ${incCmd}`,
            `• .${cmd} ${listCmd} ${excCmd}`,
            `• .${cmd} ${statusCmd}`,
        ],
    };
}

function formatAllowedEmojisCard(langCode = 'en') {
    const sections = EMOJI_CATEGORIES.map((cat) => ({
        title: `${cat.label.toUpperCase()} (${cat.emojis.length})`,
        lines: [cat.emojis.join(' ')],
    }));
    sections.push({
        title: `${getAutostatusText(langCode, 'allowedEmojisTitle')} (${ALLOWED_STATUS_EMOJIS.length})`,
        lines: [
            getAutostatusText(langCode, 'pickFromListLine'),
            `${DEFAULT_STATUS_EMOJI}`,
        ],
    });
    return buildStyledMessage(sections, null, null, langCode);
}

function formatCompactNums(nums, langCode = 'en') {
    if (!Array.isArray(nums) || nums.length === 0) return getAutostatusText(langCode, 'none');
    return nums.map((n) => `+${n}`).join(', ');
}

function formatStatusCard(config, includeCommands = false, langCode = 'en', clearedTarget = null) {
    const cfg = normalizeAutostatusConfig(config);
    const filterLabel =
        cfg.filterType === 'exclude'
            ? getAutostatusText(langCode, 'exclude')
            : getAutostatusText(langCode, 'include');
    const clearedLabel =
        clearedTarget === 'exclude'
            ? getAutostatusText(langCode, 'exclude')
            : clearedTarget === 'include'
              ? getAutostatusText(langCode, 'include')
              : null;
    const randomLabel = getAutostatusText(langCode, 'randomMode');
    const randomResponseLabel = getAutostatusText(langCode, 'randomResponseMode');

    const lines = [
        `⚡ ${getAutostatusText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `👁️ ${getAutostatusText(langCode, 'viewMode')}: ${formatViewModeLabel(cfg.viewMode, langCode)}`,
        `${cfg.randomEmoji ? '🎲' : cfg.emoji} ${getAutostatusText(langCode, 'likes')}: ${formatBoolWithSign(cfg.likeOn, langCode)}`,
        `😍 ${getAutostatusText(langCode, 'stickerReactions')}: ${formatBoolWithSign(cfg.stickerReactionOn, langCode)}`,
        `❓ Question Reply: ${formatBoolWithSign(cfg.questionResponseOn, langCode)}`,
        `🎯 ${getAutostatusText(langCode, 'reactionEmoji')}: ${cfg.randomEmoji ? `🎲 ${randomLabel} (${cfg.emoji})` : cfg.emoji}`,
        `💬 ${getAutostatusText(langCode, 'responseEmoji')}: ${formatBoolWithSign(cfg.responseEmojiOn, langCode)} · ${cfg.randomResponseEmoji ? `🎲 ${randomResponseLabel} (${cfg.responseEmoji})` : cfg.responseEmoji}`,
        `📋 ${getAutostatusText(langCode, 'filter')}: ${filterLabel}`,
    ];
    if (clearedLabel) lines.push(`🗑️ ${clearedLabel} (0)`);
    lines.push(
        `➕ ${getAutostatusText(langCode, 'inc')}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutostatusText(langCode, 'exc')}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`
    );

    const sections = [{ title: getAutostatusText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutostatusConfig(config);
    const sections = [];
    const incTag = getAutostatusText(langCode, 'inc');
    const excTag = getAutostatusText(langCode, 'exc');
    const noneWord = getAutostatusText(langCode, 'none');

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

function getBotJid(sock) {
    const rawId = sock?.user?.id || '';
    const digits = normalizeDigits(rawId.split('@')[0].split(':')[0]);
    return digits ? `${digits}@s.whatsapp.net` : null;
}

async function resolveJidDigits(sock, jid) {
    if (!jid) return '';
    const str = String(jid);
    if (str.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(str);
            const pnDigits = normalizeDigits(String(pn || '').split('@')[0].split(':')[0]);
            if (pnDigits.length >= 7) return pnDigits;
        } catch (e) {}
    }
    return normalizeDigits(str.split('@')[0].split(':')[0]);
}

function numberMatchesList(senderNumber, list) {
    if (!senderNumber || !Array.isArray(list) || list.length === 0) return false;
    return list.some((entry) => entry === senderNumber || senderNumber.endsWith(entry) || entry.endsWith(senderNumber));
}

function matchesStatusFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') {
        return !cfg.includeNumbers.length || numberMatchesList(senderNumber, cfg.includeNumbers);
    }
    return !cfg.excludeNumbers.length || !numberMatchesList(senderNumber, cfg.excludeNumbers);
}

function isGroupStatusEvent(msg) {
    const remote = String(msg?.key?.remoteJid || '');
    return Boolean(
        msg?.isGroupStatus === true ||
        msg?.message?.groupStatusMessage ||
        msg?.message?.groupStatusMessageV2 ||
        msg?.message?.associatedChildMessage ||
        (remote.endsWith('@g.us') && msg?.message?.statusMentionMessage)
    );
}

function isChannelStatusEvent(msg) {
    const remote = String(msg?.key?.remoteJid || '');
    return Boolean(msg?.statusKind === 'channel' || remote.endsWith('@newsletter'));
}

async function shouldViewStatus(sock, message, cfg) {
    try {
        if (!cfg.enabled) return false;
        if (!message?.key) return false;
        if (message.message?.protocolMessage || message.message?.reactionMessage) return false;

        const isBroadcastStatus = message.key.remoteJid === 'status@broadcast';
        const isGroupStatus = isGroupStatusEvent(message);
        const isChannelStatus = isChannelStatusEvent(message);
        if (!isBroadcastStatus && !isGroupStatus && !isChannelStatus) return false;

        if (!isChannelStatus) {
            const rawParticipant = message.key.participant || message.participant || '';
            const participantDigits = await resolveJidDigits(sock, rawParticipant);
            if (participantDigits.length >= 7 && !matchesStatusFilter(participantDigits, cfg)) {
                return false;
            }
        }

        return true;
    } catch (e) {
        return false;
    }
}

async function getPosterJid(sock, key) {
    const raw = key.participant || '';
    const alt = key.participantAlt || key.remoteJidAlt || '';
    let pn = [alt, raw].find((j) => String(j).endsWith('@s.whatsapp.net'));
    if (!pn && raw.endsWith('@lid')) {
        try { pn = await sock.signalRepository?.lidMapping?.getPNForLID(raw); } catch (e) {}
    }
    if (!pn) return raw;
    return `${String(pn).split('@')[0].split(':')[0]}@s.whatsapp.net`;
}

function unwrapStatusMessageContent(rawMessage) {
    let m = rawMessage;
    for (let i = 0; i < 4 && m && typeof m === 'object'; i++) {
        if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
        else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
        else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
        else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
        else if (m.associatedChildMessage?.message) m = m.associatedChildMessage.message;
        else break;
    }
    return m;
}

function extractStatusReactionStickers(msg) {
    const unwrapped = unwrapStatusMessageContent(msg?.message);
    const candidates = [
        unwrapped?.imageMessage,
        unwrapped?.videoMessage,
        unwrapped?.extendedTextMessage,
        unwrapped?.stickerMessage,
        msg?.message?.imageMessage,
        msg?.message?.videoMessage,
        msg?.message?.extendedTextMessage,
    ].filter(Boolean);

    const results = [];
    const seenStanzas = new Set();

    for (const content of candidates) {
        const annotations = Array.isArray(content?.annotations) ? content.annotations : [];
        for (const rawAnn of annotations) {
            const ann = typeof rawAnn?.toJSON === 'function' ? rawAnn.toJSON() : rawAnn;
            const embMsg = ann?.embeddedContent?.embeddedMessage;
            const assoc =
                embMsg?.message?.messageContextInfo?.messageAssociation ||
                ann?.messageContextInfo?.messageAssociation ||
                null;
            const assocType = String(assoc?.associationType ?? '').toUpperCase();

            if (assocType === 'STATUS_QUESTION') continue;

            const stanzaId = embMsg?.stanzaId || assoc?.parentMessageKey?.id || '';
            const emoji =
                embMsg?.message?.conversation ||
                embMsg?.message?.extendedTextMessage?.text ||
                ann?.text ||
                '';

            const isStatusReaction =
                assocType === 'STATUS_REACTION' ||
                assocType === '6' ||
                Boolean(stanzaId && emoji);

            if (isStatusReaction && stanzaId && emoji && !seenStanzas.has(stanzaId)) {
                seenStanzas.add(stanzaId);
                results.push({ stanzaId, emoji });
            }
        }
    }
    return results;
}

const lastStickerTapByPoster = new Map();
const STICKER_POSTER_COOLDOWN_MS = 4000;

async function tapStatusReactionSticker(sock, msg, cfg) {
    if (!cfg.enabled || !cfg.stickerReactionOn || isChannelStatusEvent(msg)) return;

    const stickers = extractStatusReactionStickers(msg);
    if (!stickers.length) return;

    const key = msg?.key;
    const myJid = getBotJid(sock);
    if (!key?.id || !myJid) return;

    const rawParticipant = key.participant || msg.participant || '';
    const posterJid = await getPosterJid(sock, { ...key, participant: rawParticipant });
    const targetJid = posterJid || rawParticipant;
    if (!targetJid) return;

    const lastTap = lastStickerTapByPoster.get(targetJid) || 0;
    const waitMs = Math.max(1500, STICKER_POSTER_COOLDOWN_MS - (Date.now() - lastTap));
    await new Promise((r) => setTimeout(r, waitMs));

    const recipients = Array.from(new Set([targetJid, myJid].filter(Boolean)));
    const reactionTypeEnum =
        proto?.Message?.StatusStickerInteractionMessage?.Type?.REACTION ?? 1;

    for (const sticker of stickers) {
        try {
            const payload = {
                statusStickerInteractionMessage: {
                    key: {
                        remoteJid: key.remoteJid || 'status@broadcast',
                        fromMe: Boolean(key.fromMe),
                        id: key.id,
                        participant: rawParticipant || posterJid,
                    },
                    stickerKey: sticker.stanzaId,
                    type: reactionTypeEnum,
                },
            };

            await sock.relayMessage('status@broadcast', payload, {
                statusJidList: recipients,
            });
            lastStickerTapByPoster.set(targetJid, Date.now());
            process.stderr.write(
                `😍 Sticker reaction (${sticker.emoji}) tapped for ${targetJid} [stickerKey: ${sticker.stanzaId}]\n`
            );
        } catch (e) {
            process.stderr.write(`❌ Sticker reaction error: ${e.message}\n`);
        }
    }
}

function extractStatusQuestions(msg) {
    const unwrapped = unwrapStatusMessageContent(msg?.message);
    const candidates = [
        unwrapped?.imageMessage,
        unwrapped?.videoMessage,
        unwrapped?.extendedTextMessage,
        msg?.message?.imageMessage,
        msg?.message?.videoMessage,
        msg?.message?.extendedTextMessage,
    ].filter(Boolean);

    const results = [];
    const seenStanzas = new Set();

    for (const content of candidates) {
        const annotations = Array.isArray(content?.annotations) ? content.annotations : [];
        for (const rawAnn of annotations) {
            const ann = typeof rawAnn?.toJSON === 'function' ? rawAnn.toJSON() : rawAnn;
            const embMsg = ann?.embeddedContent?.embeddedMessage;
            const assoc =
                embMsg?.message?.messageContextInfo?.messageAssociation ||
                ann?.messageContextInfo?.messageAssociation ||
                null;
            const assocType = String(assoc?.associationType ?? '').toUpperCase();

            const isQuestion =
                assocType === 'STATUS_QUESTION' ||
                assocType === 'QUESTION' ||
                assocType === '7';

            if (isQuestion) {
                const stanzaId = embMsg?.stanzaId || '';
                const questionText = (
                    embMsg?.message?.conversation ||
                    embMsg?.message?.extendedTextMessage?.text ||
                    ann?.text ||
                    ''
                ).trim();
                const parentId = assoc?.parentMessageKey?.id || msg?.key?.id || '';

                if (questionText && !seenStanzas.has(stanzaId || parentId)) {
                    seenStanzas.add(stanzaId || parentId);
                    results.push({ stanzaId, parentId, questionText });
                }
            }
        }
    }
    return results;
}

async function generateHumanQuestionReply(questionText) {
    const cleanQ = String(questionText || '').trim();
    if (!cleanQ) {
        logQuestionDebug('Empty questionText, skipping AI call');
        return null;
    }

    const systemPrompt =
        'You are replying casually to a friend’s WhatsApp Status question sticker. ' +
        'Reply in 1 short, natural, human-sounding sentence (max 15 words). ' +
        'Match the tone and language of the question. Never sound like an AI or assistant. No quotes around your reply.';

    logQuestionDebug(`AI chain start: hasGroqKey=${Boolean(GROQ_API_KEY)} model=${GROQ_MODEL} proxy=${PROXY_QUESTION_URL}`);

    if (GROQ_API_KEY) {
        try {
            const res = await fetchWithTimeout(
                'https://api.groq.com/openai/v1/chat/completions',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${GROQ_API_KEY}`,
                    },
                    body: JSON.stringify({
                        model: GROQ_MODEL,
                        reasoning_effort: 'low',
                        messages: [
                            { role: 'system', content: systemPrompt },
                            { role: 'user', content: cleanQ },
                        ],
                        max_tokens: 150,
                        temperature: 0.7,
                    }),
                },
                6000
            );
            if (res.ok) {
                const data = await res.json();
                const text = String(data?.choices?.[0]?.message?.content || '')
                    .trim()
                    .replace(/^["']|["']$/g, '');
                if (text) {
                    logQuestionDebug('Groq reply succeeded');
                    return text.slice(0, 200);
                }
                logQuestionDebug('Groq returned 200 with empty content');
            } else {
                const errText = await res.text().catch(() => '');
                logQuestionDebug(`Groq HTTP ${res.status}: ${errText.slice(0, 200)}`);
            }
        } catch (e) {
            logQuestionDebug(`Groq fetch error: ${e.message}`);
        }
    } else {
        logQuestionDebug('GROQ_API_KEY missing, trying proxy');
    }

    try {
        const res = await fetchWithTimeout(
            PROXY_QUESTION_URL,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-bot-repo': 'wallyjaytechh/WALLYJAYTECH-MD',
                },
                body: JSON.stringify({ question: cleanQ, prompt: cleanQ }),
            },
            15000
        );
        if (res.ok) {
            const data = await res.json();
            const text = String(data?.reply || data?.response || data?.text || '')
                .trim()
                .replace(/^["']|["']$/g, '');
            if (text) {
                logQuestionDebug('Proxy reply succeeded');
                return text.slice(0, 200);
            }
            logQuestionDebug('Proxy returned 200 with empty reply');
        } else {
            const errText = await res.text().catch(() => '');
            logQuestionDebug(`Proxy HTTP ${res.status}: ${errText.slice(0, 200)}`);
        }
    } catch (e) {
        logQuestionDebug(`Proxy fetch error: ${e.message}`);
    }

    return null;
}

const lastQuestionReplyByPoster = new Map();
const QUESTION_POSTER_COOLDOWN_MS = 5000;

async function answerStatusQuestion(sock, msg, cfg) {
    if (!cfg.enabled || !cfg.questionResponseOn || isChannelStatusEvent(msg)) {
        logQuestionDebug(
            `Skipped: enabled=${cfg.enabled} questionResponseOn=${cfg.questionResponseOn} channel=${isChannelStatusEvent(msg)} id=${msg?.key?.id || 'none'}`
        );
        return;
    }

    const questions = extractStatusQuestions(msg);
    if (!questions.length) {
        logQuestionDebug(`No question sticker extracted for id=${msg?.key?.id || 'none'}`);
        return;
    }

    const key = msg?.key;
    const myJid = getBotJid(sock);
    if (!key?.id || !myJid) {
        logQuestionDebug(`Missing key.id or myJid: id=${key?.id || 'none'} myJid=${myJid || 'none'}`);
        return;
    }

    const rawParticipant = key.participant || msg.participant || '';
    const posterJid = await getPosterJid(sock, { ...key, participant: rawParticipant });
    const targetJid = posterJid || rawParticipant;
    if (!targetJid) {
        logQuestionDebug(`Missing targetJid for id=${key.id}`);
        return;
    }

    const lastReply = lastQuestionReplyByPoster.get(targetJid) || 0;
    const waitMs = Math.max(1500, QUESTION_POSTER_COOLDOWN_MS - (Date.now() - lastReply));
    await new Promise((r) => setTimeout(r, waitMs));

    const recipients = Array.from(new Set([targetJid, myJid].filter(Boolean)));

    for (const q of questions) {
        try {
            logQuestionDebug(`Answering question="${q.questionText}" for poster=${targetJid}`);
            const answerText = await generateHumanQuestionReply(q.questionText);
            if (!answerText) {
                logQuestionDebug(`No answerText returned for question="${q.questionText}"`);
                continue;
            }

            const payload = {
                statusQuestionAnswerMessage: {
                    key: {
                        remoteJid: 'status@broadcast',
                        fromMe: false,
                        id: q.parentId || key.id,
                        participant: rawParticipant || posterJid,
                    },
                    text: answerText,
                },
            };

            await sock.relayMessage('status@broadcast', payload, {
                statusJidList: recipients,
            });
            lastQuestionReplyByPoster.set(targetJid, Date.now());
            process.stderr.write(
                `❓ Question ("${q.questionText}") answered for ${targetJid}: "${answerText}"\n`
            );
        } catch (e) {
            logQuestionDebug(`Relay error: ${e.message}`);
            process.stderr.write(`❌ Question answer error: ${e.message}\n`);
        }
    }
}

function buildSlimQuotedStatus(msg, posterJid, rawParticipant) {
    const unwrapped = unwrapStatusMessageContent(msg?.message) || {};
    const slimMessage = {};

    if (unwrapped.imageMessage) {
        const { jpegThumbnail, scansSidecar, midQualityFileSha256, ...restImg } = unwrapped.imageMessage;
        slimMessage.imageMessage = restImg;
    } else if (unwrapped.videoMessage) {
        const { jpegThumbnail, ...restVid } = unwrapped.videoMessage;
        slimMessage.videoMessage = restVid;
    } else if (unwrapped.extendedTextMessage) {
        slimMessage.extendedTextMessage = unwrapped.extendedTextMessage;
    } else if (unwrapped.conversation) {
        slimMessage.conversation = unwrapped.conversation;
    } else {
        slimMessage.conversation = 'Status';
    }

    return {
        key: {
            remoteJid: 'status@broadcast',
            fromMe: false,
            id: msg.key.id,
            ...(posterJid || rawParticipant ? { participant: posterJid || rawParticipant } : {}),
        },
        message: slimMessage,
    };
}

async function replyStatusWithEmoji(sock, msg, cfg) {
    const key = msg?.key;
    if (!cfg.enabled || !cfg.responseEmojiOn || !key?.id || isChannelStatusEvent(msg)) return;

    const rawParticipant = key.participant || msg.participant || '';
    const posterJid = await getPosterJid(sock, { ...key, participant: rawParticipant });
    const targetJid = posterJid || rawParticipant;
    if (!targetJid) return;

    const chosenResponseEmoji = cfg.randomResponseEmoji
        ? pickRandomStatusEmoji()
        : resolveStatusEmoji(cfg.responseEmoji);

    try {
        const quotedStatusMsg = buildSlimQuotedStatus(msg, posterJid, rawParticipant);
        await sock.sendMessage(
            targetJid,
            { text: chosenResponseEmoji },
            { quoted: quotedStatusMsg }
        );
        process.stderr.write(
            `💬 Response emoji (${chosenResponseEmoji}) sent as status reply to ${targetJid}\n`
        );
    } catch (e) {
        process.stderr.write(`❌ Response emoji error: ${e.message}\n`);
    }
}

async function reactToGroupOrBroadcastStatus(sock, msg, reactionEmoji, myJid) {
    const key = msg?.key;
    if (!key?.id) return;

    if (isChannelStatusEvent(msg)) {
        const serverId = key.server_id || msg?.server_id || '';
        if (!serverId) {
            process.stderr.write(
                `⚠️ Channel like skipped: missing server_id for ${key.remoteJid} [id: ${key.id}]\n`
            );
            return;
        }
        try {
            if (typeof sock.newsletterReactMessage === 'function') {
                await sock.newsletterReactMessage(key.remoteJid, String(serverId), reactionEmoji);
                process.stderr.write(
                    `✅ Channel status like (${reactionEmoji}) sent to ${key.remoteJid} [server_id: ${serverId}]\n`
                );
                return;
            }
            if (typeof sock.query === 'function') {
                await sock.query({
                    tag: 'message',
                    attrs: {
                        to: key.remoteJid,
                        type: 'reaction',
                    },
                    content: [
                        {
                            tag: 'reaction',
                            attrs: {
                                id: String(serverId),
                                code: reactionEmoji,
                            },
                        },
                    ],
                });
                process.stderr.write(
                    `✅ Channel status like (${reactionEmoji}) sent via fallback query to ${key.remoteJid} [server_id: ${serverId}]\n`
                );
                return;
            }
            process.stderr.write(
                `⚠️ Channel like skipped: newsletterReactMessage and query are unavailable on socket\n`
            );
        } catch (e) {
            process.stderr.write(
                `❌ Channel like failed (${key.remoteJid} [${serverId}]): ${e.message}\n`
            );
        }
        return;
    }

    const rawParticipant = key.participant || msg.participant || '';
    const posterJid = await getPosterJid(sock, { ...key, participant: rawParticipant });

    const assoc = msg.message?.associatedChildMessage;
    const groupJid =
        (String(key.remoteJid || '').endsWith('@g.us') ? key.remoteJid : null) ||
        assoc?.parentMessageKey?.remoteJid ||
        assoc?.message?.contextInfo?.remoteJid ||
        msg.message?.groupStatusMessageV2?.message?.contextInfo?.remoteJid ||
        msg.message?.groupStatusMessage?.message?.contextInfo?.remoteJid ||
        null;

    if (groupJid && isGroupStatusEvent(msg)) {
        await sock.sendMessage(
            groupJid,
            { react: { text: reactionEmoji, key } },
            { groupStatus: true }
        );
        process.stderr.write(`✅ Group status reaction (${reactionEmoji}) sent to ${groupJid}\n`);
        return;
    }

    const targetJid = posterJid || rawParticipant;
    const recipients = Array.from(new Set([targetJid, myJid].filter(Boolean)));

    await sock.sendMessage(
        'status@broadcast',
        { react: { text: reactionEmoji, key } },
        { statusJidList: recipients }
    );
    process.stderr.write(`✅ Like (${reactionEmoji}) sent to ${targetJid}\n`);
}

async function likeStatus(sock, msg, cfg) {
    const key = msg?.key;
    const myJid = getBotJid(sock);
    if (!cfg.enabled || !cfg.likeOn) return;
    if (!myJid || !key?.id) {
        process.stderr.write(`⚠️ Like skipped: missing bot JID or status key id\n`);
        return;
    }

    const reactionEmoji = cfg.randomEmoji
        ? pickRandomStatusEmoji()
        : resolveStatusEmoji(cfg.emoji);

    const isChannel = isChannelStatusEvent(msg);
    const rawParticipant = key.participant || msg.participant || '';
    if (!isChannel && !rawParticipant) return;

    try {
        await reactToGroupOrBroadcastStatus(sock, msg, reactionEmoji, myJid);
    } catch (e) {
        process.stderr.write(`❌ Like error: ${e.message}\n`);
    }
}

// ---- STRICT SEQUENTIAL VIEW QUEUE (800ms SETTLE, 350ms PACE, VIEW-THEN-LIKE) ----
const viewQueue = [];
const queuedOrViewedIds = new Set();
let isDrainingViewQueue = false;
const MAX_TRACKED_VIEW_IDS = 1500;
const VIEW_PACE_MS = 350;
const RECEIPT_TIMEOUT_MS = 8000;
const MAX_VIEW_RETRIES = 3;

function withTimeout(promise, ms = RECEIPT_TIMEOUT_MS) {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Receipt timed out after ${ms}ms`)), ms);
        }),
    ]).finally(() => clearTimeout(timer));
}

function trackViewedId(id) {
    if (!id) return;
    queuedOrViewedIds.add(id);
    if (queuedOrViewedIds.size > MAX_TRACKED_VIEW_IDS) {
        const oldest = queuedOrViewedIds.values().next().value;
        queuedOrViewedIds.delete(oldest);
    }
}

async function fireReadAndSelfSync(sock, key, participants) {
    let ok = false;

    if (String(key?.remoteJid || '').endsWith('@newsletter')) {
        return true;
    }

    const keysToRead = [key];
    for (const p of participants) {
        if (p && p !== key.participant) {
            keysToRead.push({ ...key, participant: p });
        }
    }

    for (const k of keysToRead) {
        try {
            await withTimeout(sock.readMessages([k]), 6000);
            ok = true;
        } catch (_) {}
    }

    if (key.remoteJid === 'status@broadcast') {
        for (const p of participants) {
            if (typeof sock.sendReceipt === 'function') {
                try {
                    await withTimeout(sock.sendReceipt('status@broadcast', p, [key.id], 'read'), 5000);
                    ok = true;
                } catch (_) {}
                try {
                    await withTimeout(sock.sendReceipt('status@broadcast', p, [key.id], 'read-self'), 5000);
                    ok = true;
                } catch (_) {}
            }

            if (typeof sock.sendNode === 'function') {
                try {
                    await withTimeout(
                        sock.sendNode({
                            tag: 'receipt',
                            attrs: {
                                id: key.id,
                                type: 'read-self',
                                to: 'status@broadcast',
                                participant: p,
                            },
                        }),
                        5000
                    );
                    ok = true;
                } catch (_) {}
            }
        }
    }

    return ok;
}

async function sendPosterOnlyRead(sock, msg) {
    const key = msg?.key;
    if (!key?.id) return false;

    const liveSock = activeSockRef || sock;

    if (isChannelStatusEvent(msg)) {
        return true;
    }

    if (key.remoteJid !== 'status@broadcast') return false;

    const rawParticipant = key.participant || msg.participant || '';
    const altJid = key.participantAlt || key.remoteJidAlt || '';
    const posterJid = rawParticipant
        ? await getPosterJid(sock, { ...key, participant: rawParticipant })
        : '';

    const participants = Array.from(
        new Set([rawParticipant, posterJid, altJid].map((j) => String(j || '').trim()).filter(Boolean))
    );

    let ok = false;

    if (typeof liveSock.sendReceipt === 'function') {
        for (const p of participants) {
            try {
                await withTimeout(liveSock.sendReceipt('status@broadcast', p, [key.id], 'read'), 5000);
                ok = true;
            } catch (_) {}
        }
    }

    if (ok) {
        process.stderr.write(`🙈 Viewed for poster (kept unopened on phone): ${key.id}\n`);
    }
    return ok;
}

async function sendStatusReadWithRetry(sock, msg) {
    const key = msg?.key;
    if (!key?.id) return false;

    const isChannel = isChannelStatusEvent(msg);
    const rawParticipant = key.participant || msg.participant || '';
    const altJid = key.participantAlt || key.remoteJidAlt || '';
    const posterJid = rawParticipant
        ? await getPosterJid(sock, { ...key, participant: rawParticipant })
        : '';

    const participants = Array.from(
        new Set([rawParticipant, posterJid, altJid].map((j) => String(j || '').trim()).filter(Boolean))
    );

    if (!isChannel) {
        await new Promise((r) => setTimeout(r, 800));
    }

    for (let attempt = 1; attempt <= MAX_VIEW_RETRIES; attempt++) {
        const liveSock = activeSockRef || sock;
        const synced = await fireReadAndSelfSync(liveSock, key, participants);

        if (synced) {
            if (isChannel) {
                process.stderr.write(`📺 CHANNEL STATUS SKIPPED READ-MARK ${key.remoteJid} [server_id: ${key.server_id || key.id}]\n`);
                return true;
            }

            process.stderr.write(`👁️ VIEWED + READ-SELF SYNCED ${key.id} (${participants.join(', ')})\n`);

            setTimeout(() => {
                const bgSock = activeSockRef || liveSock;
                if (bgSock) {
                    fireReadAndSelfSync(bgSock, key, participants).catch(() => {});
                }
            }, 4000);

            return true;
        }

        if (attempt < MAX_VIEW_RETRIES) {
            await new Promise((r) => setTimeout(r, 1200 * attempt));
        }
    }

    queuedOrViewedIds.delete(key.id);
    process.stderr.write(`❌ VIEW + SYNC FAILED ${key.id} (${participants.join(', ')})\n`);
    return false;
}

async function drainViewQueue() {
    if (isDrainingViewQueue) return;
    isDrainingViewQueue = true;

    try {
        while (viewQueue.length > 0) {
            const job = viewQueue.shift();
            if (!job?.msg) continue;

            const liveSock = activeSockRef || job.sock;
            if (!liveSock) continue;

            const latestCfg = readAutostatusConfig();
            if (!latestCfg.enabled) continue;

            const viewMode = normalizeViewMode(latestCfg.viewMode);

            // 1. Mark as viewed first, then send like sequentially
            if (viewMode === 'viewed') {
                await sendStatusReadWithRetry(liveSock, job.msg);
            } else {
                await sendPosterOnlyRead(liveSock, job.msg);
            }

            if (latestCfg.likeOn) {
                await withTimeout(likeStatus(liveSock, job.msg, latestCfg), 10000)
                    .catch((e) => process.stderr.write(`❌ Like error: ${e.message}\n`));
            }

            // 2. Run slower tasks in the background so they never block view/like
            if (latestCfg.stickerReactionOn) {
                withTimeout(tapStatusReactionSticker(liveSock, job.msg, latestCfg), 15000)
                    .catch((e) => process.stderr.write(`❌ Sticker reaction error: ${e.message}\n`));
            }

            if (latestCfg.questionResponseOn) {
                withTimeout(answerStatusQuestion(liveSock, job.msg, latestCfg), 25000)
                    .catch((e) => process.stderr.write(`❌ Question answer error: ${e.message}\n`));
            }

            if (latestCfg.responseEmojiOn) {
                withTimeout(replyStatusWithEmoji(liveSock, job.msg, latestCfg), 10000)
                    .catch((e) => process.stderr.write(`❌ Response emoji error: ${e.message}\n`));
            }

            if (viewQueue.length > 0 && VIEW_PACE_MS > 0) {
                await new Promise((r) => setTimeout(r, VIEW_PACE_MS));
            }
        }
    } finally {
        isDrainingViewQueue = false;
        if (viewQueue.length > 0) {
            setImmediate(() => drainViewQueue().catch(() => {}));
        }
    }
}

async function processSingleStatusMessage(sock, msg, cfg) {
    if (sock) activeSockRef = sock;
    const allowed = await shouldViewStatus(sock, msg, cfg);
    if (!allowed) return;

    const id = msg?.key?.id;
    if (id && queuedOrViewedIds.has(id)) return;
    trackViewedId(id);

    viewQueue.push({ sock, msg });
    drainViewQueue().catch(() => {});
}

async function handleStatusUpdate(sock, status) {
    try {
        ensureBackgroundSync(sock);
        const list = Array.isArray(status?.messages)
            ? status.messages
            : status?.key?.remoteJid === 'status@broadcast' || isGroupStatusEvent(status) || isChannelStatusEvent(status)
              ? [status]
              : [];
        if (!list.length) return;

        const cfg = readAutostatusConfig();
        if (!cfg.enabled) return;

        for (const msg of list) {
            await processSingleStatusMessage(sock, msg, cfg);
        }
    } catch (e) {
        process.stderr.write(`❌ Status error: ${e.message}\n`);
    }
}

async function handleBulkStatusUpdate(sock, statusMessages) {
    try {
        ensureBackgroundSync(sock);
        if (!Array.isArray(statusMessages) || !statusMessages.length) return;

        const cfg = readAutostatusConfig();
        if (!cfg.enabled) return;

        for (const msg of statusMessages) {
            await processSingleStatusMessage(sock, msg, cfg);
        }
    } catch (e) {
        process.stderr.write(`❌ Bulk status error: ${e.message}\n`);
    }
}

const parseNumberTokens = (rawArgs) => cleanNumberArray(rawArgs.join(',').split(','));
const formatNumListInline = (nums) => nums.map((n) => `+${n}`).join(', ');

function resolveListTarget(token, langCode = 'en') {
    const resolved = resolveAutostatusSubcommand(token, langCode);
    if (['+inc', 'inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
}

function resolveViewTarget(token, langCode = 'en') {
    const resolved = resolveAutostatusSubcommand(token, langCode);
    if (['viewed', 'view', 'open', 'opened', 'read'].includes(resolved)) return 'viewed';
    if (['unopened', 'silent', 'keep_unopened', 'keepunopened', 'unread', 'tick_only', 'tickonly'].includes(resolved)) {
        return 'unopened';
    }
    return null;
}

async function autoStatusCommand(sock, chatId, message, args = [], userArgs = []) {
    try {
        ensureBackgroundSync(sock);
        if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
        const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
        if (langManager && typeof langManager.syncFromSupabase === 'function') {
            await langManager.syncFromSupabase(uid).catch(() => {});
        }
        const langCode = resolveActiveLang(sock, message);
        if (!isCommandAllowedForLang(message, langCode)) return;

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = message.key.fromMe || (await isOwnerOrSudo(senderId, sock, chatId));
        if (!isOwner) {
            await sock.sendMessage(
                chatId,
                {
                    text: buildStyledMessage(
                        [{ title: getAutostatusText(langCode, 'ownerOnlyTitle'), lines: [getAutostatusText(langCode, 'ownerOnlyLine')] }],
                        null,
                        null,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const current = await syncAutostatusFromSupabaseIfAvailable(sock, true);
        const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
        const first = resolveAutostatusSubcommand(effectiveArgs[0], langCode);
        const second = resolveAutostatusSubcommand(effectiveArgs[1], langCode);
        const restArgs = effectiveArgs.slice(1);

        const cmd = getAutostatusText(langCode, 'cmdName');
        const onCmd = getAutostatusText(langCode, 'cmdOn');
        const offCmd = getAutostatusText(langCode, 'cmdOff');
        const viewCmd = getAutostatusText(langCode, 'cmdView');
        const viewedCmd = getAutostatusText(langCode, 'cmdViewed');
        const unopenedCmd = getAutostatusText(langCode, 'cmdUnopened');
        const likeCmd = getAutostatusText(langCode, 'cmdLike');
        const stickerCmd = getAutostatusText(langCode, 'cmdSticker');
        const reactionCmd = getAutostatusText(langCode, 'cmdReaction');
        const responseCmd = getAutostatusText(langCode, 'cmdResponse');
        const randomCmd = getAutostatusText(langCode, 'cmdRandom');
        const resetCmd = getAutostatusText(langCode, 'cmdReset');
        const emojisCmd = getAutostatusText(langCode, 'cmdEmojis');
        const incCmd = getAutostatusText(langCode, 'cmdInc');
        const excCmd = getAutostatusText(langCode, 'cmdExc');
        const addCmd = getAutostatusText(langCode, 'cmdAdd');
        const removeCmd = getAutostatusText(langCode, 'cmdRemove');
        const numsHint = getAutostatusText(langCode, 'numsHint');
        const numHint = getAutostatusText(langCode, 'numHint');
        const emojiHint = getAutostatusText(langCode, 'emojiHint');

        if (!first) {
            await sock.sendMessage(chatId, { text: formatStatusCard(current, true, langCode) }, { quoted: message });
            return;
        }
        if (first === 'emojis') {
            await sock.sendMessage(chatId, { text: formatAllowedEmojisCard(langCode) }, { quoted: message });
            return;
        }
        if (first === 'status') {
            await sock.sendMessage(chatId, { text: formatStatusCard(current, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'sticker' || first === 'stickers' || first === 'stickerreact') {
            if (second !== 'on' && second !== 'off') {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            `${onCmd.toUpperCase()} / ${offCmd.toUpperCase()}`,
                            `${onCmd} | ${offCmd}`,
                            `.${cmd} ${stickerCmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const targetSticker = second === 'on';
            if (targetSticker && !current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'stickerRequiredTitle'),
                            getAutostatusText(langCode, 'stickerRequiredLine'),
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (current.stickerReactionOn === targetSticker) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `${getAutostatusText(langCode, 'stickerReactions')}: ${formatBoolWithSign(current.stickerReactionOn, langCode)}`,
                            `.${cmd} ${stickerCmd} ${targetSticker ? offCmd : onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, stickerReactionOn: targetSticker }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'question' || first === 'questions' || first === 'questionreply' || first === 'qreply') {
            if (second !== 'on' && second !== 'off') {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            `${onCmd.toUpperCase()} / ${offCmd.toUpperCase()}`,
                            `${onCmd} | ${offCmd}`,
                            `.${cmd} question ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const targetQuestion = second === 'on';
            if (targetQuestion && !current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            'AUTO-STATUS REQUIRED',
                            'Enable Auto-Status first before turning on Question Reply.',
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (current.questionResponseOn === targetQuestion) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `Question Reply: ${formatBoolWithSign(current.questionResponseOn, langCode)}`,
                            `.${cmd} question ${targetQuestion ? offCmd : onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, questionResponseOn: targetQuestion }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'response') {
            if (second === 'on' || second === 'off') {
                const targetRespOn = second === 'on';
                if (targetRespOn && !current.enabled) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                getAutostatusText(langCode, 'responseRequiredTitle'),
                                getAutostatusText(langCode, 'responseRequiredLine'),
                                `.${cmd} ${onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                if (current.responseEmojiOn === targetRespOn) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `${getAutostatusText(langCode, 'responseEmoji')}: ${formatBoolWithSign(current.responseEmojiOn, langCode)}`,
                                `.${cmd} ${responseCmd} ${targetRespOn ? offCmd : onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig(
                    {
                        ...current,
                        responseEmojiOn: targetRespOn,
                        randomResponseEmoji: targetRespOn ? current.randomResponseEmoji : false,
                    },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }
            if (second === 'list') {
                await sock.sendMessage(chatId, { text: formatAllowedEmojisCard(langCode) }, { quoted: message });
                return;
            }
            if (second === 'random') {
                const randMode = resolveAutostatusSubcommand(effectiveArgs[2], langCode);
                if (randMode !== 'on' && randMode !== 'off') {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                `${onCmd.toUpperCase()} / ${offCmd.toUpperCase()}`,
                                `${onCmd} | ${offCmd}`,
                                `.${cmd} ${responseCmd} ${randomCmd} ${onCmd}|${offCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const targetRandomResp = randMode === 'on';
                if (targetRandomResp && !current.enabled) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                getAutostatusText(langCode, 'responseRequiredTitle'),
                                getAutostatusText(langCode, 'responseRequiredLine'),
                                `.${cmd} ${onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                if (current.randomResponseEmoji === targetRandomResp && (!targetRandomResp || current.responseEmojiOn)) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `🎲 ${getAutostatusText(langCode, 'randomResponseMode')}: ${formatBoolWithSign(current.randomResponseEmoji, langCode)}`,
                                `.${cmd} ${responseCmd} ${randomCmd} ${targetRandomResp ? offCmd : onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig(
                    {
                        ...current,
                        responseEmojiOn: targetRandomResp ? true : current.responseEmojiOn,
                        randomResponseEmoji: targetRandomResp,
                    },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }
            if (second === 'reset') {
                if (current.responseEmoji === DEFAULT_STATUS_EMOJI && !current.randomResponseEmoji) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `${getAutostatusText(langCode, 'responseEmoji')}: ${DEFAULT_STATUS_EMOJI}`,
                                `.${cmd} ${responseCmd} ❤️`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig(
                    { ...current, responseEmoji: DEFAULT_STATUS_EMOJI, randomResponseEmoji: false },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }

            const rawEmojiArg = restArgs.join('').trim();
            if (!rawEmojiArg || !isAllowedStatusEmoji(rawEmojiArg)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'invalidEmojiTitle'),
                            getAutostatusText(langCode, 'invalidEmojiLine'),
                            `.${cmd} ${responseCmd} ${emojiHint} | .${cmd} ${responseCmd} ${randomCmd} ${onCmd}|${offCmd} | .${cmd} ${responseCmd} ${resetCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (!current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'responseRequiredTitle'),
                            getAutostatusText(langCode, 'responseRequiredLine'),
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const chosenRespEmoji = resolveStatusEmoji(rawEmojiArg);
            if (current.responseEmoji === chosenRespEmoji && !current.randomResponseEmoji && current.responseEmojiOn) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `${getAutostatusText(langCode, 'responseEmoji')}: ${chosenRespEmoji}`,
                            `.${cmd} ${responseCmd} ${resetCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                { ...current, responseEmojiOn: true, responseEmoji: chosenRespEmoji, randomResponseEmoji: false },
                uid
            );
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'view') {
            const targetView = resolveViewTarget(effectiveArgs[1], langCode);
            if (!targetView) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            `${viewedCmd.toUpperCase()} / ${unopenedCmd.toUpperCase()}`,
                            `${viewedCmd} | ${unopenedCmd}`,
                            `.${cmd} ${viewCmd} ${viewedCmd}|${unopenedCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (targetView === 'unopened' && !current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            'AUTO-STATUS REQUIRED',
                            'Enable Auto-Status first before setting Keep Unopened.',
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (normalizeViewMode(current.viewMode) === targetView) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `${getAutostatusText(langCode, 'viewMode')}: ${formatViewModeLabel(current.viewMode, langCode)}`,
                            `.${cmd} ${viewCmd} ${targetView === 'viewed' ? unopenedCmd : viewedCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, viewMode: targetView }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'on' || first === 'enable') {
            if (current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyEnabledTitle'),
                            getAutostatusText(langCode, 'alreadyEnabledLine'),
                            `.${cmd} ${offCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, enabled: true }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'off' || first === 'disable') {
            if (!current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyDisabledTitle'),
                            getAutostatusText(langCode, 'alreadyDisabledLine'),
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                {
                    ...current,
                    enabled: false,
                    likeOn: false,
                    stickerReactionOn: false,
                    questionResponseOn: false,
                    responseEmojiOn: false,
                    randomEmoji: false,
                    randomResponseEmoji: false,
                    viewMode: 'viewed',
                },
                uid
            );
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'autostatuslike') {
            if (second !== 'on' && second !== 'off') {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            `${onCmd.toUpperCase()} / ${offCmd.toUpperCase()}`,
                            `${onCmd} | ${offCmd}`,
                            `.${cmd} ${likeCmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const targetLike = second === 'on';
            if (targetLike && !current.enabled) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'likesRequiredTitle'),
                            getAutostatusText(langCode, 'likesRequiredLine'),
                            `.${cmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (current.likeOn === targetLike) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `${getAutostatusText(langCode, 'likes')}: ${formatBoolWithSign(current.likeOn, langCode)}`,
                            `.${cmd} ${likeCmd} ${targetLike ? offCmd : onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                {
                    ...current,
                    likeOn: targetLike,
                    randomEmoji: targetLike ? current.randomEmoji : false,
                    viewMode: current.viewMode,
                },
                uid
            );
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'reaction') {
            const rawEmojiArg = restArgs.join('').trim();
            if (!rawEmojiArg) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'invalidEmojiTitle'),
                            getAutostatusText(langCode, 'invalidEmojiLine'),
                            `.${cmd} ${reactionCmd} ${emojiHint} | .${cmd} ${emojisCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (second === 'list') {
                await sock.sendMessage(chatId, { text: formatAllowedEmojisCard(langCode) }, { quoted: message });
                return;
            }
            if (second === 'random') {
                const randMode = resolveAutostatusSubcommand(effectiveArgs[2], langCode);
                if (randMode !== 'on' && randMode !== 'off') {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                `${onCmd.toUpperCase()} / ${offCmd.toUpperCase()}`,
                                `${onCmd} | ${offCmd}`,
                                `.${cmd} ${reactionCmd} ${randomCmd} ${onCmd}|${offCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const targetRandom = randMode === 'on';
                if (targetRandom && (!current.enabled || !current.likeOn)) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                getAutostatusText(langCode, 'likesRequiredTitle'),
                                getAutostatusText(langCode, 'likesRequiredLine'),
                                `.${cmd} ${likeCmd} ${onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                if (current.randomEmoji === targetRandom) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `🎲 ${getAutostatusText(langCode, 'randomMode')}: ${formatBoolWithSign(current.randomEmoji, langCode)}`,
                                `.${cmd} ${reactionCmd} ${randomCmd} ${targetRandom ? offCmd : onCmd}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig({ ...current, randomEmoji: targetRandom }, uid);
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }
            if (second === 'reset') {
                if (current.emoji === DEFAULT_STATUS_EMOJI && !current.randomEmoji) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `${getAutostatusText(langCode, 'reactionEmoji')}: ${DEFAULT_STATUS_EMOJI}`,
                                `.${cmd} ${reactionCmd} 🔥`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig({ ...current, emoji: DEFAULT_STATUS_EMOJI, randomEmoji: false }, uid);
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }
            if (!current.enabled || !current.likeOn) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'likesRequiredTitle'),
                            getAutostatusText(langCode, 'likesRequiredLine'),
                            `.${cmd} ${likeCmd} ${onCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            if (!isAllowedStatusEmoji(rawEmojiArg)) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'invalidEmojiTitle'),
                            getAutostatusText(langCode, 'invalidEmojiLine'),
                            `.${cmd} ${reactionCmd} 🔥`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const chosenEmoji = resolveStatusEmoji(rawEmojiArg);
            if (current.emoji === chosenEmoji && !current.randomEmoji) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadySetTitle'),
                            `${getAutostatusText(langCode, 'reactionEmoji')}: ${chosenEmoji}`,
                            `.${cmd} ${reactionCmd} ${resetCmd}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, emoji: chosenEmoji, randomEmoji: false }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (['list', 'numbers', 'nums', 'show'].includes(first)) {
            await sock.sendMessage(
                chatId,
                { text: formatNumberListCard(current, resolveListTarget(second, langCode) || 'both', langCode) },
                { quoted: message }
            );
            return;
        }
        if (['inc', 'exc'].includes(first) && ['list', 'numbers', 'nums', 'show'].includes(second)) {
            await sock.sendMessage(
                chatId,
                { text: formatNumberListCard(current, first === 'inc' ? 'include' : 'exclude', langCode) },
                { quoted: message }
            );
            return;
        }
        if (['+inc', 'addinc', 'incadd'].includes(first)) {
            const nums = parseNumberTokens(restArgs);
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'missingNumTitle'),
                            getAutostatusText(langCode, 'missingNumLine'),
                            `.${cmd} +${incCmd} ${numsHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const existingSet = new Set(current.includeNumbers || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const alreadyNums = nums.filter((n) => existingSet.has(n));
            if (!newNums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyAddedTitle'),
                            `+ ${formatNumListInline(alreadyNums)}`,
                            getAutostatusText(langCode, 'alreadyInListTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                { ...current, includeNumbers: [...(current.includeNumbers || []), ...newNums] },
                uid
            );
            const suffix = alreadyNums.length
                ? `\n${formatAlreadyCard(getAutostatusText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutostatusText(langCode, 'alreadyInListTip'), langCode)}`
                : '';
            await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'include', langCode)}${suffix}` }, { quoted: message });
            return;
        }
        if (['+exc', 'addexc', 'excadd'].includes(first)) {
            const nums = parseNumberTokens(restArgs);
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'missingNumTitle'),
                            getAutostatusText(langCode, 'missingNumLine'),
                            `.${cmd} -${excCmd} ${numsHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const existingSet = new Set(current.excludeNumbers || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const alreadyNums = nums.filter((n) => existingSet.has(n));
            if (!newNums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyAddedTitle'),
                            `- ${formatNumListInline(alreadyNums)}`,
                            getAutostatusText(langCode, 'alreadyInListTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                { ...current, excludeNumbers: [...(current.excludeNumbers || []), ...newNums] },
                uid
            );
            const suffix = alreadyNums.length
                ? `\n${formatAlreadyCard(getAutostatusText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutostatusText(langCode, 'alreadyInListTip'), langCode)}`
                : '';
            await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, 'exclude', langCode)}${suffix}` }, { quoted: message });
            return;
        }
        if (first === 'include' || first === 'exclude') {
            const listKey = first === 'include' ? 'includeNumbers' : 'excludeNumbers';
            const label =
                first === 'include'
                    ? getAutostatusText(langCode, 'include')
                    : getAutostatusText(langCode, 'exclude');

            if (second === 'add') {
                const nums = parseNumberTokens(effectiveArgs.slice(2));
                if (!nums.length) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                getAutostatusText(langCode, 'missingNumTitle'),
                                getAutostatusText(langCode, 'missingNumLine'),
                                `.${cmd} +${addCmd} ${numHint}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const existingSet = new Set(current[listKey] || []);
                const newNums = nums.filter((n) => !existingSet.has(n));
                const updated = saveAutostatusConfig(
                    {
                        ...current,
                        filterType: first,
                        includeMode: first === 'include',
                        [listKey]: [...(current[listKey] || []), ...newNums],
                    },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
                return;
            }
            if (['remove', 'del', 'delete'].includes(second)) {
                const nums = parseNumberTokens(effectiveArgs.slice(2));
                if (!nums.length) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatUsageCard(
                                getAutostatusText(langCode, 'missingNumTitle'),
                                getAutostatusText(langCode, 'missingNumLine'),
                                `.${cmd} -${removeCmd} ${numHint}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const rem = new Set(nums);
                const updated = saveAutostatusConfig(
                    {
                        ...current,
                        filterType: first,
                        includeMode: first === 'include',
                        [listKey]: (current[listKey] || []).filter((n) => !rem.has(n)),
                    },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatNumberListCard(updated, first, langCode) }, { quoted: message });
                return;
            }
            const nums = parseNumberTokens(restArgs);
            if (!nums.length) {
                if (current.filterType === first) {
                    await sock.sendMessage(
                        chatId,
                        {
                            text: formatAlreadyCard(
                                getAutostatusText(langCode, 'alreadySetTitle'),
                                `*${label}*`,
                                `.${cmd} +${addCmd} ${numHint}`,
                                langCode
                            ),
                        },
                        { quoted: message }
                    );
                    return;
                }
                const updated = saveAutostatusConfig(
                    { ...current, filterType: first, includeMode: first === 'include' },
                    uid
                );
                await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
                return;
            }
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const updated = saveAutostatusConfig(
                {
                    ...current,
                    filterType: first,
                    includeMode: first === 'include',
                    [listKey]: [...(current[listKey] || []), ...newNums],
                },
                uid
            );
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode) }, { quoted: message });
            return;
        }
        if (first === 'add') {
            const explicitTarget = resolveListTarget(second, langCode);
            const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
            const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'missingNumTitle'),
                            getAutostatusText(langCode, 'missingNumLine'),
                            `.${cmd} +${addCmd} ${numsHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            const alreadyNums = nums.filter((n) => existingSet.has(n));
            if (!newNums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyAddedTitle'),
                            `+ ${formatNumListInline(alreadyNums)}`,
                            getAutostatusText(langCode, 'alreadyInListTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig(
                { ...current, [listKey]: [...(current[listKey] || []), ...newNums] },
                uid
            );
            const suffix = alreadyNums.length
                ? `\n${formatAlreadyCard(getAutostatusText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutostatusText(langCode, 'alreadyInListTip'), langCode)}`
                : '';
            await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
            return;
        }
        if (['remove', 'del', 'delete'].includes(first)) {
            const explicitTarget = resolveListTarget(second, langCode);
            const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
            const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
            if (!nums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getAutostatusText(langCode, 'missingNumTitle'),
                            getAutostatusText(langCode, 'missingNumLine'),
                            `.${cmd} -${removeCmd} ${numHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
            const currentArr = current[listKey] || [];
            const existingSet = new Set(currentArr);
            const foundNums = nums.filter((n) => existingSet.has(n));
            const missingNums = nums.filter((n) => !existingSet.has(n));
            if (!foundNums.length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'notInListTitle'),
                            `- ${formatNumListInline(missingNums)}`,
                            getAutostatusText(langCode, 'nothingToRemoveTip'),
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const removeSet = new Set(foundNums);
            const updated = saveAutostatusConfig(
                { ...current, [listKey]: currentArr.filter((n) => !removeSet.has(n)) },
                uid
            );
            const suffix = missingNums.length
                ? `\n${formatAlreadyCard(getAutostatusText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutostatusText(langCode, 'nothingToRemoveTip'), langCode)}`
                : '';
            await sock.sendMessage(chatId, { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` }, { quoted: message });
            return;
        }
        if (first === 'clear') {
            const explicitTarget = resolveListTarget(second, langCode);
            const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
            const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
            if (!(current[listKey] || []).length) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutostatusText(langCode, 'alreadyEmptyTitle'),
                            getAutostatusText(langCode, 'listEmptyTip'),
                            `.${cmd} +${addCmd} ${numHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutostatusConfig({ ...current, [listKey]: [] }, uid);
            await sock.sendMessage(chatId, { text: formatStatusCard(updated, false, langCode, target) }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, { text: buildStyledMessage([getCommandListSection(langCode)], null, null, langCode) }, { quoted: message });
    } catch (e) {
        process.stderr.write(`❌ Auto-Status command error: ${e.message}\n`);
    }
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutostatusConfig,
    readAutostatusConfig,
    isAutoStatusEnabled,
    isStatusLikeEnabled,
    saveAutostatusConfig,
    syncAutostatusFromSupabaseIfAvailable,
    syncAutostatusNow,
    buildStyledMessage,
    formatStatusCard,
    formatNumberListCard,
    handleStatusUpdate,
    handleBulkStatusUpdate,
    autoStatusCommand,
};
