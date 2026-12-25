const fs = require('fs');
const path = require('path');
const { DEFAULT_STATUS_EMOJI, resolveStatusEmoji } = require('./autostatusEmojis');
const { SUPPORTED_LANGUAGES, isRtlLang, getAutoreactText, resolveAutoreactSubcommand } = require('../language/autoreact_lang');

let langManager = null;
try { langManager = require('../language/manager'); } catch (e) {}

let isAutoreadEnabled = () => false;
try {
    const autoreadMod = require('../commands/autoread');
    if (typeof autoreadMod.isAutoreadEnabled === 'function') isAutoreadEnabled = autoreadMod.isAutoreadEnabled;
} catch (e) {}

const USER_GROUP_DATA = path.join(__dirname, '../data/userGroupData.json');
const defaultSettings = {
    enabled: false,
    readMode: 'read',
    reactToCommands: true,
    reactInChannels: true,
    reactToSelf: true,
    reactInGroups: true,
    reactInDMs: true,
    reactInLockedGroups: true,
    randomMode: false,
    specificEmoji: DEFAULT_STATUS_EMOJI,
    emojiPool: [],
    includeMode: false,
    numberList: [],
};

let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
let bgSyncTimer = null;
let lastPushAt = 0;
let pushTimer = null;
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 600000;
const groupLockCache = new Map();
const GROUP_LOCK_CACHE_MS = 15000;

function cleanNumbers(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((n) => String(n || '').replace(/[^0-9]/g, '')).filter((n) => n.length >= 7)));
}

function normalizeReadMode(rawMode) {
    const token = String(rawMode || 'read').trim().toLowerCase();
    if (token === 'unread') return 'unread';
    if (token === 'unviewed_green' || token === 'unviewed' || token === 'green') return 'unviewed_green';
    return 'read';
}

function normalizeAutoReactSettings(raw = {}, fallbackEnabled = false) {
    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : Boolean(fallbackEnabled),
        readMode: normalizeReadMode(raw.readMode),
        reactToCommands: raw.reactToCommands !== false,
        reactInChannels: raw.reactInChannels !== false,
        reactToSelf: raw.reactToSelf !== false,
        reactInGroups: raw.reactInGroups !== false,
        reactInDMs: raw.reactInDMs !== false,
        reactInLockedGroups: raw.reactInLockedGroups !== false,
        randomMode: raw.randomMode !== false,
        specificEmoji: resolveStatusEmoji(raw.specificEmoji),
        emojiPool: Array.isArray(raw.emojiPool) && raw.emojiPool.length > 0 ? raw.emojiPool : [DEFAULT_STATUS_EMOJI],
        includeMode: Boolean(raw.includeMode),
        numberList: cleanNumbers(raw.numberList),
    };
}

function loadAutoReactionState() {
    try {
        if (fs.existsSync(USER_GROUP_DATA)) {
            const data = JSON.parse(fs.readFileSync(USER_GROUP_DATA, 'utf8'));
            return normalizeAutoReactSettings(data.autoReaction || defaultSettings, data.autoReaction?.enabled);
        }
    } catch (e) {}
    return normalizeAutoReactSettings(defaultSettings, false);
}

let settings = loadAutoReactionState();

function writeLocalAutoReactionState(nextSettings) {
    try {
        const dir = path.dirname(USER_GROUP_DATA);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const data = fs.existsSync(USER_GROUP_DATA) ? JSON.parse(fs.readFileSync(USER_GROUP_DATA, 'utf8')) : { groups: [], chatbot: {} };
        data.autoReaction = normalizeAutoReactSettings(nextSettings, nextSettings?.enabled);
        fs.writeFileSync(USER_GROUP_DATA, JSON.stringify(data, null, 2));
    } catch (e) {}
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

async function pushAutoReactToSupabaseNow(normalized, userIdOverride = null) {
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    const supabaseKey = (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const userId = await resolveTargetUserId(userIdOverride);
    if (!supabaseUrl || !supabaseKey || !userId) return;
    try {
        const getRes = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existingControls = rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object' ? rows[0].bot_controls : {};
        const { emojiPool: _pool, ...serializableCfg } = normalized;
        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
            body: JSON.stringify({ bot_controls: { ...existingControls, autoreact: normalized.enabled, autoreactReadMode: normalized.readMode, autoreactConfig: serializableCfg } }),
        });
        lastPushAt = Date.now();
    } catch (e) {}
}

function pushAutoReactToSupabase(normalized, userIdOverride = null) {
    const elapsed = Date.now() - lastPushAt;
    if (elapsed >= 30000) return pushAutoReactToSupabaseNow(normalized, userIdOverride);
    if (!pushTimer) {
        pushTimer = setTimeout(() => { pushTimer = null; pushAutoReactToSupabaseNow(normalized, userIdOverride).catch(() => {}); }, 30000 - elapsed);
    }
    return Promise.resolve();
}

function saveAutoReactionState(nextSettings, userIdOverride = null) {
    const normalized = normalizeAutoReactSettings(nextSettings, nextSettings?.enabled);
    settings = normalized;
    writeLocalAutoReactionState(normalized);
    lastRemoteSyncAt = Date.now();
    pushAutoReactToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

async function syncAutoReactFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) return settings;
    lastRemoteSyncAt = now;
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    const supabaseKey = (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) return settings;
    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`, {
            headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
        });
        if (!res.ok) return settings;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (!remoteControls || typeof remoteControls !== 'object') return settings;
        const remoteCfg = remoteControls.autoreactConfig && typeof remoteControls.autoreactConfig === 'object' ? remoteControls.autoreactConfig : {};
        const mergedRemote = {
            ...remoteCfg,
            enabled: typeof remoteControls.autoreact === 'boolean' ? remoteControls.autoreact : typeof remoteCfg.enabled === 'boolean' ? remoteCfg.enabled : settings.enabled,
            readMode: remoteControls.autoreactReadMode ?? remoteCfg.readMode ?? settings.readMode,
        };
        const normalizedRemote = normalizeAutoReactSettings(mergedRemote, mergedRemote.enabled);
        if (force || JSON.stringify(settings) !== JSON.stringify(normalizedRemote)) {
            settings = normalizedRemote;
            writeLocalAutoReactionState(normalizedRemote);
        }
    } catch (e) {}
    return settings;
}

async function syncAutoReactNow(sock = null) {
    return syncAutoReactFromSupabaseIfAvailable(sock, true);
}

function ensureAutoReactSync(sock) {
    if (sock) activeSockRef = sock;
    if (bgSyncTimer) return;
    bgSyncTimer = setInterval(() => {
        if (activeSockRef) syncAutoReactFromSupabaseIfAvailable(activeSockRef, false).catch(() => {});
    }, REMOTE_SYNC_INTERVAL_MS);
    if (typeof bgSyncTimer.unref === 'function') bgSyncTimer.unref();
}

async function isGroupLocked(sock, chatId) {
    try {
        if (!chatId.endsWith('@g.us')) return false;
        const now = Date.now();
        const cached = groupLockCache.get(chatId);
        if (cached && cached.expiresAt > now) return cached.locked;
        const metadata = await sock.groupMetadata(chatId);
        const locked = Boolean(metadata?.announce);
        groupLockCache.set(chatId, { locked, expiresAt: now + GROUP_LOCK_CACHE_MS });
        return locked;
    } catch (error) {
        try {
            const store = require('./lightweight_store');
            const chat = store?.chats?.[chatId];
            if (chat && typeof chat.announce === 'boolean') return chat.announce;
        } catch (_) {}
        return false;
    }
}

function hasAnyContent(message) {
    const msg = message?.message;
    if (!msg) return false;
    return Boolean(msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage || msg.videoMessage || msg.audioMessage || msg.stickerMessage || msg.documentMessage || msg.contactMessage || msg.locationMessage || msg.buttonsResponseMessage || msg.listResponseMessage || msg.reactionMessage);
}

async function shouldReactToMessage(sock, message) {
    ensureAutoReactSync(sock);
    if (!settings.enabled || !hasAnyContent(message) || message.message?.protocolMessage) return false;
    const chatId = message.key.remoteJid || '';
    if (chatId.endsWith('@newsletter')) return Boolean(settings.reactInChannels);
    const isGroup = chatId.endsWith('@g.us');
    const isSelf = Boolean(message.key.fromMe);
    const isCommand = Boolean(message.message?.conversation?.startsWith('.')) || Boolean(message.message?.extendedTextMessage?.text?.startsWith('.'));
    if (isGroup) {
        const locked = await isGroupLocked(sock, chatId);
        if (locked && !settings.reactInLockedGroups) return false;
        if (!locked && !settings.reactInGroups && !isCommand && !isSelf) return false;
        if (isCommand) return Boolean(settings.reactToCommands);
        if (isSelf) return Boolean(settings.reactToSelf);
        return true;
    }
    if (isCommand) return Boolean(settings.reactToCommands);
    if (isSelf) return Boolean(settings.reactToSelf);
    return Boolean(settings.reactInDMs);
}

async function applyAutoReactReadMode(sock, message) {
    const chatId = message?.key?.remoteJid;
    if (!chatId || !message?.key) return;
    const mode = normalizeReadMode(settings.readMode);
    const isChannel = chatId.endsWith('@newsletter');
    if (isAutoreadEnabled() && !(isChannel && mode === 'read')) return;
    const ts = Number(message.messageTimestamp?.low ?? message.messageTimestamp ?? Math.floor(Date.now() / 1000));
    const cleanKey = { remoteJid: chatId, fromMe: Boolean(message.key.fromMe), id: message.key.id, ...(message.key.participant ? { participant: message.key.participant } : {}) };
    try {
        if (mode === 'unread' || mode === 'unviewed_green') {
            if (mode === 'unviewed_green' && !isChannel && typeof sock.sendReceipt === 'function') {
                await sock.sendReceipt(chatId, message.key.participant || undefined, [message.key.id], 'read').catch(() => {});
            }
            if (typeof sock.chatModify === 'function') {
                setTimeout(async () => {
                    try { await sock.chatModify({ markRead: false, lastMessages: [{ key: cleanKey, messageTimestamp: ts }] }, chatId); } catch (_) {}
                }, 1500);
            }
            return;
        }
        if (typeof sock.readMessages === 'function') await sock.readMessages([cleanKey]);
        if (isChannel && typeof sock.chatModify === 'function') {
            await sock.chatModify({ markRead: true, lastMessages: [{ key: cleanKey, messageTimestamp: ts }] }, chatId).catch(() => {});
        } else if (!isChannel && typeof sock.sendReceipt === 'function') {
            await sock.sendReceipt(chatId, message.key.participant || undefined, [message.key.id], 'read').catch(() => {});
        }
    } catch (e) {}
}

function getReactionEmoji() {
    if (!settings.randomMode) return resolveStatusEmoji(settings.specificEmoji);
    const pool = Array.isArray(settings.emojiPool) && settings.emojiPool.length ? settings.emojiPool : [DEFAULT_STATUS_EMOJI];
    return pool[Math.floor(Math.random() * pool.length)];
}

async function handleAutoreact(sock, message) {
    try {
        if (!(await shouldReactToMessage(sock, message))) return;
        const chatId = message?.key?.remoteJid || '';
        const emoji = getReactionEmoji();
        if (chatId.endsWith('@newsletter')) {
            const serverId = message?.key?.server_id || message?.server_id || '';
            if (serverId && typeof sock.newsletterReactMessage === 'function') {
                await sock.newsletterReactMessage(chatId, String(serverId), emoji);
                await applyAutoReactReadMode(sock, message);
            }
            return;
        }
        await sock.sendMessage(chatId, { react: { text: emoji, key: message.key } });
        await applyAutoReactReadMode(sock, message);
    } catch (e) {}
}

async function addCommandReaction(sock, message) {
    return handleAutoreact(sock, message);
}

async function reactToBotMessage(sock, sentMsg) {
    try {
        ensureAutoReactSync(sock);
        if (!settings.enabled || !settings.reactToSelf) return;
        const chatId = sentMsg?.key?.remoteJid;
        if (!chatId || chatId === 'status@broadcast' || String(chatId).endsWith('@newsletter') || !sentMsg?.key?.id) return;
        await sock.sendMessage(chatId, { react: { text: getReactionEmoji(), key: sentMsg.key } });
    } catch (e) {}
}

async function handleAreactCommand(sock, chatId, message, isOwner, customArgs = null) {
    if (!isOwner) return;
    const rawArgs = Array.isArray(customArgs) && customArgs.length ? customArgs : (message.message?.conversation || '').split(/\s+/).slice(1);
    const action = resolveAutoreactSubcommand(rawArgs[0], 'en');
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (action === 'on') saveAutoReactionState({ ...settings, enabled: true }, uid);
    else if (action === 'off') saveAutoReactionState({ ...settings, enabled: false }, uid);
    await sock.sendMessage(chatId, { text: `Auto-React: ${settings.enabled ? 'ON' : 'OFF'}` }, { quoted: message });
}

module.exports = {
    addCommandReaction,
    handleAreactCommand,
    handleAutoreact,
    reactToBotMessage,
    syncAutoReactFromSupabaseIfAvailable,
    syncAutoReactNow,
    ensureAutoReactSync,
};
