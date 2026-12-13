const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');
const infinitePresence = require('../lib/infinitePresence');

let langManager = null;
try { langManager = require('../language/manager'); } catch (e) {}

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autorecordtype.json');
const TYPING_PATH = path.join(__dirname, '..', 'data', 'autotyping.json');
const RECORD_PATH = path.join(__dirname, '..', 'data', 'autorecord.json');

const VALID_MODES = ['all', 'dms', 'groups'];
const VALID_DURATIONS = [5, 10, 20, 30];
const DEFAULT_DURATION = 5;
const SWITCH_INTERVAL_MS = 5000;

const activeRecordTypeSessions = new Map();
let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;

const channelInfo = {
    contextInfo: {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: '120363420618370733@newsletter',
            newsletterName: 'WALLYJAYTECH-MD BOTS',
            serverMessageId: -1
        }
    }
};

const DEFAULT_CONFIG = {
    enabled: false,
    mode: 'all',
    duration: DEFAULT_DURATION,
    infinite: false,
    includeMode: false,
    numberList: []
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

function cleanNumberArray(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map((n) => normalizeDigits(n)).filter((n) => n.length >= 7)));
}

function normalizeConfig(raw = {}, fallbackEnabled = false) {
    const mode = VALID_MODES.includes(raw.mode) ? raw.mode : 'all';
    const parsedDur = parseInt(raw.duration, 10);
    const duration = VALID_DURATIONS.includes(parsedDur) ? parsedDur : DEFAULT_DURATION;
    const infinite = Boolean(raw.infinite);
    const includeMode = Boolean(raw.includeMode);
    const numberList = cleanNumberArray(raw.numberList);
    const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : Boolean(fallbackEnabled);

    return {
        enabled,
        mode,
        duration,
        infinite,
        includeMode,
        numberList,
    };
}

function areConfigsEqual(a, b) {
    if (!a || !b) return false;
    if (Boolean(a.enabled) !== Boolean(b.enabled)) return false;
    if ((a.mode || 'all') !== (b.mode || 'all')) return false;
    if ((Number(a.duration) || DEFAULT_DURATION) !== (Number(b.duration) || DEFAULT_DURATION)) return false;
    if (Boolean(a.infinite) !== Boolean(b.infinite)) return false;
    if (Boolean(a.includeMode) !== Boolean(b.includeMode)) return false;
    const listA = cleanNumberArray(a.numberList);
    const listB = cleanNumberArray(b.numberList);
    if (listA.length !== listB.length) return false;
    for (let i = 0; i < listA.length; i++) {
        if (listA[i] !== listB[i]) return false;
    }
    return true;
}

function readJsonConfig(filePath, fallbackEnabled = false) {
    try {
        if (fs.existsSync(filePath)) {
            const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            return normalizeConfig(parsed, fallbackEnabled);
        }
    } catch (e) {}
    return normalizeConfig(DEFAULT_CONFIG, fallbackEnabled);
}

function writeJsonConfig(filePath, normalized) {
    try {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

function readAutorecordtypeConfig() {
    const artCfg = readJsonConfig(CONFIG_PATH, false);
    const typingCfg = readJsonConfig(TYPING_PATH, false);
    const recordCfg = readJsonConfig(RECORD_PATH, false);

    // Auto-disarm if autorecordtype is ON but autotyping or autorecord diverged
    if (
        artCfg.enabled &&
        (!typingCfg.enabled ||
            !recordCfg.enabled ||
            !areConfigsEqual(artCfg, typingCfg) ||
            !areConfigsEqual(artCfg, recordCfg))
    ) {
        const disarmed = { ...artCfg, enabled: false };
        writeJsonConfig(CONFIG_PATH, disarmed);
        return disarmed;
    }

    return artCfg;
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

async function pushMasterConfigToSupabase(normalized, userIdOverride = null) {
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

        const count = activeRecordTypeSessions.size;
        const subEnabled = Boolean(normalized.enabled);
        const subPayload = {
            ...normalized,
            enabled: subEnabled,
            activeSessions: subEnabled ? count : 0,
        };

        const nextControls = {
            ...existingControls,
            autorecordtype: normalized.enabled,
            autorecordtypeMode: normalized.mode,
            autorecordtypeDuration: normalized.duration,
            autorecordtypeInfinite: normalized.infinite,
            autorecordtypeIncludeMode: normalized.includeMode,
            autorecordtypeNumberList: normalized.numberList,
            autorecordtypeActiveSessions: count,
            autorecordtypeConfig: { ...normalized, activeSessions: count },

            autotyping: subEnabled,
            autotypingMode: normalized.mode,
            autotypingDuration: normalized.duration,
            autotypingInfinite: normalized.infinite,
            autotypingIncludeMode: normalized.includeMode,
            autotypingNumberList: normalized.numberList,
            autotypingActiveSessions: subEnabled ? count : 0,
            autotypingConfig: subPayload,

            autorecord: subEnabled,
            autorecordMode: normalized.mode,
            autorecordDuration: normalized.duration,
            autorecordInfinite: normalized.infinite,
            autorecordIncludeMode: normalized.includeMode,
            autorecordNumberList: normalized.numberList,
            autorecordActiveSessions: subEnabled ? count : 0,
            autorecordConfig: subPayload,
        };

        await fetch(`${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                apikey: supabaseKey,
                Authorization: `Bearer ${supabaseKey}`,
            },
            body: JSON.stringify({ bot_controls: nextControls }),
        });
    } catch (e) {
        console.error('autorecordtype push error:', e.message);
    }
}

async function syncSessionCountToSupabase(userIdOverride = null) {
    await pushMasterConfigToSupabase(readAutorecordtypeConfig(), userIdOverride);
}

function saveAutorecordtypeConfig(nextConfig, userIdOverride = null) {
    const normalized = normalizeConfig(nextConfig, false);
    const subCfg = {
        ...normalized,
        enabled: Boolean(normalized.enabled),
    };

    writeJsonConfig(CONFIG_PATH, normalized);
    writeJsonConfig(TYPING_PATH, subCfg);
    writeJsonConfig(RECORD_PATH, subCfg);

    if (!normalized.enabled) {
        stopAllAlternatingSessions(true, activeSockRef);
    }

    pushMasterConfigToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 3000;

function extractRemoteSubConfig(controls = {}, prefix) {
    const cfgObj = controls[`${prefix}Config`] || {};
    return normalizeConfig(
        {
            ...DEFAULT_CONFIG,
            ...cfgObj,
            ...(controls[`${prefix}Mode`] ? { mode: controls[`${prefix}Mode`] } : {}),
            ...(controls[`${prefix}Duration`] !== undefined ? { duration: controls[`${prefix}Duration`] } : {}),
            ...(controls[`${prefix}Infinite`] !== undefined ? { infinite: controls[`${prefix}Infinite`] } : {}),
            ...(controls[`${prefix}IncludeMode`] !== undefined ? { includeMode: controls[`${prefix}IncludeMode`] } : {}),
            ...(Array.isArray(controls[`${prefix}NumberList`]) ? { numberList: controls[`${prefix}NumberList`] } : {}),
        },
        controls[prefix]
    );
}

async function syncAutorecordtypeFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;

    const localCfg = readAutorecordtypeConfig();
    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) {
        if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
        return localCfg;
    }
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) {
        if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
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
        if (!remoteControls || typeof remoteControls !== 'object') return localCfg;

        const remoteArt = extractRemoteSubConfig(remoteControls, 'autorecordtype');
        const remoteTyping = extractRemoteSubConfig(remoteControls, 'autotyping');
        const remoteRecord = extractRemoteSubConfig(remoteControls, 'autorecord');

        const stillSynced =
            remoteArt.enabled &&
            remoteTyping.enabled &&
            remoteRecord.enabled &&
            areConfigsEqual(remoteArt, remoteTyping) &&
            areConfigsEqual(remoteArt, remoteRecord);

        const resolvedRemote = {
            ...remoteArt,
            enabled: stillSynced,
        };

        writeJsonConfig(CONFIG_PATH, resolvedRemote);
        if (stillSynced) {
            writeJsonConfig(TYPING_PATH, resolvedRemote);
            writeJsonConfig(RECORD_PATH, resolvedRemote);
        } else if (Boolean(remoteControls.autorecordtype)) {
            await pushMasterConfigToSupabase(resolvedRemote, userId).catch(() => {});
        }

        if (!resolvedRemote.enabled) {
            stopAllAlternatingSessions(true, sock || activeSockRef);
        }
        return resolvedRemote;
    } catch (e) {
        console.error('autorecordtype sync error:', e.message);
    }

    if (!localCfg.enabled) stopAllAlternatingSessions(true, sock || activeSockRef);
    return localCfg;
}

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
        try { await activeSock.presenceSubscribe?.(jid); } catch (e) {}
        try { await activeSock.sendPresenceUpdate('available', jid); } catch (e) {}
        try { await activeSock.sendPresenceUpdate(state, jid); } catch (e) {}
    }
}

function stopAlternatingSession(chatId, force = false, sock = null) {
    if (!force) return false;
    const session = activeRecordTypeSessions.get(chatId);
    if (session?.timerId) clearTimeout(session.timerId);
    activeRecordTypeSessions.delete(chatId);
    infinitePresence.stopMode(chatId, 'recording', sock || activeSockRef);
    infinitePresence.stopMode(chatId, 'composing', sock || activeSockRef);
    syncSessionCountToSupabase().catch(() => {});
    return Boolean(session);
}

function stopAllAlternatingSessions(force = false, sock = null) {
    if (!force) return 0;
    let count = 0;
    for (const [chatId, session] of Array.from(activeRecordTypeSessions.entries())) {
        if (session?.timerId) clearTimeout(session.timerId);
        activeRecordTypeSessions.delete(chatId);
        count++;
    }
    infinitePresence.stopAllForMode('recording', sock || activeSockRef);
    infinitePresence.stopAllForMode('composing', sock || activeSockRef);
    if (count > 0) syncSessionCountToSupabase().catch(() => {});
    return count;
}

async function startAlternatingSession(sock, chatId, duration, infinite, message = null) {
    if (sock) activeSockRef = sock;
    const cfg = readAutorecordtypeConfig();
    if (!cfg.enabled) {
        stopAllAlternatingSessions(true, sock);
        return false;
    }

    stopAlternatingSession(chatId, true, sock);
    const targets = getPresenceTargets(chatId, message);
    if (!targets.length) return false;

    const isInfinite = Boolean(infinite);
    if (isInfinite) {
        const checkActive = () => {
            const live = readAutorecordtypeConfig();
            return Boolean(live.enabled && live.infinite);
        };
        activeRecordTypeSessions.set(chatId, { chatId, targets, startTime: Date.now(), infinite: true });
        await infinitePresence.startMode(sock || activeSockRef, chatId, targets, 'recording', checkActive);
        await infinitePresence.startMode(sock || activeSockRef, chatId, targets, 'composing', checkActive);
        await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});
        return true;
    }

    // Timed mode: start with RECORDING first, alternate every 5 seconds for full duration
    const durSec = VALID_DURATIONS.includes(Number(duration)) ? Number(duration) : DEFAULT_DURATION;
    const maxSwitches = Math.max(1, Math.floor((durSec * 1000) / SWITCH_INTERVAL_MS));
    let switchesDone = 0;
    let isRecording = true;

    const session = {
        chatId,
        targets,
        startTime: Date.now(),
        infinite: false,
        timerId: null,
    };
    activeRecordTypeSessions.set(chatId, session);
    await syncSessionCountToSupabase(sock?.slotMeta?.userId || null).catch(() => {});

    await sendPresenceToTargets(sock || activeSockRef, targets, 'recording');

    const scheduleNext = () => {
        session.timerId = setTimeout(async () => {
            try {
                const live = readAutorecordtypeConfig();
                if (!live.enabled || live.infinite) {
                    stopAlternatingSession(chatId, true, sock);
                    return;
                }
                switchesDone++;
                if (switchesDone >= maxSwitches) {
                    stopAlternatingSession(chatId, true, sock);
                    for (const jid of targets) {
                        try { await (sock || activeSockRef)?.sendPresenceUpdate?.('paused', jid); } catch (e) {}
                    }
                    return;
                }
                isRecording = !isRecording;
                await sendPresenceToTargets(sock || activeSockRef, targets, isRecording ? 'recording' : 'composing');
                scheduleNext();
            } catch (e) {
                stopAlternatingSession(chatId, true, sock);
            }
        }, SWITCH_INTERVAL_MS);
    };

    scheduleNext();
    return true;
}

function matchesChatTarget(remoteJid, cfg) {
    const mode = cfg.mode || 'all';
    if (mode === 'all') return true;
    const isGroup = String(remoteJid || '').endsWith('@g.us');
    return mode === 'groups' ? isGroup : !isGroup;
}

function numberMatchesList(senderNumber, list) {
    if (!senderNumber || !Array.isArray(list) || list.length === 0) return false;
    return list.some((entry) => entry === senderNumber || senderNumber.endsWith(entry) || entry.endsWith(senderNumber));
}

function matchesFilter(senderNumber, cfg) {
    const nums = cleanNumberArray(cfg.numberList);
    if (!nums.length) return true;
    const matched = numberMatchesList(senderNumber, nums);
    return cfg.includeMode ? matched : !matched;
}

function isAutorecordtypeEnabled() {
    try {
        return Boolean(readAutorecordtypeConfig().enabled);
    } catch (e) {
        return false;
    }
}

async function handleAutorecordtypeForMessage(sock, chatId, userMessage, message) {
    try {
        if (sock) activeSockRef = sock;
        const cfg = await syncAutorecordtypeFromSupabaseIfAvailable(sock, true);
        if (!cfg.enabled) {
            stopAllAlternatingSessions(true, sock);
            return false;
        }

        const targetChatId = await resolveTargetChatJid(sock, chatId, message);
        if (!targetChatId || targetChatId === 'status@broadcast' || !matchesChatTarget(targetChatId, cfg)) {
            return false;
        }

        if (message) {
            const raw = message?.key?.participantAlt || message?.key?.remoteJidAlt || message?.key?.participant || targetChatId;
            const phone = normalizeDigits(String(raw || '').split('@')[0].split(':')[0]);
            if (phone.length >= 7 && !matchesFilter(phone, cfg)) return false;
        }

        return await startAlternatingSession(sock, targetChatId, cfg.duration, cfg.infinite, message);
    } catch (e) {
        return false;
    }
}

const handleAutorecordtypeForCommand = (sock, chatId, message) => handleAutorecordtypeForMessage(sock, chatId, '', message);
const showAutorecordtypeAfterCommand = (sock, chatId, message) => handleAutorecordtypeForMessage(sock, chatId, '', message);

function getModeText(mode) {
    switch (mode) {
        case 'all': return '🌍 All Chats';
        case 'dms': return '💬 DMs Only';
        case 'groups': return '👥 Groups Only';
        default: return '🌍 All Chats';
    }
}

function getModeDescription(mode) {
    switch (mode) {
        case 'all': return 'both DMs and groups.';
        case 'dms': return 'private direct messages only.';
        case 'groups': return 'group chats only.';
        default: return 'both DMs and groups.';
    }
}

async function autorecordtypeCommand(sock, chatId, message) {
    try {
        if (sock) activeSockRef = sock;
        if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
        const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);

        const senderId = message.key.participant || message.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);
        if (!message.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, { text: '❌ This command is only available for the owner!', ...channelInfo });
            return;
        }

        const userMessage = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        let cp = userMessage.trim();
        if (cp.startsWith('.')) cp = cp.substring(1);
        const parts = cp.split(/\s+/);
        const args = parts.slice(1);
        const config = await syncAutorecordtypeFromSupabaseIfAvailable(sock, true);
        const targetChatId = await resolveTargetChatJid(sock, chatId, message);

        if (args.length === 0) {
            const status = config.enabled ? '✅ ENABLED' : '❌ DISABLED';
            const statusIcon = config.enabled ? '🟢' : '🔴';
            const filterMode = config.numberList.length > 0 ? (config.includeMode ? '✅ Include Only' : '🚫 Exclude') : '🌍 All Numbers';
            const activeCount = activeRecordTypeSessions.size;

            await sock.sendMessage(chatId, {
                text: `🎙️⌨️ *AUTO-RECORD-TYPE SETTINGS*\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `${statusIcon} *Status:* ${status}\n` +
                      `🎯 *Mode:* ${getModeText(config.mode)}\n` +
                      `⏱️ *Duration:* ${config.infinite ? '♾️ Infinite' : config.duration + 's'}\n` +
                      `♾️ *Infinite:* ${config.infinite ? 'ON' : 'OFF'}\n` +
                      `🔢 *Filter:* ${filterMode} (${config.numberList.length} numbers)\n` +
                      `🔄 *Active Sessions:* ${activeCount}\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `📖 *Commands:*\n` +
                      `└ .autorecordtype on - Enable both\n` +
                      `└ .autorecordtype off - Disable both\n` +
                      `└ .autorecordtype mode all/dms/groups\n` +
                      `└ .autorecordtype duration 5|10|20|30|infinite\n` +
                      `└ .autorecordtype status - Show settings\n` +
                      `└ .autorecordtype include add <numbers>\n` +
                      `└ .autorecordtype include remove <numbers>\n` +
                      `└ .autorecordtype exclude add <numbers>\n` +
                      `└ .autorecordtype exclude remove <numbers>\n` +
                      `└ .autorecordtype includelist / excludelist\n` +
                      `└ .autorecordtype includeclear / excludeclear\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `🔄 *Alternates recording/typing every 5 seconds*\n` +
                      `🎙️ *Starts with RECORDING first*\n` +
                      `🔒 *Auto-disarms if autotyping or autorecord is changed separately*`,
                ...channelInfo
            });
            return;
        }

        const action = args[0].toLowerCase();

        if (action === 'on' || action === 'enable') {
            if (config.enabled) {
                await sock.sendMessage(chatId, {
                    text: `⚠️ *ALREADY ENABLED*\n\n━━━━━━━━━━━━━━━━━━━━\n🎙️⌨️ Auto-Record-Type is already *ON*.\n🎯 Mode: ${getModeText(config.mode)}\n⏱️ Duration: ${config.infinite ? '♾️ Infinite' : config.duration + 's'}\n\n💡 Use .autorecordtype off to disable.`,
                    ...channelInfo
                });
                return;
            }

            const updated = saveAutorecordtypeConfig({ ...config, enabled: true }, uid);
            await sock.sendMessage(chatId, {
                text: `✅ *AUTO-RECORD-TYPE ENABLED*\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `🎯 Mode: ${getModeText(updated.mode)}\n` +
                      `⏱️ Duration: ${updated.infinite ? '♾️ Infinite' : updated.duration + 's'}\n\n` +
                      `✅ Auto-typing: ENABLED & SYNCED\n` +
                      `✅ Auto-record: ENABLED & SYNCED\n` +
                      `🔄 Alternating every 5 seconds\n` +
                      `🎙️ Starting with RECORDING\n\n` +
                      `📌 Active in ${getModeDescription(updated.mode)}`,
                ...channelInfo
            });

            await startAlternatingSession(sock, targetChatId, updated.duration, updated.infinite, message);
        }
        else if (action === 'off' || action === 'disable') {
            const stopped = stopAllAlternatingSessions(true, sock);
            if (!config.enabled && stopped === 0) {
                await sock.sendMessage(chatId, {
                    text: `⚠️ *ALREADY DISABLED*\n\n━━━━━━━━━━━━━━━━━━━━\n🎙️⌨️ Auto-Record-Type is already *OFF*.\n\n💡 Use .autorecordtype on to enable.`,
                    ...channelInfo
                });
                return;
            }

            const updated = saveAutorecordtypeConfig(
                { ...config, enabled: false, infinite: false, duration: DEFAULT_DURATION },
                uid
            );
            await sock.sendMessage(chatId, {
                text: `❌ *AUTO-RECORD-TYPE DISABLED*\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `🛑 Both typing & recording stopped.\n` +
                      `🔄 Stopped ${stopped} active session(s).\n` +
                      `⏱️ Duration reset to ${updated.duration}s.\n\n` +
                      `💡 Use .autorecordtype on to enable.`,
                ...channelInfo
            });
        }
        else if (action === 'mode') {
            if (args.length < 2) {
                await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype mode <all/dms/groups>`, ...channelInfo });
                return;
            }
            const mode = args[1].toLowerCase();
            if (!VALID_MODES.includes(mode)) {
                await sock.sendMessage(chatId, { text: `⚠️ *INVALID MODE*\n\n📖 Available: all, dms, groups`, ...channelInfo });
                return;
            }
            if (config.mode === mode) {
                await sock.sendMessage(chatId, { text: `⚠️ *ALREADY SET*\n\n🎯 Mode is already *${getModeText(mode)}*.`, ...channelInfo });
                return;
            }
            const updated = saveAutorecordtypeConfig({ ...config, mode }, uid);
            await sock.sendMessage(chatId, {
                text: `🎯 *MODE UPDATED*\n\n━━━━━━━━━━━━━━━━━━━━\n└ New mode: ${getModeText(updated.mode)}\n\n📌 Active in ${getModeDescription(updated.mode)}`,
                ...channelInfo
            });
        }
        else if (action === 'duration') {
            if (args.length < 2) {
                await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype duration <5|10|20|30|infinite>`, ...channelInfo });
                return;
            }
            if (args[1].toLowerCase() === 'infinite') {
                if (config.infinite) {
                    await sock.sendMessage(chatId, { text: `⚠️ *ALREADY INFINITE*`, ...channelInfo });
                    return;
                }
                const updated = saveAutorecordtypeConfig({ ...config, infinite: true }, uid);
                await sock.sendMessage(chatId, {
                    text: `♾️ *INFINITE MODE ENABLED*\n\n━━━━━━━━━━━━━━━━━━━━\n📌 Both typing & recording will alternate every 5 seconds indefinitely.\n🎙️ Starting with RECORDING`,
                    ...channelInfo
                });
                if (updated.enabled) {
                    await startAlternatingSession(sock, targetChatId, updated.duration, true, message);
                }
                return;
            }
            const d = parseInt(args[1], 10);
            if (!VALID_DURATIONS.includes(d)) {
                await sock.sendMessage(chatId, { text: `⚠️ *INVALID DURATION*\n\n📌 Choose 5, 10, 20, 30, or 'infinite'.`, ...channelInfo });
                return;
            }
            if (config.duration === d && !config.infinite) {
                await sock.sendMessage(chatId, { text: `⚠️ *ALREADY SET*\n\n⏱️ Duration is already *${d}s*.`, ...channelInfo });
                return;
            }
            stopAllAlternatingSessions(true, sock);
            const updated = saveAutorecordtypeConfig({ ...config, duration: d, infinite: false }, uid);
            await sock.sendMessage(chatId, {
                text: `⏱️ *DURATION UPDATED*\n\n━━━━━━━━━━━━━━━━━━━━\n└ Both typing & recording: ${updated.duration} seconds\n└ Infinite mode: OFF`,
                ...channelInfo
            });
            if (updated.enabled) {
                await startAlternatingSession(sock, targetChatId, updated.duration, false, message);
            }
        }
        else if (action === 'include') {
            const sub = args[1]?.toLowerCase();
            if (sub === 'add') {
                const numbers = cleanNumberArray(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype include add 2347012345678`, ...channelInfo });
                    return;
                }
                const merged = Array.from(new Set([...config.numberList, ...numbers]));
                const updated = saveAutorecordtypeConfig({ ...config, includeMode: true, numberList: merged }, uid);
                await sock.sendMessage(chatId, { text: `✅ *INCLUDE ADDED*\n\n📌 Mode: Include Only\n🔢 Total numbers: ${updated.numberList.length}`, ...channelInfo });
            }
            else if (sub === 'remove') {
                const numbers = cleanNumberArray(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype include remove <numbers>`, ...channelInfo });
                    return;
                }
                const remSet = new Set(numbers);
                const nextList = config.numberList.filter((n) => !remSet.has(n));
                const updated = saveAutorecordtypeConfig({ ...config, includeMode: true, numberList: nextList }, uid);
                await sock.sendMessage(chatId, { text: `✅ *INCLUDE REMOVED*\n\n📌 Total numbers: ${updated.numberList.length}`, ...channelInfo });
            }
            else {
                await sock.sendMessage(chatId, { text: `📋 *INCLUDE MODE*\n\n🔢 Numbers: ${config.numberList.length}`, ...channelInfo });
            }
        }
        else if (action === 'exclude') {
            const sub = args[1]?.toLowerCase();
            if (sub === 'add') {
                const numbers = cleanNumberArray(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype exclude add 2347012345678`, ...channelInfo });
                    return;
                }
                const merged = Array.from(new Set([...config.numberList, ...numbers]));
                const updated = saveAutorecordtypeConfig({ ...config, includeMode: false, numberList: merged }, uid);
                await sock.sendMessage(chatId, { text: `✅ *EXCLUDE ADDED*\n\n📌 Mode: Exclude\n🔢 Total numbers: ${updated.numberList.length}`, ...channelInfo });
            }
            else if (sub === 'remove') {
                const numbers = cleanNumberArray(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sock.sendMessage(chatId, { text: `⚠️ *USAGE:* .autorecordtype exclude remove <numbers>`, ...channelInfo });
                    return;
                }
                const remSet = new Set(numbers);
                const nextList = config.numberList.filter((n) => !remSet.has(n));
                const updated = saveAutorecordtypeConfig({ ...config, includeMode: false, numberList: nextList }, uid);
                await sock.sendMessage(chatId, { text: `✅ *EXCLUDE REMOVED*\n\n📌 Total numbers: ${updated.numberList.length}`, ...channelInfo });
            }
            else {
                await sock.sendMessage(chatId, { text: `📋 *EXCLUDE MODE*\n\n🔢 Numbers: ${config.numberList.length}`, ...channelInfo });
            }
        }
        else if (action === 'includelist') {
            const nums = config.numberList;
            await sock.sendMessage(chatId, {
                text: `📋 *INCLUDE LIST*\n\n🔢 Mode: Include Only\n📊 Total: ${nums.length}\n\n${nums.length ? nums.map((n, i) => `${i + 1}. +${n}`).join('\n') : 'None'}`,
                ...channelInfo
            });
        }
        else if (action === 'excludelist') {
            const nums = config.numberList;
            await sock.sendMessage(chatId, {
                text: `📋 *EXCLUDE LIST*\n\n🔢 Mode: Exclude\n📊 Total: ${nums.length}\n\n${nums.length ? nums.map((n, i) => `${i + 1}. +${n}`).join('\n') : 'None'}`,
                ...channelInfo
            });
        }
        else if (action === 'includeclear') {
            if (config.numberList.length === 0) {
                await sock.sendMessage(chatId, { text: `⚠️ *ALREADY EMPTY*`, ...channelInfo });
                return;
            }
            saveAutorecordtypeConfig({ ...config, numberList: [] }, uid);
            await sock.sendMessage(chatId, { text: `✅ *INCLUDE LIST CLEARED*`, ...channelInfo });
        }
        else if (action === 'excludeclear') {
            if (config.numberList.length === 0) {
                await sock.sendMessage(chatId, { text: `⚠️ *ALREADY EMPTY*`, ...channelInfo });
                return;
            }
            saveAutorecordtypeConfig({ ...config, numberList: [] }, uid);
            await sock.sendMessage(chatId, { text: `✅ *EXCLUDE LIST CLEARED*`, ...channelInfo });
        }
        else if (action === 'status') {
            const filterMode = config.numberList.length > 0 ? (config.includeMode ? '✅ Include Only' : '🚫 Exclude') : '🌍 All Numbers';
            const activeCount = activeRecordTypeSessions.size;
            await sock.sendMessage(chatId, {
                text: `🎙️⌨️ *AUTO-RECORD-TYPE STATUS*\n\n` +
                      `━━━━━━━━━━━━━━━━━━━━\n` +
                      `${config.enabled ? '🟢 ENABLED' : '🔴 DISABLED'}\n` +
                      `🎯 Mode: ${getModeText(config.mode)}\n` +
                      `⏱️ Duration: ${config.infinite ? '♾️ Infinite' : config.duration + 's'}\n` +
                      `♾️ Infinite: ${config.infinite ? 'ON' : 'OFF'}\n` +
                      `🔢 Filter: ${filterMode} (${config.numberList.length})\n` +
                      `🔄 Sessions: ${activeCount}`,
                ...channelInfo
            });
        }
        else {
            await sock.sendMessage(chatId, { text: `⚠️ *INVALID COMMAND*\n\n📖 Use .autorecordtype to see all options.`, ...channelInfo });
        }
    } catch (error) {
        console.error('❌ Error:', error);
    }
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeConfig,
    readAutorecordtypeConfig,
    saveAutorecordtypeConfig,
    syncAutorecordtypeFromSupabaseIfAvailable,
    autorecordtypeCommand,
    isAutorecordtypeEnabled,
    handleAutorecordtypeForMessage,
    handleAutorecordtypeForCommand,
    showAutorecordtypeAfterCommand,
    stopAlternatingSession,
    stopAllAlternatingSessions,
    startAlternatingSession,
};
