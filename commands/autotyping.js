const fs = require('fs');
const path = require('path');

const tryReq = (m) => { try { return require(m); } catch { return null; } };
const menuStyleMod = tryReq('./menustyle');
const menuFontMod = tryReq('./menufont');
const langManager = tryReq('../language/manager');
const autotypingLangMod = tryReq('../language/autotyping_lang');
const botSettings = tryReq('../settings') || {};

const getCurrentStyle = typeof menuStyleMod?.getCurrentStyle === 'function' ? menuStyleMod.getCurrentStyle : () => 2;
const getCurrentFont = typeof menuFontMod?.getCurrentFont === 'function' ? menuFontMod.getCurrentFont : () => 1;
const applyFont = typeof menuFontMod?.applyFont === 'function' ? menuFontMod.applyFont : (t) => t;
const SUPPORTED_LANGUAGES = autotypingLangMod?.SUPPORTED_LANGUAGES || { en: true };
const isRtlLang = typeof autotypingLangMod?.isRtlLang === 'function' ? autotypingLangMod.isRtlLang : (c) => ['ar', 'he', 'fa', 'ur'].includes(String(c || '').toLowerCase());

const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const INFINITE_REFRESH_MS = 6000;
const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autotyping.json');
const activeInfiniteTypingSessions = new Map();
let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
const RLM = '\u200F';

const DEFAULT_CONFIG = { enabled: false, mode: 'all', duration: DEFAULT_DURATION, infinite: false, includeMode: false, numberList: [] };

const EN_TEXT = {
    cmdName: 'autotyping', cmdOn: 'on', cmdOff: 'off', cmdMode: 'mode', cmdDuration: 'duration', cmdInfinite: 'infinite',
    cmdAll: 'all', cmdGroups: 'groups', cmdDms: 'dms', cmdInclude: 'include', cmdExclude: 'exclude',
    cmdAdd: 'add', cmdRemove: 'remove', cmdClear: 'clear', cmdList: 'list', cmdStatus: 'status',
    settingsTitle: 'AUTO-TYPING SETTINGS', cmdsTitle: 'COMMANDS', status: 'Status', mode: 'Mode', duration: 'Duration',
    infinite: 'Infinite', filter: 'Filter', sessions: 'Sessions', on: 'ON', off: 'OFF',
    allChats: 'All Chats', groups: 'Groups Only', dms: 'DMs Only', include: 'Include', exclude: 'Exclude', none: 'None',
    alreadyEnabledTitle: 'ALREADY ENABLED', alreadyEnabledLine: 'Auto-Typing is already ON',
    alreadyDisabledTitle: 'ALREADY DISABLED', alreadyDisabledLine: 'Auto-Typing is already OFF',
    alreadySetTitle: 'ALREADY SET', alreadyAddedTitle: 'ALREADY IN LIST', alreadyInListTip: 'Number is already saved',
    notInListTitle: 'NOT IN LIST', nothingToRemoveTip: 'Number was not found',
    alreadyEmptyTitle: 'ALREADY EMPTY', listEmptyTip: 'Number list is already empty',
    missingNumTitle: 'MISSING NUMBER', missingNumLine: 'Provide a valid phone number',
};

const normTok = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const normDigits = (v) => String(v || '').replace(/\D/g, '');
const cleanNums = (a) => Array.isArray(a) ? [...new Set(a.map(normDigits).filter((n) => n.length >= 7))] : [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = (on) => (on ? '▪' : '▫');

const getTxt = (lang, k) => autotypingLangMod?.getAutotypingText?.(lang, k) || EN_TEXT[k] || k;
const resolveSub = (tok, lang = 'en') => autotypingLangMod?.resolveAutotypingSubcommand?.(tok, lang) || normTok(tok);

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
    return n === 'autotyping' || n === normTok(getTxt(langCode, 'cmdName'));
}

function normalizeAutotypingConfig(raw = {}) {
    const mode = ['all', 'dms', 'groups'].includes(raw.mode) ? raw.mode : 'all';
    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur) ? parsedDur : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);
    const includeMode = raw.filterType === 'include' ? true : raw.filterType === 'exclude' ? false : Boolean(raw.includeMode);
    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        mode, duration, infinite, includeMode,
        numberList: cleanNums(raw.numberList),
    };
}

function readAutotypingConfig() {
    try { if (fs.existsSync(CONFIG_PATH)) return normalizeAutotypingConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))); } catch {}
    return { ...DEFAULT_CONFIG };
}

const isAutotypingEnabled = () => Boolean(readAutotypingConfig().enabled);
const getSupaCreds = () => ({
    url: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim(),
    key: (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim(),
});

async function resolveTargetUserId(overrideId = null) {
    if (overrideId) return (activeUserId = overrideId);
    if (activeSockRef?.slotMeta?.userId) return (activeUserId = activeSockRef.slotMeta.userId);
    if (process.env.USER_ID) return (activeUserId = process.env.USER_ID);
    if (activeUserId) return activeUserId;
    const found = await langManager?.resolveTargetUserId?.().catch(() => null);
    if (found) activeUserId = found;
    return found || null;
}

async function patchBotControls(patcher, userIdOverride = null) {
    const { url, key } = getSupaCreds();
    const uid = await resolveTargetUserId(userIdOverride);
    if (!url || !key || !uid) return;
    try {
        const res = await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}&select=bot_controls`, {
            headers: { apikey: key, Authorization: `Bearer ${key}` },
        });
        if (!res.ok) return;
        const rows = await res.json();
        const cur = rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object' ? rows[0].bot_controls : {};
        await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=minimal' },
            body: JSON.stringify({ bot_controls: patcher(cur, activeInfiniteTypingSessions.size) }),
        });
    } catch (e) { console.error('autotyping supabase error:', e.message); }
}

const syncSessionCountToSupabase = (uid = null) =>
    patchBotControls((cur, count) => ({ ...cur, autotypingActiveSessions: count, autotypingConfig: { ...(cur.autotypingConfig || {}), activeSessions: count } }), uid);

const pushAutotypingToSupabase = (cfg, uid = null) =>
    patchBotControls((cur, count) => ({
        ...cur,
        autotyping: cfg.enabled, autotypingMode: cfg.mode, autotypingDuration: cfg.duration,
        autotypingInfinite: cfg.infinite, autotypingIncludeMode: cfg.includeMode, autotypingNumberList: cfg.numberList,
        autotypingActiveSessions: count, autotypingConfig: { ...cfg, activeSessions: count },
    }), uid);

function writeConfigDiskOnly(cfg) {
    try { fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true }); fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2)); } catch {}
}

function saveAutotypingConfig(nextConfig, uid = null) {
    const normalized = normalizeAutotypingConfig(nextConfig);
    writeConfigDiskOnly(normalized);
    if (!normalized.enabled || !normalized.infinite) stopAllInfiniteTyping(true, activeSockRef);
    pushAutotypingToSupabase(normalized, uid).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
async function syncAutotypingFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const localCfg = readAutotypingConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < 2000) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteTyping(true, sock || activeSockRef);
        return localCfg;
    }
    lastRemoteSyncAt = now;
    const { url, key } = getSupaCreds();
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!url || !key || !uid) {
        if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteTyping(true, sock || activeSockRef);
        return localCfg;
    }
    try {
        const res = await fetch(`${url}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(uid)}&select=bot_controls`, {
            headers: { apikey: key, Authorization: `Bearer ${key}` },
        });
        if (res.ok) {
            const rows = await res.json();
            const rc = rows?.[0]?.bot_controls;
            const at = rc?.autotypingConfig;
            if (at && typeof at === 'object') {
                const norm = normalizeAutotypingConfig({
                    ...at,
                    enabled: typeof at.enabled === 'boolean' ? at.enabled : Boolean(rc?.autotyping),
                    mode: at.mode || rc?.autotypingMode || 'all',
                    duration: at.duration ?? rc?.autotypingDuration ?? DEFAULT_DURATION,
                    infinite: typeof at.infinite === 'boolean' ? at.infinite : Boolean(rc?.autotypingInfinite),
                    includeMode: typeof at.includeMode === 'boolean' ? at.includeMode : Boolean(rc?.autotypingIncludeMode),
                    numberList: Array.isArray(at.numberList) ? at.numberList : rc?.autotypingNumberList || [],
                });
                if (JSON.stringify(localCfg) !== JSON.stringify(norm)) writeConfigDiskOnly(norm);
                if (!norm.enabled || !norm.infinite) stopAllInfiniteTyping(true, sock || activeSockRef);
                return norm;
            }
        }
    } catch (e) { console.error('autotyping sync error:', e.message); }
    if (!localCfg.enabled || !localCfg.infinite) stopAllInfiniteTyping(true, sock || activeSockRef);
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

const fmtCard = (title, lines, lang = 'en') => buildStyledMessage([{ title, lines }], null, null, lang);
const fmtAlready = (title, statusLine, tipLine, lang = 'en') => fmtCard(`⚠️ ${title}`, [statusLine, '', `💡 ${tipLine}`], lang);
const fmtUsage = (title, detailLine, syntaxLine, lang = 'en') => fmtCard(`✕ ${title}`, [detailLine, `▪ ${syntaxLine}`], lang);

function getCommandListSection(cfg, lang = 'en') {
    const c = getTxt(lang, 'cmdName');
    const isInc = Boolean(cfg.includeMode);
    const hasNums = Array.isArray(cfg.numberList) && cfg.numberList.length > 0;
    const lines = [
        `${tick(Boolean(cfg.enabled))} .${c} ${getTxt(lang, 'cmdOn')}`,
        `${tick(!cfg.enabled)} .${c} ${getTxt(lang, 'cmdOff')}`,
        `${tick(Boolean(cfg.enabled) && cfg.mode === 'all')} .${c} ${getTxt(lang, 'cmdMode')} ${getTxt(lang, 'cmdAll')}`,
        `${tick(Boolean(cfg.enabled) && cfg.mode === 'dms')} .${c} ${getTxt(lang, 'cmdMode')} ${getTxt(lang, 'cmdDms')}`,
        `${tick(Boolean(cfg.enabled) && cfg.mode === 'groups')} .${c} ${getTxt(lang, 'cmdMode')} ${getTxt(lang, 'cmdGroups')}`,
        ...VALID_DURATIONS.map((d) => `${tick(Boolean(cfg.enabled) && !cfg.infinite && cfg.duration === d)} .${c} ${getTxt(lang, 'cmdDuration')} ${d}`),
        `${tick(Boolean(cfg.enabled) && Boolean(cfg.infinite))} .${c} ${getTxt(lang, 'cmdDuration')} ${getTxt(lang, 'cmdInfinite')}`,
        `${tick(isInc)} .${c} ${getTxt(lang, 'cmdInclude')} ${getTxt(lang, 'cmdAdd')} <numbers>`,
        `${tick(isInc)} .${c} ${getTxt(lang, 'cmdInclude')} ${getTxt(lang, 'cmdRemove')} <numbers>`,
        `${tick(!isInc)} .${c} ${getTxt(lang, 'cmdExclude')} ${getTxt(lang, 'cmdAdd')} <numbers>`,
        `${tick(!isInc)} .${c} ${getTxt(lang, 'cmdExclude')} ${getTxt(lang, 'cmdRemove')} <numbers>`,
        `${tick(hasNums)} .${c} ${getTxt(lang, 'cmdList')}`,
        `${tick(hasNums)} .${c} ${getTxt(lang, 'cmdClear')}`,
        `▪ .${c} ${getTxt(lang, 'cmdStatus')}`,
    ];
    return { title: getTxt(lang, 'cmdsTitle'), lines };
}

function formatStatusCard(config, includeCommands = false, lang = 'en') {
    const cfg = normalizeAutotypingConfig(config);
    const modeLabel = cfg.mode === 'groups' ? getTxt(lang, 'groups') : cfg.mode === 'dms' ? getTxt(lang, 'dms') : getTxt(lang, 'allChats');
    const filterLabel = cfg.includeMode ? getTxt(lang, 'include') : getTxt(lang, 'exclude');
    const durLabel = cfg.infinite ? getTxt(lang, 'infinite') : `${cfg.duration}s`;
    const sections = [{
        title: getTxt(lang, 'settingsTitle'),
        lines: [
            `${tick(cfg.enabled)} ${getTxt(lang, 'status')}: ${cfg.enabled ? getTxt(lang, 'on') : getTxt(lang, 'off')}`,
            `${tick(cfg.enabled)} ${getTxt(lang, 'mode')}: ${modeLabel}`,
            `${tick(cfg.enabled)} ${getTxt(lang, 'duration')}: ${durLabel}`,
            `${tick(cfg.numberList.length > 0)} ${getTxt(lang, 'filter')}: ${filterLabel} (${cfg.numberList.length})`,
            `${tick(activeInfiniteTypingSessions.size > 0)} ${getTxt(lang, 'sessions')}: ${activeInfiniteTypingSessions.size}`,
        ],
    }];
    if (includeCommands) sections.push(getCommandListSection(cfg, lang));
    return buildStyledMessage(sections, null, null, lang);
}

function formatNumberListCard(config, lang = 'en') {
    const cfg = normalizeAutotypingConfig(config);
    const tag = cfg.includeMode ? getTxt(lang, 'include') : getTxt(lang, 'exclude');
    const lines = cfg.numberList.length
        ? cfg.numberList.map((n, i) => `▪ ${tag} ${i + 1}: +${n}`)
        : [`▫ ${tag}: ${getTxt(lang, 'none')}`];
    return buildStyledMessage([{ title: `▪ ${tag.toUpperCase()} (${cfg.numberList.length})`, lines }], null, null, lang);
}

async function resolveTargetChatJid(sock, chatId, message) {
    const target = String(chatId || '').trim();
    if (!target || target.endsWith('@g.us')) return target;
    if (message?.key?.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) return String(message.key.remoteJidAlt).trim();
    if (target.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(target);
            const d = normDigits(String(pn || '').split('@')[0].split(':')[0]);
            if (d.length >= 7) return `${d}@s.whatsapp.net`;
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

function stopInfiniteTyping(chatId, force = false, sock = null) {
    if (!force) return false;
    const sess = activeInfiniteTypingSessions.get(chatId);
    if (!sess) return false;
    if (sess.intervalId) clearInterval(sess.intervalId);
    const targets = sess.targets?.length ? sess.targets : [chatId];
    activeInfiniteTypingSessions.delete(chatId);
    sendPresenceToTargets(sock || sess.sock || activeSockRef, targets, 'paused').catch(() => {});
    syncSessionCountToSupabase().catch(() => {});
    return true;
}

function stopAllInfiniteTyping(force = false, sock = null) {
    if (!force) return 0;
    let count = 0;
    for (const [chatId, sess] of [...activeInfiniteTypingSessions.entries()]) {
        if (sess?.intervalId) clearInterval(sess.intervalId);
        const targets = sess?.targets?.length ? sess.targets : [chatId];
        activeInfiniteTypingSessions.delete(chatId);
        sendPresenceToTargets(sock || sess?.sock || activeSockRef, targets, 'paused').catch(() => {});
        count++;
    }
    if (count > 0) syncSessionCountToSupabase().catch(() => {});
    return count;
}

async function startInfiniteTyping(sock, chatId, message = null) {
    if (sock) activeSockRef = sock;
    if (!readAutotypingConfig().enabled || !readAutotypingConfig().infinite) { stopAllInfiniteTyping(true, sock); return false; }
    stopInfiniteTyping(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const pulse = async () => {
        const cur = readAutotypingConfig();
        if (!cur.enabled || !cur.infinite) { stopInfiniteTyping(chatId, true, sock); return; }
        for (const jid of targets) {
            try { await (sock || activeSockRef)?.presenceSubscribe?.(jid); } catch {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('available', jid); } catch {}
            try { await (sock || activeSockRef)?.sendPresenceUpdate?.('composing', jid); } catch {}
        }
    };

    await pulse().catch(() => {});
    if (!readAutotypingConfig().enabled || !readAutotypingConfig().infinite) { stopInfiniteTyping(chatId, true, sock); return false; }

    const session = { chatId, targets, sock, startTime: Date.now(), refreshCount: 0 };
    session.intervalId = setInterval(async () => {
        try {
            const cur = readAutotypingConfig();
            if (!cur.enabled || !cur.infinite) { stopInfiniteTyping(chatId, true, sock); return; }
            await pulse();
            session.refreshCount++;
        } catch {}
    }, INFINITE_REFRESH_MS);

    activeInfiniteTypingSessions.set(chatId, session);
    await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});
    return true;
}

async function extractSenderNumber(sock, msg, remoteJid) {
    const cands = [msg?.key?.participantAlt, msg?.key?.remoteJidAlt, msg?.key?.participant, remoteJid].filter(Boolean);
    for (const jid of cands) {
        if (String(jid).endsWith('@s.whatsapp.net')) {
            const d = normDigits(String(jid).split('@')[0].split(':')[0]);
            if (d.length >= 7) return d;
        }
    }
    for (const jid of cands) {
        if (String(jid).endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
            try {
                const pn = await sock.signalRepository.lidMapping.getPNForLID(String(jid));
                const d = normDigits(String(pn || '').split('@')[0].split(':')[0]);
                if (d.length >= 7) return d;
            } catch {}
        }
    }
    return normDigits(String(cands[0] || '').split('@')[0].split(':')[0]);
}

function shouldShowTypingWithConfig(chatId, message, cfg) {
    if (!cfg.enabled) return false;
    const isGroup = String(chatId || '').endsWith('@g.us');
    if (cfg.mode === 'dms' && isGroup) return false;
    if (cfg.mode === 'groups' && !isGroup) return false;
    if (message && cfg.numberList.length > 0) {
        const raw = message?.key?.participantAlt || message?.key?.remoteJidAlt || message?.key?.participant || chatId;
        const phone = normDigits(String(raw || '').split('@')[0].split(':')[0]);
        if (phone.length >= 7) {
            const found = cfg.numberList.some((num) => phone === num || phone.endsWith(num) || num.endsWith(phone));
            return cfg.includeMode ? found : !found;
        }
    }
    return true;
}

const shouldShowTyping = (chatId, message) => { try { return shouldShowTypingWithConfig(chatId, message, readAutotypingConfig()); } catch { return false; } };

async function handleAutotypingForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutotypingFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) { stopAllInfiniteTyping(true, sock); return false; }
        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast') return false;
        const isGroup = String(targetChatId).endsWith('@g.us');
        if ((cfg.mode === 'dms' && isGroup) || (cfg.mode === 'groups' && !isGroup)) return false;
        if (message && cfg.numberList.length > 0) {
            const sender = await extractSenderNumber(sock, message, targetChatId);
            if (sender.length >= 7) {
                const found = cfg.numberList.some((num) => sender === num || sender.endsWith(num) || num.endsWith(sender));
                if (!(cfg.includeMode ? found : !found)) return false;
            }
        }
        if (cfg.infinite) return startInfiniteTyping(sock, targetChatId, message);
        stopAllInfiniteTyping(true, sock);

        const targets = getPresenceTargets(targetChatId, message);
        const dur = VALID_DURATIONS.includes(cfg.duration) ? cfg.duration : DEFAULT_DURATION;
        const refreshMs = dur <= 10 ? 2000 : 5000;
        const loops = Math.floor((dur * 1000) / refreshMs);
        for (const jid of targets) { try { await sock.presenceSubscribe(jid); } catch {} }
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'available');
        await delay(200);
        await sendPresenceToTargets(sock, targets, 'composing');
        for (let i = 0; i < loops; i++) {
            await delay(refreshMs);
            const live = readAutotypingConfig();
            if (!live.enabled || live.infinite) { await sendPresenceToTargets(sock, targets, 'paused'); return false; }
            await sendPresenceToTargets(sock, targets, 'composing');
        }
        await delay(1000);
        await sendPresenceToTargets(sock, targets, 'paused');
        return true;
    } catch { return false; }
}

const handleAutotypingForCommand = (sock, chatId, message) => handleAutotypingForMessage(sock, chatId, '', message);
const showTypingAfterCommand = (sock, chatId, message) => handleAutotypingForMessage(sock, chatId, '', message);
const parseNumArgs = (rawArgs) => cleanNums(rawArgs.join(',').split(','));

async function autotypingCommand(sock, chatId, message, args = [], userArgs = []) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    await langManager?.syncFromSupabase?.(uid).catch(() => {});
    const lang = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, lang)) return;

    const targetChatId = await resolveTargetChatJid(sock, chatId, message);
    const cur = await syncAutotypingFromSupabaseIfAvailable(sock, true);
    const eff = Array.isArray(userArgs) && userArgs.length ? userArgs : args;
    const first = resolveSub(eff[0], lang);
    const second = resolveSub(eff[1], lang);
    const cmd = getTxt(lang, 'cmdName');
    const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: message });

    if (!first) return reply(formatStatusCard(cur, true, lang));
    if (first === 'status') return reply(formatStatusCard(cur, false, lang));

    if (first === 'on' || first === 'enable') {
        if (cur.enabled) return reply(fmtAlready(getTxt(lang, 'alreadyEnabledTitle'), getTxt(lang, 'alreadyEnabledLine'), `.${cmd} ${getTxt(lang, 'cmdOff')}`, lang));
        const updated = saveAutotypingConfig({ ...cur, enabled: true }, uid);
        await reply(formatStatusCard(updated, false, lang));
        if (updated.infinite && shouldShowTypingWithConfig(targetChatId, null, updated)) await startInfiniteTyping(sock, targetChatId, message);
        return;
    }

    if (first === 'off' || first === 'disable') {
        stopAllInfiniteTyping(true, sock);
        if (!cur.enabled) return reply(fmtAlready(getTxt(lang, 'alreadyDisabledTitle'), getTxt(lang, 'alreadyDisabledLine'), `.${cmd} ${getTxt(lang, 'cmdOn')}`, lang));
        return reply(formatStatusCard(saveAutotypingConfig({ ...cur, enabled: false, infinite: false }, uid), false, lang));
    }

    if (first === 'mode') {
        if (!['all', 'dms', 'groups'].includes(second)) return reply(fmtUsage('INVALID MODE', 'Choose all, dms, or groups', `.${cmd} ${getTxt(lang, 'cmdMode')} ${getTxt(lang, 'cmdAll')}|${getTxt(lang, 'cmdDms')}|${getTxt(lang, 'cmdGroups')}`, lang));
        if (cur.mode === second) return reply(fmtAlready(getTxt(lang, 'alreadySetTitle'), second.toUpperCase(), `.${cmd} ${getTxt(lang, 'cmdStatus')}`, lang));
        return reply(formatStatusCard(saveAutotypingConfig({ ...cur, mode: second }, uid), false, lang));
    }

    if (first === 'duration') {
        if (second === 'infinite') {
            if (cur.infinite) return reply(fmtAlready(getTxt(lang, 'alreadySetTitle'), getTxt(lang, 'infinite'), `.${cmd} ${getTxt(lang, 'cmdDuration')} 5|10|20|30`, lang));
            const updated = saveAutotypingConfig({ ...cur, infinite: true }, uid);
            await reply(formatStatusCard(updated, false, lang));
            if (updated.enabled && shouldShowTypingWithConfig(targetChatId, null, updated)) await startInfiniteTyping(sock, targetChatId, message);
            return;
        }
        const dur = parseInt(second, 10);
        if (!VALID_DURATIONS.includes(dur)) return reply(fmtUsage('INVALID DURATION', 'Use 5, 10, 20, 30, or infinite', `.${cmd} ${getTxt(lang, 'cmdDuration')} 5|10|20|30`, lang));
        stopAllInfiniteTyping(true, sock);
        if (cur.duration === dur && !cur.infinite) return reply(fmtAlready(getTxt(lang, 'alreadySetTitle'), `${dur}s`, `.${cmd} ${getTxt(lang, 'cmdStatus')}`, lang));
        return reply(formatStatusCard(saveAutotypingConfig({ ...cur, duration: dur, infinite: false }, uid), false, lang));
    }

    if (first === 'include' || first === 'exclude') {
        const isInc = first === 'include';
        const subKey = isInc ? 'cmdInclude' : 'cmdExclude';
        if (second === 'add') {
            const nums = parseNumArgs(eff.slice(2));
            if (!nums.length) return reply(fmtUsage(getTxt(lang, 'missingNumTitle'), getTxt(lang, 'missingNumLine'), `.${cmd} ${getTxt(lang, subKey)} ${getTxt(lang, 'cmdAdd')} 2347012345678`, lang));
            const existing = new Set(cur.numberList || []);
            const newNums = nums.filter((n) => !existing.has(n));
            if (!newNums.length && cur.includeMode === isInc) return reply(fmtAlready(getTxt(lang, 'alreadyAddedTitle'), nums.map((n) => `+${n}`).join(', '), getTxt(lang, 'alreadyInListTip'), lang));
            return reply(formatNumberListCard(saveAutotypingConfig({ ...cur, includeMode: isInc, numberList: [...(cur.numberList || []), ...newNums] }, uid), lang));
        }
        if (['remove', 'del', 'delete'].includes(second)) {
            const nums = parseNumArgs(eff.slice(2));
            if (!nums.length) return reply(fmtUsage(getTxt(lang, 'missingNumTitle'), getTxt(lang, 'missingNumLine'), `.${cmd} ${getTxt(lang, subKey)} ${getTxt(lang, 'cmdRemove')} 2347012345678`, lang));
            const rem = new Set(nums);
            return reply(formatNumberListCard(saveAutotypingConfig({ ...cur, includeMode: isInc, numberList: (cur.numberList || []).filter((n) => !rem.has(n)) }, uid), lang));
        }
        return reply(formatStatusCard(saveAutotypingConfig({ ...cur, includeMode: isInc }, uid), false, lang));
    }

    if (['list', 'includelist', 'excludelist', 'numbers'].includes(first)) return reply(formatNumberListCard(cur, lang));

    if (['clear', 'includeclear', 'excludeclear'].includes(first)) {
        if (!(cur.numberList || []).length) return reply(fmtAlready(getTxt(lang, 'alreadyEmptyTitle'), getTxt(lang, 'listEmptyTip'), `.${cmd} ${getTxt(lang, 'cmdInclude')} ${getTxt(lang, 'cmdAdd')} 2347012345678`, lang));
        return reply(formatNumberListCard(saveAutotypingConfig({ ...cur, numberList: [] }, uid), lang));
    }

    return reply(formatStatusCard(cur, true, lang));
}

module.exports = {
    DEFAULT_CONFIG, normalizeAutotypingConfig, readAutotypingConfig, isAutotypingEnabled,
    saveAutotypingConfig, shouldShowTyping, handleAutotypingForMessage, handleAutotypingForCommand,
    showTypingAfterCommand, stopInfiniteTyping, stopAllInfiniteTyping, startInfiniteTyping, autotypingCommand,
};
