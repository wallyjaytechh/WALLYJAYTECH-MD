const fs = require('fs');
const path = require('path');
const { SUPPORTED_LANGUAGES, isRtlLang, getAutorecordText, resolveAutorecordSubcommand } = require('../language/autorecord_lang');

const tryReq = (m) => { try { return require(m); } catch { return null; } };
const menuStyleMod = tryReq('./menustyle');
const menuFontMod = tryReq('./menufont');
const langManager = tryReq('../language/manager');
const botSettings = tryReq('../settings') || {};

const getCurrentStyle = typeof menuStyleMod?.getCurrentStyle === 'function' ? menuStyleMod.getCurrentStyle : () => 2;
const getCurrentFont = typeof menuFontMod?.getCurrentFont === 'function' ? menuFontMod.getCurrentFont : () => 1;
const applyFont = typeof menuFontMod?.applyFont === 'function' ? menuFontMod.applyFont : (t) => t;

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecord.json');
const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const INFINITE_REFRESH_MS = 6000;
const RLM = '\u200F';

const activeInfiniteRecordSessions = new Map();
let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;

const DEFAULT_CONFIG = {
    enabled: false, mode: 'all', duration: DEFAULT_DURATION, infinite: false,
    allChats: true, groups: true, dms: true,
    filterType: 'include', includeMode: true,
    numberList: [], includeNumbers: [], excludeNumbers: [],
};

const normTok = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const normDigits = (v) => String(v || '').replace(/\D/g, '');
const cleanNumberArray = (a) => Array.isArray(a) ? [...new Set(a.map(normDigits).filter((n) => n.length >= 7))] : [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveActiveLang(sock = null, message = null) {
    try {
        const d = String(message?.key?.participant || message?.key?.remoteJid || '').split('@')[0].split(':')[0];
        const l = langManager?.getLastSelectedLanguage?.(d) || (d && langManager?.getUserLanguage?.(d));
        if (l && SUPPORTED_LANGUAGES[String(l).toLowerCase()]) return String(l).toLowerCase();
    } catch {}
    const fb = String(sock?.slotMeta?.language || botSettings?.botLanguage || process.env.BOT_LANGUAGE || 'en').toLowerCase();
    return SUPPORTED_LANGUAGES[fb] ? fb : 'en';
}

function isCommandAllowedForLang(message, langCode) {
    const raw = String(message?.message?.conversation || message?.message?.extendedTextMessage?.text || message?.message?.imageMessage?.caption || message?.message?.videoMessage?.caption || '').trim();
    const first = (raw.split(/\s+/)[0] || '').replace(/^[./!#]+/, '');
    if (!first) return true;
    const n = normTok(first);
    return n === 'autorecord' || n === normTok(getAutorecordText(langCode, 'cmdName'));
}

const getSupabaseCredentials = () => ({
    url: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim(),
    key: (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim(),
});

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
    if (typeof raw.allChats !== 'boolean' && raw.mode) {
        if (raw.mode === 'groups') { allChats = false; groups = true; dms = false; }
        else if (raw.mode === 'dms') { allChats = false; groups = false; dms = true; }
        else { allChats = true; groups = true; dms = true; }
    }
    const mode = !allChats && groups && !dms ? 'groups' : !allChats && !groups && dms ? 'dms' : 'all';
    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur) ? parsedDur : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        mode, duration, infinite, allChats, groups, dms, filterType,
        includeMode: filterType === 'include',
        numberList: filterType === 'include' ? includeNumbers : excludeNumbers,
        includeNumbers, excludeNumbers,
    };
}

function readAutorecordConfig() {
    try { if (fs.existsSync(CONFIG_PATH)) return normalizeAutorecordConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))); } catch {}
    return { ...DEFAULT_CONFIG };
}

const isAutorecordEnabled = () => Boolean(readAutorecordConfig().enabled);

async function resolveTargetUserId(overrideId = null) {
    if (overrideId) return (activeUserId = overrideId);
    if (activeSockRef?.slotMeta?.userId) return (activeUserId = activeSockRef.slotMeta.userId);
    if (process.env.USER_ID) return (activeUserId = process.env.USER_ID);
    if (activeUserId) return activeUserId;
    const found = await langManager?.resolveTargetUserId?.().catch(() => null);
    if (found) activeUserId = found;
    return found || null;
}

async function pushAutorecordToSupabase(normalized, userIdOverride = null) {
    const { url, key } = getSupabaseCredentials();
    const uid = await resolveTargetUserId(userIdOverride);
    if (!url || !key || !uid) return;
    try {
        const getRes = await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}&select=bot_controls`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existing = rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object' ? rows[0].bot_controls : {};
        const count = activeInfiniteRecordSessions.size;
        const nextControls = {
            ...existing,
            autorecord: normalized.enabled, autorecordMode: normalized.mode, autorecordDuration: normalized.duration,
            autorecordInfinite: normalized.infinite, autorecordIncludeMode: normalized.includeMode,
            autorecordNumberList: normalized.numberList, autorecordActiveSessions: count,
            autorecordConfig: { ...normalized, activeSessions: count },
        };
        await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
    } catch (e) { console.error('autorecord push error:', e.message); }
}

const syncSessionCountToSupabase = (uid = null) => pushAutorecordToSupabase(readAutorecordConfig(), uid);

function writeConfigDiskOnly(normalized) {
    try { fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true }); fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2)); } catch {}
}

function saveAutorecordConfig(nextConfig, uid = null) {
    const normalized = normalizeAutorecordConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    if (!normalized.enabled || !normalized.infinite) stopAllInfiniteRecordings(true, activeSockRef);
    pushAutorecordToSupabase(normalized, uid).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
async function syncAutorecordFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutorecordConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < 3000) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
        return localCfg;
    }
    lastRemoteSyncAt = now;
    const { url, key } = getSupabaseCredentials();
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!url || !key || !uid) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
        return localCfg;
    }
    try {
        const res = await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}&select=bot_controls`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
        if (res.ok) {
            const rows = await res.json();
            const rc = rows?.[0]?.bot_controls;
            const ar = rc?.autorecordConfig;
            if (ar && typeof ar === 'object') {
                const norm = normalizeAutorecordConfig({
                    ...ar,
                    enabled: typeof ar.enabled === 'boolean' ? ar.enabled : Boolean(rc?.autorecord),
                    mode: ar.mode || rc?.autorecordMode || 'all',
                    duration: ar.duration ?? rc?.autorecordDuration ?? DEFAULT_DURATION,
                    infinite: typeof ar.infinite === 'boolean' ? ar.infinite : Boolean(rc?.autorecordInfinite),
                    includeMode: typeof ar.includeMode === 'boolean' ? ar.includeMode : Boolean(rc?.autorecordIncludeMode),
                    numberList: Array.isArray(ar.numberList) ? ar.numberList : rc?.autorecordNumberList || [],
                });
                if (JSON.stringify(localCfg) !== JSON.stringify(norm)) writeConfigDiskOnly(norm);
                if (!norm.enabled || !norm.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
                return norm;
            }
        }
    } catch (e) { console.error('autorecord sync error:', e.message); }
    if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteRecordings(true, sock || activeSockRef);
    return localCfg;
}

const STYLE_FRAMES = {
    1: ['╭──◆「 *', '* 」◆\n├\n', '├◇ ', '\n├\n╰─┬─★─☆─♪♪─◆\n\n', '╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆'],
    2: ['◈──────────────────────◈\n           *', '*\n◈──────────────────────◈\n\n', '▤ ', '\n◈──────────────────────◈\n\n', '◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈'],
    3: ['╔══════════════════╗\n║ *', '*\n║ ══════════════════\n', '║ ', '\n╚══════════════════╝\n\n', '╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝'],
    4: ['╭──〔 *', '* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n', '║☠║ ', '\n║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n', '╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂'],
    5: ['  🌀◈── *', '* ──◈❃🌸❃\n\n╭──────────●●➤\n', '┊ ', '\n╰──────·••─────•────●○\n\n', '╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○'],
    6: ['╭──〈 *', '* 〉──💕⃝🕊️\n', '⚚  ', '\n╰────────────────✌︎㋡\n\n', '╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡'],
    7: ['╔══════════════════❥❥❥\n✧  *', '*\n╚══════════════════❥❥❥\n', '✧  ', '\n\n', '╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥'],
};

function buildStyledMessage(sections, styleOverride = null, fontOverride = null, langCode = 'en') {
    const sid = Number(styleOverride || getCurrentStyle() || 2);
    const [hPre, hPost, lPre, lPost, foot] = STYLE_FRAMES[sid] || STYLE_FRAMES[2];
    const rtl = isRtlLang(langCode);
    let out = '';
    for (const sec of sections) {
        out += `${hPre}${sec.title}${hPost}`;
        for (const line of sec.lines || []) out += `${lPre}${String(line || '').trim()}${lPost.startsWith('\n') ? '' : '\n'}`;
        out += lPost.startsWith('\n') ? lPost : '';
    }
    out += foot;
    try {
        const fid = Number(fontOverride || getCurrentFont() || 1);
        out = out.split(/(https?:\/\/\S+)/g).map((p, i) => (i % 2 === 1 ? p : applyFont(p, fid))).join('');
    } catch {}
    return rtl ? out.split('\n').map((l) => (l.trim() ? `${RLM}${l}` : l)).join('\n') : out;
}

const formatAlreadyCard = (title, statusLine, tipLine, langCode = 'en') =>
    buildStyledMessage([{ title: `⚠️ ${title}`, lines: [statusLine, '', `💡 ${tipLine}`] }], null, null, langCode);

const formatUsageCard = (title, detailLine, syntaxLine, langCode = 'en') =>
    buildStyledMessage([{ title: `✕ ${title}`, lines: [detailLine, `• ${syntaxLine}`] }], null, null, langCode);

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

async function resolveTargetChatJid(sock, chatId, message) {
    const target = String(chatId || '').trim();
    if (!target || target.endsWith('@g.us')) return target;
    if (message?.key?.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) return String(message.key.remoteJidAlt).trim();
    if (target.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(target);
            const digits = normDigits(String(pn || '').split('@')[0].split(':')[0]);
            if (digits.length >= 7) return `${digits}@s.whatsapp.net`;
        } catch {}
    }
    return target;
}

const getPresenceTargets = (targetChatId, message) => {
    const s = new Set();
    if (targetChatId) s.add(String(targetChatId).trim());
    const r = message?.key?.remoteJid;
    if (r && r !== 'status@broadcast' && !String(r).endsWith('@g.us')) s.add(String(r).trim());
    return [...s];
};

async function sendPresenceToTargets(sock, jids, state) {
    const active = sock || activeSockRef;
    if (!active || typeof active.sendPresenceUpdate !== 'function') return;
    for (const jid of jids) { try { await active.sendPresenceUpdate(state, jid); } catch {} }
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
    for (const [chatId, session] of [...activeInfiniteRecordSessions.entries()]) {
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
    if (!readAutorecordConfig().enabled || !readAutorecordConfig().infinite) { stopAllInfiniteRecordings(true, sock); return false; }
    stopInfiniteRecording(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const pulse = async () => {
        const cur = readAutorecordConfig();
        if (!cur.enabled || !cur.infinite) { stopInfiniteRecording(chatId, true, sock); return; }
        for (const jid of targets) {
            try { await (sock || activeSockRef)?.presenceSubscribe?.(jid); } catch {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('available', jid); } catch {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('recording', jid); } catch {}
        }
    };

    await pulse().catch(() => {});
    if (!readAutorecordConfig().enabled || !readAutorecordConfig().infinite) { stopInfiniteRecording(chatId, true, sock); return false; }

    const session = { chatId, targets, sock, startTime: Date.now(), refreshCount: 0 };
    session.intervalId = setInterval(async () => {
        try {
            const cur = readAutorecordConfig();
            if (!cur.enabled || !cur.infinite) { stopInfiniteRecording(chatId, true, sock); return; }
            await pulse();
            session.refreshCount++;
        } catch {}
    }, INFINITE_REFRESH_MS);

    activeInfiniteRecordSessions.set(chatId, session);
    await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});
    return true;
}

async function extractSenderNumber(sock, msg, remoteJid) {
    const candidates = [msg?.key?.participantAlt, msg?.key?.remoteJidAlt, msg?.key?.participant, remoteJid].filter(Boolean);
    for (const jid of candidates) {
        if (String(jid).endsWith('@s.whatsapp.net')) {
            const d = normDigits(String(jid).split('@')[0].split(':')[0]);
            if (d.length >= 7) return d;
        }
    }
    for (const jid of candidates) {
        if (String(jid).endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
            try {
                const pn = await sock.signalRepository.lidMapping.getPNForLID(String(jid));
                const d = normDigits(String(pn || '').split('@')[0].split(':')[0]);
                if (d.length >= 7) return d;
            } catch {}
        }
    }
    return normDigits(String(candidates[0] || '').split('@')[0].split(':')[0]);
}

function matchesChatTarget(remoteJid, cfg) {
    if (cfg.allChats || (cfg.groups && cfg.dms)) return true;
    return String(remoteJid || '').endsWith('@g.us') ? Boolean(cfg.groups) : Boolean(cfg.dms);
}

const numberMatchesList = (sender, list) =>
    Boolean(sender && Array.isArray(list) && list.length && list.some((e) => e === sender || sender.endsWith(e) || e.endsWith(sender)));

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') return !cfg.includeNumbers.length || numberMatchesList(senderNumber, cfg.includeNumbers);
    return !cfg.excludeNumbers.length || !numberMatchesList(senderNumber, cfg.excludeNumbers);
}

function shouldShowRecording(chatId, message) {
    try {
        const cfg = readAutorecordConfig();
        if (!cfg.enabled || !matchesChatTarget(chatId, cfg)) return false;
        if (message) {
            const raw = message?.key?.participantAlt || message?.key?.remoteJidAlt || message?.key?.participant || chatId;
            const phone = normDigits(String(raw || '').split('@')[0].split(':')[0]);
            if (phone.length >= 7 && !matchesFilter(phone, cfg)) return false;
        }
        return true;
    } catch { return false; }
}

async function handleAutorecordForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutorecordFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) { stopAllInfiniteRecordings(true, sock); return false; }
        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast' || !matchesChatTarget(targetChatId, cfg)) return false;

        if (message) {
            const sender = await extractSenderNumber(sock, message, targetChatId);
            if (sender.length >= 7 && !matchesFilter(sender, cfg)) return false;
        }
        if (cfg.infinite) return startInfiniteRecording(sock, targetChatId, message);
        stopAllInfiniteRecordings(true, sock);

        const targets = getPresenceTargets(targetChatId, message);
        const duration = VALID_DURATIONS.includes(cfg.duration) ? cfg.duration : DEFAULT_DURATION;
        const refreshMs = duration <= 10 ? 2000 : 5000;
        const totalLoops = Math.floor((duration * 1000) / refreshMs);
        for (const jid of targets) { try { await sock.presenceSubscribe(jid); } catch {} }
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'available');
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'recording');
        for (let i = 0; i < totalLoops; i++) {
            await delay(refreshMs);
            const live = readAutorecordConfig();
            if (!live.enabled || live.infinite) { await sendPresenceToTargets(sock, targets, 'paused'); return false; }
            await sendPresenceToTargets(sock, targets, 'recording');
        }
        await delay(1000);
        await sendPresenceToTargets(sock, targets, 'paused');
        return true;
    } catch { return false; }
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
    await langManager?.syncFromSupabase?.(uid).catch(() => {});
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
    const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: message });

    if (!first) return reply(formatStatusCard(current, true, langCode));
    if (first === 'status') return reply(formatStatusCard(current, false, langCode));

    if (first === 'on' || first === 'enable') {
        if (current.enabled) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyEnabledTitle'), getAutorecordText(langCode, 'alreadyEnabledLine'), `.${cmd} ${offCmd}`, langCode));
        const updated = saveAutorecordConfig({ ...current, enabled: true }, uid);
        await reply(formatStatusCard(updated, false, langCode));
        if (updated.infinite && shouldShowRecording(targetChatId, null)) await startInfiniteRecording(sock, targetChatId, message);
        return;
    }

    if (first === 'off' || first === 'disable') {
        stopAllInfiniteRecordings(true, sock);
        if (!current.enabled) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyDisabledTitle'), getAutorecordText(langCode, 'alreadyDisabledLine'), `.${cmd} ${onCmd}`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, enabled: false, infinite: false }, uid), false, langCode));
    }

    if (first === 'mode') {
        if (!['all', 'groups', 'dms'].includes(second)) return reply(formatUsageCard('INVALID MODE', 'Choose all, groups, or dms', `.${cmd} mode all|groups|dms`, langCode));
        const flags = second === 'groups' ? { allChats: false, groups: true, dms: false, mode: 'groups' } : second === 'dms' ? { allChats: false, groups: false, dms: true, mode: 'dms' } : { allChats: true, groups: true, dms: true, mode: 'all' };
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, ...flags }, uid), false, langCode));
    }

    if (first === 'all') {
        if (current.allChats && current.groups && current.dms) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*All Chats*', `.${cmd} ${dmsCmd}`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, allChats: true, groups: true, dms: true, mode: 'all' }, uid), false, langCode));
    }

    if (first === 'groups') {
        if (!current.allChats && current.groups && !current.dms) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*Groups*', `.${cmd} ${allCmd}`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, allChats: false, groups: true, dms: false, mode: 'groups' }, uid), false, langCode));
    }

    if (first === 'dms') {
        if (!current.allChats && !current.groups && current.dms) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), '*DMs*', `.${cmd} ${allCmd}`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, allChats: false, groups: false, dms: true, mode: 'dms' }, uid), false, langCode));
    }

    if (first === 'duration') {
        if (second === 'infinite') {
            if (current.infinite) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), getAutorecordText(langCode, 'infinite'), `.${cmd} duration 5|10|20|30`, langCode));
            const updated = saveAutorecordConfig({ ...current, infinite: true }, uid);
            await reply(formatStatusCard(updated, false, langCode));
            if (updated.enabled && shouldShowRecording(targetChatId, null)) await startInfiniteRecording(sock, targetChatId, message);
            return;
        }
        const dur = parseInt(second, 10);
        if (!VALID_DURATIONS.includes(dur)) return reply(formatUsageCard('INVALID DURATION', 'Use 5, 10, 20, 30, or infinite', `.${cmd} duration 5|10|20|30`, langCode));
        stopAllInfiniteRecordings(true, sock);
        if (current.duration === dur && !current.infinite) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), `${dur}s`, `.${cmd} status`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, duration: dur, infinite: false }, uid), false, langCode));
    }

    if (['list', 'numbers', 'nums', 'show'].includes(first)) return reply(formatNumberListCard(current, resolveListTarget(second, langCode) || 'both', langCode));
    if (['inc', 'exc'].includes(first) && ['list', 'numbers', 'nums', 'show'].includes(second)) return reply(formatNumberListCard(current, first === 'inc' ? 'include' : 'exclude', langCode));

    if (['+inc', 'addinc', 'incadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${incCmd} ${numsHint}`, langCode));
        const existingSet = new Set(current.includeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode));
        const updated = saveAutorecordConfig({ ...current, includeNumbers: [...(current.includeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        return reply(`${formatNumberListCard(updated, 'include', langCode)}${suffix}`);
    }

    if (['+exc', 'addexc', 'excadd'].includes(first)) {
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${excCmd} ${numsHint}`, langCode));
        const existingSet = new Set(current.excludeNumbers || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode));
        const updated = saveAutorecordConfig({ ...current, excludeNumbers: [...(current.excludeNumbers || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `- ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        return reply(`${formatNumberListCard(updated, 'exclude', langCode)}${suffix}`);
    }

    if (first === 'include' || first === 'exclude') {
        const listKey = first === 'include' ? 'includeNumbers' : 'excludeNumbers';
        const label = first === 'include' ? getAutorecordText(langCode, 'include') : getAutorecordText(langCode, 'exclude');
        if (second === 'add') {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} ${numHint}`, langCode));
            const existingSet = new Set(current[listKey] || []);
            const newNums = nums.filter((n) => !existingSet.has(n));
            return reply(formatNumberListCard(saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid), first, langCode));
        }
        if (['remove', 'del', 'delete'].includes(second)) {
            const nums = parseNumberTokens(effectiveArgs.slice(2));
            if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} ${numHint}`, langCode));
            const rem = new Set(nums);
            return reply(formatNumberListCard(saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: (current[listKey] || []).filter((n) => !rem.has(n)) }, uid), first, langCode));
        }
        const nums = parseNumberTokens(restArgs);
        if (!nums.length) {
            if (current.filterType === first) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadySetTitle'), `*${label}*`, `.${cmd} +${addCmd} ${numHint}`, langCode));
            return reply(formatStatusCard(saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include' }, uid), false, langCode));
        }
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, filterType: first, includeMode: first === 'include', [listKey]: [...(current[listKey] || []), ...newNums] }, uid), false, langCode));
    }

    if (first === 'add') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} +${addCmd} [${incCmd}|${excCmd}] ${numsHint}`, langCode));
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const existingSet = new Set(current[listKey] || []);
        const newNums = nums.filter((n) => !existingSet.has(n));
        const alreadyNums = nums.filter((n) => existingSet.has(n));
        if (!newNums.length) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode));
        const updated = saveAutorecordConfig({ ...current, [listKey]: [...(current[listKey] || []), ...newNums] }, uid);
        const suffix = alreadyNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'alreadyAddedTitle'), `+ ${formatNumListInline(alreadyNums)}`, getAutorecordText(langCode, 'alreadyInListTip'), langCode)}` : '';
        return reply(`${formatNumberListCard(updated, target, langCode)}${suffix}`);
    }

    if (['remove', 'del', 'delete'].includes(first)) {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const nums = parseNumberTokens(explicitTarget ? effectiveArgs.slice(2) : restArgs);
        if (!nums.length) return reply(formatUsageCard(getAutorecordText(langCode, 'missingNumTitle'), getAutorecordText(langCode, 'missingNumLine'), `.${cmd} -${removeCmd} [${incCmd}|${excCmd}] ${numHint}`, langCode));
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        const currentArr = current[listKey] || [];
        const existingSet = new Set(currentArr);
        const foundNums = nums.filter((n) => existingSet.has(n));
        const missingNums = nums.filter((n) => !existingSet.has(n));
        if (!foundNums.length) return reply(formatAlreadyCard(getAutorecordText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordText(langCode, 'nothingToRemoveTip'), langCode));
        const removeSet = new Set(foundNums);
        const updated = saveAutorecordConfig({ ...current, [listKey]: currentArr.filter((n) => !removeSet.has(n)) }, uid);
        const suffix = missingNums.length ? `\n${formatAlreadyCard(getAutorecordText(langCode, 'notInListTitle'), `- ${formatNumListInline(missingNums)}`, getAutorecordText(langCode, 'nothingToRemoveTip'), langCode)}` : '';
        return reply(`${formatNumberListCard(updated, target, langCode)}${suffix}`);
    }

    if (first === 'clear') {
        const explicitTarget = resolveListTarget(second, langCode);
        const target = explicitTarget || (current.filterType === 'exclude' ? 'exclude' : 'include');
        const listKey = target === 'exclude' ? 'excludeNumbers' : 'includeNumbers';
        if (!(current[listKey] || []).length) return reply(formatAlreadyCard(getAutorecordText(langCode, 'alreadyEmptyTitle'), getAutorecordText(langCode, 'listEmptyTip'), `.${cmd} +${addCmd} ${numHint}`, langCode));
        return reply(formatStatusCard(saveAutorecordConfig({ ...current, [listKey]: [] }, uid), false, langCode, target));
    }

    return reply(buildStyledMessage([getCommandListSection(langCode)], null, null, langCode));
}

module.exports = {
    DEFAULT_CONFIG, normalizeAutorecordConfig, readAutorecordConfig, isAutorecordEnabled,
    saveAutorecordConfig, buildStyledMessage, formatStatusCard, formatNumberListCard,
    shouldShowRecording, handleAutorecordForMessage, handleAutorecordForCommand,
    showRecordingAfterCommand, stopInfiniteRecording, stopAllInfiniteRecordings,
    startInfiniteRecording, autorecordCommand,
};
