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

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autoread.json');
const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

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

    const n = normalizeToken(withoutPrefix);
    const active = String(langCode || 'en').toLowerCase();
    const expectedCmd = getAutoreadText(active, 'cmdName');
    return (
        Boolean(expectedCmd && n === normalizeToken(expectedCmd)) ||
        (n === 'autoread' && (active === 'en' || active === 'pcm'))
    );
}

const DEFAULT_CONFIG = {
    enabled: false,
    style: 'viewed',
    markViewed: true,
    voiceNoteReadType: 'played',
    viewOnceReadType: 'opened',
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
let activeSockRef = null;
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 600000;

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

function normalizeVoiceNoteReadType(raw = {}) {
    const candidate =
        raw.voiceNoteReadType ??
        raw.voiceNoteMode ??
        raw.autoreadVoiceNoteMode ??
        raw.pttReadType ??
        '';
    const normalized = String(candidate || '').toLowerCase().trim();
    if (
        normalized === 'unplayed' ||
        normalized === 'not_played' ||
        normalized === 'notplayed' ||
        normalized === 'unread_ptt' ||
        raw.markVoiceNotePlayed === false
    ) {
        return 'unplayed';
    }
    return 'played';
}

function normalizeViewOnceReadType(raw = {}) {
    const candidate =
        raw.viewOnceReadType ??
        raw.viewOnceMode ??
        raw.autoreadViewOnceMode ??
        '';
    const normalized = String(candidate || '').toLowerCase().trim();
    if (
        normalized === 'unopened' ||
        normalized === 'not_opened' ||
        normalized === 'notopened' ||
        normalized === 'unread_view_once' ||
        raw.markViewOnceOpened === false
    ) {
        return 'unopened';
    }
    return 'opened';
}

function normalizeAutoreadConfig(raw = {}) {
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

    const style =
        raw.style === 'blue_tick_only' || raw.markViewed === false
            ? 'blue_tick_only'
            : 'viewed';

    const voiceNoteReadType = normalizeVoiceNoteReadType(raw);
    const viewOnceReadType = normalizeViewOnceReadType(raw);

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

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        style,
        markViewed: style === 'viewed',
        voiceNoteReadType,
        viewOnceReadType,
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
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return normalizeAutoreadConfig(parsed);
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutoreadEnabled() {
    return Boolean(readAutoreadConfig().enabled);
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

async function pushAutoreadToSupabase(normalized, userIdOverride = null) {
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
        if (!getRes.ok) {
            console.error('autoread push GET HTTP:', getRes.status);
            return;
        }
        const rows = await getRes.json();
        const existingControls =
            rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                ? rows[0].bot_controls
                : {};

        const syncedReadMode =
            normalized.style === 'blue_tick_only' ? 'unviewed_green' : 'read';
        const existingReactCfg =
            existingControls.autoreactConfig &&
            typeof existingControls.autoreactConfig === 'object'
                ? existingControls.autoreactConfig
                : null;

        const nextControls = {
            ...existingControls,
            autoread: normalized.enabled,
            autoreadStyle: normalized.style,
            autoreadVoiceNoteMode: normalized.voiceNoteReadType,
            autoreadViewOnceMode: normalized.viewOnceReadType,
            autoreadConfig: normalized,
            ...(existingReactCfg
                ? {
                      autoreactReadMode: syncedReadMode,
                      autoreactConfig: {
                          ...existingReactCfg,
                          readMode: syncedReadMode,
                      },
                  }
                : {}),
        };

        const patchRes = await fetch(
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
        if (!patchRes.ok) {
            console.error('autoread push PATCH HTTP:', patchRes.status);
        } else {
            try {
                const reactionsMod = require('../lib/reactions');
                if (typeof reactionsMod.syncAutoReactNow === 'function') {
                    reactionsMod.syncAutoReactNow(activeSockRef).catch(() => {});
                }
            } catch (_) {}
        }
    } catch (e) {
        console.error('autoread push error:', e.message);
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

function saveAutoreadConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeAutoreadConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    lastRemoteSyncAt = Date.now();
    pushAutoreadToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

async function syncAutoreadFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }

    const localCfg = readAutoreadConfig();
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
        if (!res.ok) {
            console.error('autoread sync HTTP:', res.status);
            return localCfg;
        }
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (!remoteControls || typeof remoteControls !== 'object') {
            return localCfg;
        }

        const remoteAr =
            remoteControls.autoreadConfig && typeof remoteControls.autoreadConfig === 'object'
                ? remoteControls.autoreadConfig
                : {};

        const normalizedRemote = normalizeAutoreadConfig({
            ...remoteAr,
            enabled:
                typeof remoteControls.autoread === 'boolean'
                    ? remoteControls.autoread
                    : typeof remoteAr.enabled === 'boolean'
                        ? remoteAr.enabled
                        : localCfg.enabled,
            style:
                remoteControls.autoreadStyle ||
                remoteAr.style ||
                localCfg.style ||
                'viewed',
            voiceNoteReadType:
                remoteControls.autoreadVoiceNoteMode ??
                remoteAr.voiceNoteReadType ??
                remoteAr.voiceNoteMode ??
                localCfg.voiceNoteReadType ??
                'played',
            viewOnceReadType:
                remoteControls.autoreadViewOnceMode ??
                remoteAr.viewOnceReadType ??
                remoteAr.viewOnceMode ??
                localCfg.viewOnceReadType ??
                'opened',
        });

        if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
            writeConfigDiskOnly(normalizedRemote);
        }
        return normalizedRemote;
    } catch (e) {
        console.error('autoread sync error:', e.message);
    }

    return localCfg;
}

async function syncAutoreadNow(sock = null) {
    return syncAutoreadFromSupabaseIfAvailable(sock, true);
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
    return buildStyledMessage(
        [
            {
                title: `⚠️ ${title}`,
                lines: [
                    statusLine,
                    '',
                    `💡 ${tipLine}`,
                ],
            },
        ],
        null,
        null,
        langCode
    );
}

function formatUsageCard(title, detailLine, syntaxLine, langCode = 'en') {
    return buildStyledMessage(
        [
            {
                title: `✕ ${title}`,
                lines: [
                    detailLine,
                    `• ${syntaxLine}`,
                ],
            },
        ],
        null,
        null,
        langCode
    );
}

function formatBoolWithSign(isOn, langCode = 'en') {
    const sign = isOn ? getAutoreadText(langCode, 'onSign') : getAutoreadText(langCode, 'offSign');
    const word = isOn ? getAutoreadText(langCode, 'on') : getAutoreadText(langCode, 'off');
    return `${sign} ${word}`;
}

function getCommandListSection(langCode = 'en') {
    const cmd = getAutoreadText(langCode, 'cmdName');
    const onCmd = getAutoreadText(langCode, 'cmdOn');
    const offCmd = getAutoreadText(langCode, 'cmdOff');
    const blueCmd = getAutoreadText(langCode, 'cmdBluetick');
    const viewedCmd = getAutoreadText(langCode, 'cmdViewed');
    const voiceCmd = getAutoreadText(langCode, 'cmdVoicenote');
    const playedCmd = getAutoreadText(langCode, 'cmdPlayed');
    const unplayedCmd = getAutoreadText(langCode, 'cmdUnplayed');
    const viewOnceCmd = getAutoreadText(langCode, 'cmdViewonce');
    const openedCmd = getAutoreadText(langCode, 'cmdOpened');
    const unopenedCmd = getAutoreadText(langCode, 'cmdUnopened');
    const allCmd = getAutoreadText(langCode, 'cmdAll');
    const groupsCmd = getAutoreadText(langCode, 'cmdGroups');
    const dmsCmd = getAutoreadText(langCode, 'cmdDms');
    const incCmd = getAutoreadText(langCode, 'cmdInc');
    const excCmd = getAutoreadText(langCode, 'cmdExc');
    const addCmd = getAutoreadText(langCode, 'cmdAdd');
    const removeCmd = getAutoreadText(langCode, 'cmdRemove');
    const clearCmd = getAutoreadText(langCode, 'cmdClear');
    const listCmd = getAutoreadText(langCode, 'cmdList');
    const statusCmd = getAutoreadText(langCode, 'cmdStatus');
    const numsHint = getAutoreadText(langCode, 'numsHint');
    const numHint = getAutoreadText(langCode, 'numHint');

    return {
        title: getAutoreadText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${onCmd}`,
            `• .${cmd} ${offCmd}`,
            `• .${cmd} ${blueCmd}`,
            `• .${cmd} ${viewedCmd}`,
            `• .${cmd} ${voiceCmd} ${playedCmd}`,
            `• .${cmd} ${voiceCmd} ${unplayedCmd}`,
            `• .${cmd} ${viewOnceCmd} ${openedCmd}`,
            `• .${cmd} ${viewOnceCmd} ${unopenedCmd}`,
            `• .${cmd} ${allCmd}`,
            `• .${cmd} ${groupsCmd}`,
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
    if (!Array.isArray(nums) || nums.length === 0) return getAutoreadText(langCode, 'none');
    return nums.map((n) => `+${n}`).join(', ');
}

function formatStatusCard(config, includeCommands = false, langCode = 'en', clearedTarget = null) {
    const cfg = normalizeAutoreadConfig(config);
    const styleLabel =
        cfg.style === 'blue_tick_only'
            ? getAutoreadText(langCode, 'blueTick')
            : getAutoreadText(langCode, 'viewed');
    const voiceNoteHeading = getAutoreadText(langCode, 'voiceNoteLabel');
    const voiceNoteLabel =
        cfg.voiceNoteReadType === 'unplayed'
            ? getAutoreadText(langCode, 'unplayed')
            : getAutoreadText(langCode, 'played');
    const viewOnceHeading = getAutoreadText(langCode, 'viewOnceLabel');
    const viewOnceLabel =
        cfg.viewOnceReadType === 'unopened'
            ? getAutoreadText(langCode, 'unopened')
            : getAutoreadText(langCode, 'opened');
    const filterLabel =
        cfg.filterType === 'exclude'
            ? getAutoreadText(langCode, 'exclude')
            : getAutoreadText(langCode, 'include');

    const clearedLabel =
        clearedTarget === 'exclude'
            ? getAutoreadText(langCode, 'exclude')
            : clearedTarget === 'include'
                ? getAutoreadText(langCode, 'include')
                : null;

    const lines = [
        `⚡ ${getAutoreadText(langCode, 'status')}: ${formatBoolWithSign(cfg.enabled, langCode)}`,
        `👁️ ${getAutoreadText(langCode, 'style')}: ${styleLabel}`,
        `🎙️ ${voiceNoteHeading}: ${voiceNoteLabel}`,
        `🔒 ${viewOnceHeading}: ${viewOnceLabel}`,
        `🌐 ${getAutoreadText(langCode, 'allChats')}: ${formatBoolWithSign(cfg.allChats, langCode)}`,
        `👥 ${getAutoreadText(langCode, 'groups')}: ${formatBoolWithSign(cfg.groups, langCode)}`,
        `💬 ${getAutoreadText(langCode, 'dms')}: ${formatBoolWithSign(cfg.dms, langCode)}`,
        `📋 ${getAutoreadText(langCode, 'filter')}: ${filterLabel}`,
    ];

    if (clearedLabel) {
        lines.push(`🗑️ Cleared: ${clearedLabel} (0)`);
    }

    lines.push(
        `➕ ${getAutoreadText(langCode, 'inc')}: ${formatCompactNums(cfg.includeNumbers, langCode)}`,
        `➖ ${getAutoreadText(langCode, 'exc')}: ${formatCompactNums(cfg.excludeNumbers, langCode)}`
    );

    const sections = [
        {
            title: getAutoreadText(langCode, 'settingsTitle'),
            lines,
        },
    ];

    if (includeCommands) {
        sections.push(getCommandListSection(langCode));
    }

    return buildStyledMessage(sections, null, null, langCode);
}

function formatNumberListCard(config, target = 'both', langCode = 'en') {
    const cfg = normalizeAutoreadConfig(config);
    const sections = [];
    const incTag = getAutoreadText(langCode, 'inc');
    const excTag = getAutoreadText(langCode, 'exc');
    const noneWord = getAutoreadText(langCode, 'none');

    if (target === 'include' || target === 'both') {
        const incLines = cfg.includeNumbers.length
            ? cfg.includeNumbers.map((n, idx) => `+ ${incTag} ${idx + 1}: +${n}`)
            : [`+ ${incTag}: ${noneWord}`];
        sections.push({
            title: `+ ${incTag.toUpperCase()} (${cfg.includeNumbers.length})`,
            lines: incLines,
        });
    }

    if (target === 'exclude' || target === 'both') {
        const excLines = cfg.excludeNumbers.length
            ? cfg.excludeNumbers.map((n, idx) => `- ${excTag} ${idx + 1}: +${n}`)
            : [`- ${excTag}: ${noneWord}`];
        sections.push({
            title: `- ${excTag.toUpperCase()} (${cfg.excludeNumbers.length})`,
            lines: excLines,
        });
    }

    return buildStyledMessage(sections, null, null, langCode);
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

function matchesChatTarget(remoteJid, cfg) {
    if (cfg.allChats || (cfg.groups && cfg.dms)) return true;
    const isGroup = String(remoteJid || '').endsWith('@g.us');
    if (isGroup) return Boolean(cfg.groups);
    return Boolean(cfg.dms);
}

function numberMatchesList(senderNumber, list) {
    if (!senderNumber || !Array.isArray(list) || list.length === 0) return false;
    return list.some(
        (entry) =>
            entry === senderNumber ||
            senderNumber.endsWith(entry) ||
            entry.endsWith(senderNumber)
    );
}

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') {
        if (!cfg.includeNumbers.length) return true;
        return numberMatchesList(senderNumber, cfg.includeNumbers);
    }

    if (!cfg.excludeNumbers.length) return true;
    return !numberMatchesList(senderNumber, cfg.excludeNumbers);
}

function unwrapAutoreadMessage(rawMessage) {
    let m = rawMessage;
    for (let i = 0; i < 6 && m && typeof m === 'object'; i++) {
        if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
        else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
        else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
        else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
        else if (m.documentWithCaptionMessage?.message) m = m.documentWithCaptionMessage.message;
        else break;
    }
    return m || {};
}

function isViewOnceMessage(msg) {
    const raw = msg?.message;
    if (!raw || typeof raw !== 'object') return false;
    const outer = raw.ephemeralMessage?.message || raw;
    if (
        outer.viewOnceMessage ||
        outer.viewOnceMessageV2 ||
        outer.viewOnceMessageV2Extension
    ) {
        return true;
    }
    const unwrapped = unwrapAutoreadMessage(raw);
    return Boolean(
        unwrapped?.imageMessage?.viewOnce ||
        unwrapped?.videoMessage?.viewOnce ||
        unwrapped?.audioMessage?.viewOnce
    );
}

function isVoiceNoteMessage(msg) {
    if (isViewOnceMessage(msg)) return false;
    const unwrapped = unwrapAutoreadMessage(msg?.message);
    return Boolean(unwrapped?.audioMessage && unwrapped.audioMessage.ptt);
}

function markStoreVoiceNotePlayed(remoteJid, msgId) {
    if (!remoteJid || !msgId) return;
    try {
        const store = require('../lib/lightweight_store');
        const bucket = store?.messages?.[remoteJid];
        if (bucket && typeof bucket === 'object') {
            const entry = bucket[msgId];
            if (entry && typeof entry === 'object') {
                entry.played = true;
            }
        }
    } catch (_) {}
}

async function sendPlayedReceiptIfVoiceNote(sock, msg, remoteJid, cfg) {
    if (cfg.voiceNoteReadType !== 'played') return;
    if (!isVoiceNoteMessage(msg)) return;

    const participant = msg.key?.participant || undefined;
    const msgId = msg.key?.id;
    if (!msgId) return;

    const isChannel = String(remoteJid || '').endsWith('@newsletter');
    if (isChannel) {
        markStoreVoiceNotePlayed(remoteJid, msgId);
        const serverId = msg.key?.server_id;
        process.stderr.write(`🎙️ channel VN | server_id: ${serverId}\n`);
        if (serverId && typeof sock.sendNode === 'function') {
            try {
                await sock.sendNode({
                    tag: 'receipt',
                    attrs: {
                        to: remoteJid,
                        type: 'view',
                        id: sock.generateMessageTag ? sock.generateMessageTag() : String(Date.now()),
                    },
                    content: [{ tag: 'list', attrs: {}, content: [
                        { tag: 'item', attrs: { server_id: String(serverId) } },
                    ] }],
                });
                process.stderr.write('🎙️ channel view receipt sent\n');
            } catch (e) {
                process.stderr.write(`🎙️ channel view receipt failed: ${e.message}\n`);
            }
        }
        return;
    }

    try {
        if (typeof sock.sendReadReceipt === 'function') {
            await sock.sendReadReceipt(remoteJid, participant, [msgId], 'played');
            return;
        }
    } catch (e) {}

    try {
        if (typeof sock.sendReceipt === 'function') {
            await sock.sendReceipt(remoteJid, participant, [msgId], 'played');
        }
    } catch (e) {}
}

async function sendReadReceiptForMessage(sock, msg, remoteJid, cleanKey, cfg) {
    const participant = msg.key?.participant || undefined;
    const msgId = msg.key?.id;
    const isViewOnce = isViewOnceMessage(msg);

    if (isViewOnce) {
        process.stderr.write(
            `[AUTOREAD-VO] key=${JSON.stringify(msg.key)} | msgKeys=${JSON.stringify(Object.keys(msg.message || {}))} | voMode=${cfg.viewOnceReadType || 'opened'}\n`
        );
    }

    let sent = false;
    if (typeof sock.readMessages === 'function') {
        try {
            await sock.readMessages([msg.key]);
            sent = true;
            if (isViewOnce) process.stderr.write(`[AUTOREAD-VO] readMessages OK\n`);
        } catch (err) {
            if (isViewOnce) process.stderr.write(`[AUTOREAD-VO] readMessages ERR: ${err?.message || err}\n`);
        }
    }

    if (typeof sock.sendReceipt === 'function') {
        try {
            await sock.sendReceipt(remoteJid, participant, [msgId], 'read');
            sent = true;
            if (isViewOnce) process.stderr.write(`[AUTOREAD-VO] sendReceipt(read) OK\n`);
        } catch (err) {
            if (isViewOnce) process.stderr.write(`[AUTOREAD-VO] sendReceipt(read) ERR: ${err?.message || err}\n`);
        }

        if (isViewOnce && (cfg.viewOnceReadType || 'opened') === 'opened') {
            try {
                await sock.sendReceipt(remoteJid, participant, [msgId], 'played');
                process.stderr.write(`[AUTOREAD-VO] sendReceipt(played) OK\n`);
            } catch (err) {
                process.stderr.write(`[AUTOREAD-VO] sendReceipt(played) ERR: ${err?.message || err}\n`);
            }
        }
    }

    if (!sent && typeof sock.readMessages === 'function') {
        await sock.readMessages([cleanKey]);
        sent = true;
    }

    return sent;
}

async function handleAutoreadMessage(sock, msg, overrideConfig = null) {
    try {
        if (!sock || !msg?.key || msg.key.fromMe) return false;

        const remoteJid = msg.key.remoteJid || '';
        if (!remoteJid || remoteJid === 'status@broadcast') return false;

        const cfg = overrideConfig
            ? normalizeAutoreadConfig(overrideConfig)
            : await syncAutoreadFromSupabaseIfAvailable(sock, false);

        if (!cfg.enabled) return false;

        const isViewOnce = isViewOnceMessage(msg);
        const isChannel = remoteJid.endsWith('@newsletter');

        if (!isChannel) {
            if (!matchesChatTarget(remoteJid, cfg)) {
                if (isViewOnce) {
                    process.stderr.write(`[AUTOREAD-VO] skipped by chat filter | remoteJid=${remoteJid} | mode=${cfg.mode}\n`);
                }
                return false;
            }

            const senderNumber = await extractSenderNumber(sock, msg, remoteJid);
            if (!matchesFilter(senderNumber, cfg)) {
                if (isViewOnce) {
                    process.stderr.write(`[AUTOREAD-VO] skipped by number filter | sender=${senderNumber}\n`);
                }
                return false;
            }
        }

        if (isViewOnce) {
            process.stderr.write(
                `[AUTOREAD-VO] entered | remoteJid=${remoteJid} | style=${cfg.style} | voMode=${cfg.viewOnceReadType}\n`
            );
        }

        const ts = Number(
            msg.messageTimestamp?.low ??
                msg.messageTimestamp ??
                Math.floor(Date.now() / 1000)
        );
        const cleanKey = {
            remoteJid,
            fromMe: false,
            id: msg.key.id,
            ...(msg.key.participant ? { participant: msg.key.participant } : {}),
        };

        if (isChannel) {
            let marked = false;
            if (typeof sock.readMessages === 'function') {
                try {
                    await sock.readMessages([msg.key]);
                    marked = true;
                } catch (_) {}
            }
            if (cfg.style === 'viewed' && typeof sock.chatModify === 'function') {
                try {
                    await sock.chatModify(
                        {
                            markRead: true,
                            lastMessages: [{ key: cleanKey, messageTimestamp: ts }],
                        },
                        remoteJid
                    );
                    marked = true;
                } catch (_) {}
            }
            if (!marked && typeof sock.sendReceipt === 'function') {
                await sock.sendReceipt(remoteJid, undefined, [msg.key.id], 'read');
            }
        } else {
            const readSent = await sendReadReceiptForMessage(sock, msg, remoteJid, cleanKey, cfg);
            if (!readSent) return false;
        }

        await sendPlayedReceiptIfVoiceNote(sock, msg, remoteJid, cfg);

        if (cfg.style === 'viewed' && !isChannel && typeof sock.chatModify === 'function') {
            setTimeout(async () => {
                try {
                    await sock.chatModify(
                        {
                            markRead: true,
                            lastMessages: [{ key: cleanKey, messageTimestamp: ts }],
                        },
                        remoteJid
                    );
                } catch (e) {}
            }, 800);
        } else if (cfg.style === 'blue_tick_only' && typeof sock.chatModify === 'function') {
            setTimeout(async () => {
                try {
                    await sock.chatModify(
                        {
                            markRead: false,
                            lastMessages: [
                                {
                                    key: cleanKey,
                                    messageTimestamp: ts,
                                },
                            ],
                        },
                        remoteJid
                    );
                } catch (e) {}
            }, 1500);
        }

        return true;
    } catch (e) {
        process.stderr.write(`[AUTOREAD-VO] outer error: ${e?.message || e}\n`);
        return false;
    }
}

async function handleAutoread(sock, message, overrideConfig = null) {
    return handleAutoreadMessage(sock, message, overrideConfig);
}

function parseNumberTokens(rawArgs) {
    return cleanNumberArray(rawArgs.join(',').split(','));
}

function resolveListTarget(token, langCode = 'en') {
    const resolved = resolveAutoreadSubcommand(token, langCode);
    if (['+inc', 'include', 'in', 'addinc', 'incadd'].includes(resolved)) return 'include';
    if (['+exc', 'exclude', 'ex', 'addexc', 'excadd'].includes(resolved)) return 'exclude';
    return null;
}

function formatNumListInline(nums) {
    return nums.map((n) => `+${n}`).join(', ');
}

async function autoreadCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') {
        await langManager.syncFromSupabase(uid, true).catch(() => {});
    }
    const langCode = resolveActiveLang(sock, message);

    if (!isCommandAllowedForLang(message, langCode)) {
        return;
    }

    const current = await syncAutoreadFromSupabaseIfAvailable(sock, true);
    const effectiveArgs = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveAutoreadSubcommand(effectiveArgs[0], langCode);
    const second = resolveAutoreadSubcommand(effectiveArgs[1], langCode);
    const restArgs = effectiveArgs.slice(1);

    const cmd = getAutoreadText(langCode, 'cmdName');
    const onCmd = getAutoreadText(langCode, 'cmdOn');
    const offCmd = getAutoreadText(langCode, 'cmdOff');
    const viewedCmd = getAutoreadText(langCode, 'cmdViewed');
    const blueCmd = getAutoreadText(langCode, 'cmdBluetick');
    const dmsCmd = getAutoreadText(langCode, 'cmdDms');
    const allCmd = getAutoreadText(langCode, 'cmdAll');
    const incCmd = getAutoreadText(langCode, 'cmdInc');
    const excCmd = getAutoreadText(langCode, 'cmdExc');
    const addCmd = getAutoreadText(langCode, 'cmdAdd');
    const removeCmd = getAutoreadText(langCode, 'cmdRemove');
    const statusCmd = getAutoreadText(langCode, 'cmdStatus');
    const numsHint = getAutoreadText(langCode, 'numsHint');
    const numHint = getAutoreadText(langCode, 'numHint');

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
                        getAutoreadText(langCode, 'alreadyEnabledTitle'),
                        getAutoreadText(langCode, 'alreadyEnabledLine'),
                        `.${cmd} ${offCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({ ...current, enabled: true }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'off' || first === 'disable') {
        if (!current.enabled) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadyDisabledTitle'),
                        getAutoreadText(langCode, 'alreadyDisabledLine'),
                        `.${cmd} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({ ...current, enabled: false }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'bluetick' || first === 'blue_tick_only' || first === 'unread') {
        if (current.enabled && current.style === 'blue_tick_only') {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        getAutoreadText(langCode, 'alreadyBlueTickLine'),
                        `.${cmd} ${viewedCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            enabled: true,
            style: 'blue_tick_only',
            markViewed: false,
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'viewed' || first === 'markviewed' || first === 'read') {
        if (current.enabled && current.style === 'viewed') {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        getAutoreadText(langCode, 'alreadyViewedLine'),
                        `.${cmd} ${blueCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            enabled: true,
            style: 'viewed',
            markViewed: true,
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'voicenote' || first === 'ptt' || first === 'audio') {
        const nextType = second === 'unplayed' ? 'unplayed' : 'played';
        const displayValue =
            nextType === 'unplayed'
                ? getAutoreadText(langCode, 'unplayed')
                : getAutoreadText(langCode, 'played');
        if (current.voiceNoteReadType === nextType) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        `*${displayValue}*`,
                        `.${cmd} ${statusCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig(
            {
                ...current,
                voiceNoteReadType: nextType,
            },
            uid
        );
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'viewonce' || first === 'vo') {
        const nextType = second === 'unopened' ? 'unopened' : 'opened';
        const displayValue =
            nextType === 'unopened'
                ? getAutoreadText(langCode, 'unopened')
                : getAutoreadText(langCode, 'opened');
        if (current.viewOnceReadType === nextType) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        `*${displayValue}*`,
                        `.${cmd} ${statusCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig(
            {
                ...current,
                viewOnceReadType: nextType,
            },
            uid
        );
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'style') {
        const nextStyle =
            second === 'blue' || second === 'bluetick' || second === 'blue_tick_only'
                ? 'blue_tick_only'
                : 'viewed';
        if (current.style === nextStyle) {
            const label =
                nextStyle === 'blue_tick_only'
                    ? getAutoreadText(langCode, 'blueTick')
                    : getAutoreadText(langCode, 'viewed');
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        `*${label}*`,
                        `.${cmd} ${statusCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            style: nextStyle,
            markViewed: nextStyle === 'viewed',
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'all') {
        if (current.allChats && current.groups && current.dms) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        getAutoreadText(langCode, 'alreadyAllLine'),
                        `.${cmd} ${dmsCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            allChats: true,
            groups: true,
            dms: true,
            mode: 'all',
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'groups') {
        if (!current.allChats && current.groups && !current.dms) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        getAutoreadText(langCode, 'alreadyGroupsLine'),
                        `.${cmd} ${allCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            allChats: false,
            groups: true,
            dms: false,
            mode: 'groups',
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (first === 'dms') {
        if (!current.allChats && !current.groups && current.dms) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadySetTitle'),
                        getAutoreadText(langCode, 'alreadyDmsLine'),
                        `.${cmd} ${allCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }
        const updated = saveAutoreadConfig({
            ...current,
            allChats: false,
            groups: false,
            dms: true,
            mode: 'dms',
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
        return;
    }

    if (['list', 'numbers', 'nums', 'show'].includes(first)) {
        const target = resolveListTarget(second, langCode) || 'both';
        await sock.sendMessage(
            chatId,
            { text: formatNumberListCard(current, target, langCode) },
            { quoted: message }
        );
        return;
    }

    if (['inc', 'exc'].includes(first) && ['list', 'numbers', 'nums', 'show'].includes(second)) {
        const target = first === 'inc' ? 'include' : 'exclude';
        await sock.sendMessage(
            chatId,
            { text: formatNumberListCard(current, target, langCode) },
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
                        getAutoreadText(langCode, 'missingNumTitle'),
                        getAutoreadText(langCode, 'missingNumLine'),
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

        if (newNums.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadyAddedTitle'),
                        `+ ${formatNumListInline(alreadyNums)}`,
                        getAutoreadText(langCode, 'alreadyInListTip'),
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutoreadConfig({
            ...current,
            includeNumbers: [...(current.includeNumbers || []), ...newNums],
        }, uid);

        const suffix = alreadyNums.length
            ? `\n${formatAlreadyCard(
                getAutoreadText(langCode, 'alreadyAddedTitle'),
                `+ ${formatNumListInline(alreadyNums)}`,
                getAutoreadText(langCode, 'alreadyInListTip'),
                langCode
            )}`
            : '';
        await sock.sendMessage(
            chatId,
            { text: `${formatNumberListCard(updated, 'include', langCode)}${suffix}` },
            { quoted: message }
        );
        return;
    }

    if (['+exc', 'addexc', 'excadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getAutoreadText(langCode, 'missingNumTitle'),
                        getAutoreadText(langCode, 'missingNumLine'),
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

        if (newNums.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadyAddedTitle'),
                        `- ${formatNumListInline(alreadyNums)}`,
                        getAutoreadText(langCode, 'alreadyInListTip'),
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutoreadConfig({
            ...current,
            excludeNumbers: [...(current.excludeNumbers || []), ...newNums],
        }, uid);

        const suffix = alreadyNums.length
            ? `\n${formatAlreadyCard(
                getAutoreadText(langCode, 'alreadyAddedTitle'),
                `- ${formatNumListInline(alreadyNums)}`,
                getAutoreadText(langCode, 'alreadyInListTip'),
                langCode
            )}`
            : '';
        await sock.sendMessage(
            chatId,
            { text: `${formatNumberListCard(updated, 'exclude', langCode)}${suffix}` },
            { quoted: message }
        );
        return;
    }

    if (first === 'include' || first === 'exclude') {
        const nums = parseNumberTokens(restArgs);
        const listKey = first === 'include' ? 'includeNumbers' : 'excludeNumbers';
        const label =
            first === 'include'
                ? getAutoreadText(langCode, 'include')
                : getAutoreadText(langCode, 'exclude');

        if (!nums.length) {
            if (current.filterType === first) {
                await sock.sendMessage(
                    chatId,
                    {
                        text: formatAlreadyCard(
                            getAutoreadText(langCode, 'alreadySetTitle'),
                            `*${label}*`,
                            `.${cmd} +${addCmd} ${numHint}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
                return;
            }
            const updated = saveAutoreadConfig({
                ...current,
                filterType: first,
                includeMode: first === 'include',
            }, uid);
            await sock.sendMessage(
                chatId,
                { text: formatStatusCard(updated, false, langCode) },
                { quoted: message }
            );
            return;
        }

        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));

        if (current.filterType === first && newNums.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadyAddedTitle'),
                        `+ ${formatNumListInline(alreadyNums)}`,
                        getAutoreadText(langCode, 'alreadyInListTip'),
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutoreadConfig({
            ...current,
            filterType: first,
            includeMode: first === 'include',
            [listKey]: [...(current[listKey] || []), ...newNums],
        }, uid);

        const suffix = alreadyNums.length
            ? `\n${formatAlreadyCard(
                getAutoreadText(langCode, 'alreadyAddedTitle'),
                `+ ${formatNumListInline(alreadyNums)}`,
                getAutoreadText(langCode, 'alreadyInListTip'),
                langCode
            )}`
            : '';
        await sock.sendMessage(
            chatId,
            { text: `${formatStatusCard(updated, false, langCode)}${suffix}` },
            { quoted: message }
        );
        return;
    }

    if (first === 'add') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const targetArgs = explicitTarget ? effectiveArgs.slice(2) : restArgs;
        const nums = parseNumberTokens(targetArgs);

        if (!nums.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getAutoreadText(langCode, 'missingNumTitle'),
                        getAutoreadText(langCode, 'missingNumLine'),
                        `.${cmd} +${addCmd} [${incCmd}|${excCmd}] ${numsHint}`,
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

        if (newNums.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'alreadyAddedTitle'),
                        `+ ${formatNumListInline(alreadyNums)}`,
                        getAutoreadText(langCode, 'alreadyInListTip'),
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutoreadConfig({
            ...current,
            [listKey]: [...(current[listKey] || []), ...newNums],
        }, uid);

        const suffix = alreadyNums.length
            ? `\n${formatAlreadyCard(
                getAutoreadText(langCode, 'alreadyAddedTitle'),
                `+ ${formatNumListInline(alreadyNums)}`,
                getAutoreadText(langCode, 'alreadyInListTip'),
                langCode
            )}`
            : '';
        await sock.sendMessage(
            chatId,
            { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` },
            { quoted: message }
        );
        return;
    }

    if (first === 'remove' || first === 'del' || first === 'delete') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const targetArgs = explicitTarget ? effectiveArgs.slice(2) : restArgs;
        const nums = parseNumberTokens(targetArgs);

        if (!nums.length) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getAutoreadText(langCode, 'missingNumTitle'),
                        getAutoreadText(langCode, 'missingNumLine'),
                        `.${cmd} -${removeCmd} [${incCmd}|${excCmd}] ${numHint}`,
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

        if (foundNums.length === 0) {
            await sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getAutoreadText(langCode, 'notInListTitle'),
                        `- ${formatNumListInline(missingNums)}`,
                        getAutoreadText(langCode, 'nothingToRemoveTip'),
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const removeSet = new Set(foundNums);
        const updated = saveAutoreadConfig({
            ...current,
            [listKey]: currentArr.filter((n) => !removeSet.has(n)),
        }, uid);

        const suffix = missingNums.length
            ? `\n${formatAlreadyCard(
                getAutoreadText(langCode, 'notInListTitle'),
                `- ${formatNumListInline(missingNums)}`,
                getAutoreadText(langCode, 'nothingToRemoveTip'),
                langCode
            )}`
            : '';
        await sock.sendMessage(
            chatId,
            { text: `${formatNumberListCard(updated, target, langCode)}${suffix}` },
            { quoted: message }
        );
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
                        getAutoreadText(langCode, 'alreadyEmptyTitle'),
                        getAutoreadText(langCode, 'listEmptyTip'),
                        `.${cmd} +${addCmd} ${numHint}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
            return;
        }

        const updated = saveAutoreadConfig({
            ...current,
            [listKey]: [],
        }, uid);
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode, target) },
            { quoted: message }
        );
        return;
    }

    const helpText = buildStyledMessage([getCommandListSection(langCode)], null, null, langCode);
    await sock.sendMessage(chatId, { text: helpText }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutoreadConfig,
    readAutoreadConfig,
    isAutoreadEnabled,
    saveAutoreadConfig,
    syncAutoreadFromSupabaseIfAvailable,
    syncAutoreadNow,
    buildStyledMessage,
    formatStatusCard,
    formatNumberListCard,
    handleAutoreadMessage,
    handleAutoread,
    autoreadCommand,
};
