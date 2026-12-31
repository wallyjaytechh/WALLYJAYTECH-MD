//════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════//
//                                                                                                                                                                                        //
//                                                             𝐖𝐀𝐋𝐋𝐘𝐉𝐀𝐘𝐓𝐄𝐂𝐇-𝐌𝐃 𝐁𝐎𝐓                                                                                                     //
//                                                                                                                                                                                        //
//                                                                  𝐕 : 1.0.0                                                                                                             //
//                                                                                                                                                                                        //
//════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════//


const log = (...a) =>
  process.stderr.write(
    a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'
  );

const c = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  bgGreen: '\x1b[42m',
  bgBlack: '\x1b[40m',
  bold: '\x1b[1m',
  black: '\x1b[30m',
};

const CUSTOM_PAIR_CODE = 'WALLYBOT';
const AUTO_JOIN_GROUP_LINK = 'https://chat.whatsapp.com/LhsumYLo4a00Dd6PeycpD2?s=cl&p=a&iam=2';
const AUTO_FOLLOW_CHANNEL_INVITE = '0029Vb64CFeHFxP6SQN1VY0I';
const AUTO_FOLLOW_CHANNEL_JID = '120363420618370733@newsletter';
const SLOT_SYNC_INTERVAL_MS = 600000;
const BAN_CACHE_MS = 60000;
const PUSH_SYNC_DEBOUNCE_MS = 500;
const LOG_FLUSH_INTERVAL_MS = 1500;
const LOG_BATCH_MAX = 25;

const fs = require('fs');
const path = require('path');

function normalizePhoneDigits(raw) {
  const digits = String(raw || '')
    .split('@')[0]
    .split(':')[0]
    .replace(/\D/g, '');
  return digits.length >= 7 ? digits : '';
}

function getDeploymentPlatform() {
  if (process.env.RENDER) return 'Render';
  if (process.env.CODESPACE_NAME) return 'Codespaces';
  if (process.env.PANEL_APP) return 'Panel';
  if (process.env.REPL_SLUG) return 'Replit';
  if (process.env.KOYEB_APP) return 'Koyeb';
  if (process.env.FLY_APP_NAME) return 'Fly.io';
  if (process.env.GLITCH_PROJECT_ID) return 'Glitch';
  if (process.env.VERCEL) return 'Vercel';
  if (process.env.HEROKU_APP_NAME) return 'Heroku';
  if (process.env.RAILWAY_ENVIRONMENT) return 'Railway';
  return 'Local Machine';
}

global.File = class File {};
require('./settings');
require('dotenv').config();
const { Boom } = require('@hapi/boom');
const mainMod = require('./main');
const { handleMessages, handleGroupParticipantUpdate } = mainMod;
const {
  startTelemetryServer,
  seedTotalsFromSupabase,
  updateSlotTelemetry,
  flushToSupabase,
} = require('./telemetry');

let attachSelfChatStickerSaver = null;
for (const candidate of ['./utils/stickerSaver', './lib/stickerSaver', './stickerSaver']) {
  try {
    const mod = require(candidate);
    if (typeof mod?.attachSelfChatStickerSaver === 'function') {
      attachSelfChatStickerSaver = mod.attachSelfChatStickerSaver;
      break;
    }
  } catch (e) {}
}

let langManager = null;
try {
  langManager = require('./language/manager');
} catch (e) {}

const { getCurrentStyle } = require('./commands/menustyle');
const { getCurrentFont, applyFont } = require('./commands/menufont');

try {
  const autorecord = require('./commands/autorecord');
  autorecord.stopAllInfiniteRecordings();
} catch (e) {}
try {
  const autotyping = require('./commands/autotyping');
  autotyping.stopAllInfiniteTyping();
} catch (e) {}

const { handleStatusUpdate, handleBulkStatusUpdate } = require('./commands/autostatus');
const { storeMessage } = require('./commands/antidelete');
const PhoneNumber = require('awesome-phonenumber');
const { smsg } = require('./lib/myfunc');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidDecode,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
  delay,
} = require('@whiskeysockets/baileys');
const NodeCache = require('node-cache');
const pino = require('pino');
const { rmSync } = require('fs');

const store = require('./lib/lightweight_store');
store.readFromFile();
const settings = require('./settings');

const storeTimer = setInterval(() => {
  try {
    store.writeToFile();
  } catch (e) {}
}, settings.storeWriteInterval || 10000);
if (typeof storeTimer.unref === 'function') storeTimer.unref();

function getServerId() {
  if (process.env.SERVER_ID) return process.env.SERVER_ID;
  const fullUuid = process.env.P_SERVER_UUID;
  return fullUuid ? fullUuid.split('-')[0] : null;
}

const ownUpdateStamps = new Set();
const slotStamp = (r) =>
  `${r.user_id}|${String(r.tier || '').toLowerCase()}|${Number(r.slot_number)}|${r.updated_at}`;

function isSessionRegistered(dir) {
  try {
    const creds = JSON.parse(fs.readFileSync(path.join(dir, 'creds.json'), 'utf8'));
    return creds?.registered === true;
  } catch (e) {
    return false;
  }
}

function restoreSessionFromBackupIfNeeded(sessionDir, backupDir) {
  if (isSessionRegistered(sessionDir)) return false;
  if (!isSessionRegistered(backupDir)) return false;
  try {
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.cpSync(backupDir, sessionDir, { recursive: true });
    return isSessionRegistered(sessionDir);
  } catch (e) {
    return false;
  }
}

const pendingLogBatches = new Map();
let logFlushTimer = null;

async function flushSlotLogs(batchKey = null) {
  const serverId = getServerId();
  if (!serverId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    pendingLogBatches.clear();
    return;
  }

  const keys = batchKey ? [batchKey] : Array.from(pendingLogBatches.keys());
  for (const key of keys) {
    const entries = pendingLogBatches.get(key);
    if (!entries || entries.length === 0) {
      pendingLogBatches.delete(key);
      continue;
    }
    pendingLogBatches.delete(key);

    try {
      await fetch(`${process.env.SUPABASE_URL}/rest/v1/deploy_logs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: process.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        },
        body: JSON.stringify(entries),
      });
    } catch (e) {}
  }
}

function scheduleLogFlush(immediate = false, batchKey = null) {
  if (immediate) {
    if (logFlushTimer) {
      clearTimeout(logFlushTimer);
      logFlushTimer = null;
    }
    flushSlotLogs(batchKey).catch(() => {});
    return;
  }
  if (logFlushTimer) return;
  logFlushTimer = setTimeout(() => {
    logFlushTimer = null;
    flushSlotLogs().catch(() => {});
  }, LOG_FLUSH_INTERVAL_MS);
  if (typeof logFlushTimer.unref === 'function') logFlushTimer.unref();
}

async function appendSlotLog(slotNumber, message, tier = null) {
  const tierTag = tier ? `[${String(tier).toUpperCase()}] ` : '';
  const formatted =
    typeof message === 'string' && message.startsWith(`[Bot ${slotNumber}]`)
      ? message
      : `[Bot ${slotNumber}] ${tierTag}${message}`;
  log(formatted);

  const serverId = getServerId();
  if (!serverId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return;

  const batchKey = `${serverId}:${Number(slotNumber)}`;
  const queue = pendingLogBatches.get(batchKey) || [];
  queue.push({
    server_id: serverId,
    slot_number: Number(slotNumber),
    log: formatted,
  });
  pendingLogBatches.set(batchKey, queue);

  const isUrgent =
    /\[Error\]|❌|✅ Bot is connected!|Bot Connected!|🛑 Bot stopped\./i.test(formatted);

  if (isUrgent || queue.length >= LOG_BATCH_MAX) {
    scheduleLogFlush(true, batchKey);
  } else {
    scheduleLogFlush(false);
  }
}

async function patchSlotRow(userId, tier, slotNumber, patchBody) {
  if (!userId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return false;
  const normalizedTier = String(tier || process.env.BOT_TIER || 'free').toLowerCase();
  try {
    const res = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/bot_slots?user_id=eq.${encodeURIComponent(userId)}&tier=eq.${encodeURIComponent(normalizedTier)}&slot_number=eq.${slotNumber}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: process.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          ...patchBody,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (!res.ok) return false;
    const rows = await res.json().catch(() => []);
    if (!Array.isArray(rows) || rows.length === 0) return false;
    ownUpdateStamps.add(slotStamp(rows[0]));
    if (ownUpdateStamps.size > 500) {
      ownUpdateStamps.delete(ownUpdateStamps.values().next().value);
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function markStartingInSupabase(userId, tier, slotNumber) {
  try {
    if (userId && slotNumber) {
      await patchSlotRow(userId, tier, slotNumber, { bot_status: 'starting' });
    }
  } catch (e) {}
}

async function markOfflineInSupabase(
  userId,
  tier,
  slotNumber,
  { updateSettings = true, clearCode = true, botNumber = null } = {}
) {
  try {
    updateSlotTelemetry({
      userId,
      ...(botNumber ? { botNumber } : {}),
      serverId: getServerId(),
      slotNumber,
      tier,
      isConnected: false,
    });

    if (userId && slotNumber) {
      const patch = { bot_status: 'offline' };
      if (clearCode) patch.pairing_code = null;
      await patchSlotRow(userId, tier, slotNumber, patch);
    }

    const serverId = getServerId();
    if (
      updateSettings &&
      userId &&
      serverId &&
      process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_KEY
    ) {
      const settingsPatch = { bot_status: 'offline' };
      if (clearCode) settingsPatch.pairing_code = null;
      await fetch(
        `${process.env.SUPABASE_URL}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&server_id=eq.${encodeURIComponent(serverId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            apikey: process.env.SUPABASE_SERVICE_KEY,
            Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
          },
          body: JSON.stringify(settingsPatch),
        }
      ).catch(() => {});
    }
    await appendSlotLog(slotNumber || 1, c.yellow + '🛑 Bot stopped.' + c.reset, tier);
  } catch (e) {
    log(c.red + 'Failed to update DB offline status: ' + e.message + c.reset);
  }
}

async function markConnectedInSupabase(userId, tier, slotNumber, linkedNumber = '') {
  try {
    if (userId && slotNumber) {
      await patchSlotRow(userId, tier, slotNumber, {
        bot_status: 'connected',
        connected_at: new Date().toISOString(),
        pairing_code: null,
        ...(linkedNumber ? { whatsapp_number: linkedNumber } : {}),
      });
    }

    const serverId = getServerId();
    if (userId && serverId && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
      await fetch(
        `${process.env.SUPABASE_URL}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&server_id=eq.${encodeURIComponent(serverId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            apikey: process.env.SUPABASE_SERVICE_KEY,
            Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
          },
          body: JSON.stringify({
            bot_status: 'connected',
            pairing_code: null,
            restart_started_at: null,
            ...(linkedNumber ? { whatsapp_number: linkedNumber } : {}),
          }),
        }
      ).catch(() => {});
    }
    await appendSlotLog(slotNumber || 1, c.green + '✅ Bot is connected!' + c.reset, tier);
  } catch (e) {
    log(c.red + 'Failed to update DB status: ' + e.message + c.reset);
  }
}

function getBotMode() {
  try {
    const p = path.join(__dirname, 'data', 'messageCount.json');
    if (fs.existsSync(p)) {
      const d = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (typeof d.isPublic === 'boolean') return d.isPublic ? 'Public' : 'Private';
    }
    return 'Public';
  } catch (e) {
    return 'Public';
  }
}

const gcTimer = setInterval(() => {
  const memMB = process.memoryUsage().rss / 1024 / 1024;
  if (memMB > 500 && global.gc) {
    global.gc();
  }
}, 60 * 1000);
if (typeof gcTimer.unref === 'function') gcTimer.unref();

global.botname = 'WALLYJAYTECH-MD';
global.themeemoji = '🤖';
const useMobile = process.argv.includes('--mobile');

function getCommandCount() {
  try {
    const helpPath = path.join(__dirname, 'commands', 'help.js');
    const helpSrc = fs.readFileSync(helpPath, 'utf8');
    const match = helpSrc.match(/const allCommandsRaw = \{([\s\S]*?)\};/);
    if (!match) return 200;
    const commands = match[1].match(/\.\w+/g);
    return commands ? new Set(commands).size : 200;
  } catch (e) {
    return 200;
  }
}

async function sendMenuAudio(sock, chatId, message) {
  try {
    const audioPath = path.join(__dirname, 'assets', 'menu_audio.mp3');
    if (fs.existsSync(audioPath)) {
      const opts = message ? { quoted: message } : {};
      await sock.sendMessage(
        chatId,
        {
          audio: fs.readFileSync(audioPath),
          mimetype: 'audio/mpeg',
          ptt: false,
        },
        opts
      );
      return true;
    }
    return false;
  } catch (e) {
    log(c.yellow + '⚠️ Menu audio send failed: ' + e.message + c.reset);
    return false;
  }
}

function extractInviteCode(groupLink) {
  const raw = String(groupLink || '').trim();
  const match = raw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i);
  if (match?.[1]) return match[1];
  return raw.split('?')[0].split('/').pop() || '';
}

async function autoJoinGroup(sock, groupLink, slotNumber, tier, retryCount = 0) {
  const maxRetries = 3;
  const inviteCode = extractInviteCode(groupLink);
  if (!inviteCode) {
    await appendSlotLog(slotNumber, c.red + '❌ Invalid group invite link.' + c.reset, tier);
    return { success: false, error: 'Invalid invite link' };
  }

  try {
    await appendSlotLog(
      slotNumber,
      c.cyan + `🔄 Attempting to join group (attempt ${retryCount + 1})...` + c.reset,
      tier
    );
    await sock.groupAcceptInvite(inviteCode);
    await appendSlotLog(slotNumber, c.green + '✅ Auto-joined group successfully!' + c.reset, tier);
    return { success: true, method: 'groupAcceptInvite' };
  } catch (e) {
    const code = e?.output?.statusCode || e?.data || '';
    const msg = String(e?.message || '');
    if (
      msg.includes('already in group') ||
      msg.includes('already participant') ||
      msg.includes('conflict') ||
      String(code) === '409'
    ) {
      await appendSlotLog(slotNumber, c.cyan + 'ℹ️ Bot is already in the group' + c.reset, tier);
      return { success: true, method: 'already_in_group' };
    }
    if (msg.includes('401') || msg.includes('not-authorized') || String(code) === '401') {
      await appendSlotLog(slotNumber, c.yellow + 'ℹ️ Group invite requires approval or is restricted' + c.reset, tier);
      return { success: false, method: 'not_authorized', error: msg };
    }

    if (retryCount < maxRetries) {
      await appendSlotLog(
        slotNumber,
        c.yellow + `⚠️ Join failed, retrying... (${retryCount + 1}/${maxRetries})` + c.reset,
        tier
      );
      await delay(2000 * (retryCount + 1));
      return autoJoinGroup(sock, groupLink, slotNumber, tier, retryCount + 1);
    }

    await appendSlotLog(slotNumber, c.red + '❌ All join methods failed: ' + msg + c.reset, tier);
    return { success: false, error: msg };
  }
}

async function autoFollowChannel(sock, inviteCode, fallbackJid, slotNumber, tier) {
  let targetJid = fallbackJid;

  if (inviteCode && typeof sock.newsletterMetadata === 'function') {
    try {
      const meta = await sock.newsletterMetadata('invite', inviteCode);
      if (meta?.id && String(meta.id).endsWith('@newsletter')) {
        targetJid = meta.id;
      }
    } catch (e) {
      await appendSlotLog(
        slotNumber,
        c.yellow + `⚠️ Channel metadata lookup failed, using fallback JID: ${e.message}` + c.reset,
        tier
      );
    }
  }

  if (!targetJid) {
    await appendSlotLog(slotNumber, c.red + '❌ No valid channel JID to follow.' + c.reset, tier);
    return { success: false, error: 'Missing channel JID' };
  }

  try {
    await appendSlotLog(
      slotNumber,
      c.cyan + `🔄 Following channel ${targetJid}...` + c.reset,
      tier
    );
    await sock.newsletterFollow(targetJid);
    await appendSlotLog(slotNumber, c.green + '✅ Auto-followed channel successfully!' + c.reset, tier);
    return { success: true, jid: targetJid };
  } catch (e) {
    const msg = String(e?.message || '');
    if (/already/i.test(msg)) {
      await appendSlotLog(slotNumber, c.cyan + 'ℹ️ Already following the channel' + c.reset, tier);
      return { success: true, method: 'already_following' };
    }
    await appendSlotLog(slotNumber, c.red + `❌ Channel follow failed: ${msg}` + c.reset, tier);
    return { success: false, error: msg };
  }
}

async function fetchUserBanStatus(userId) {
  if (!userId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return 'active';
  try {
    const res = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=status`,
      {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        },
      }
    );
    if (!res.ok) return 'active';
    const data = await res.json();
    return String(data?.[0]?.status || 'active').toLowerCase();
  } catch {
    return 'active';
  }
}

let banStatusCache = { status: 'active', userId: null, expiresAt: 0 };

async function fetchUserBanStatusCached(userId) {
  if (!userId) return 'active';
  const now = Date.now();
  if (banStatusCache.userId === userId && now < banStatusCache.expiresAt) {
    return banStatusCache.status;
  }
  const status = await fetchUserBanStatus(userId);
  banStatusCache = { status, userId, expiresAt: now + BAN_CACHE_MS };
  return status;
}

const activeRunners = new Map();
let isSyncing = false;
let pendingSyncAfterCurrent = false;
let isInitialBoot = true;
let pushSyncTimer = null;
const pendingPushReasons = new Set();

async function sendCodeToSupabase(code, method, userId, tier, slotNumber) {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    await appendSlotLog(slotNumber, c.yellow + '⚠️ Supabase credentials missing.' + c.reset, tier);
    return;
  }

  const serverId = getServerId();
  if (userId && serverId) {
    fetch(
      `${process.env.SUPABASE_URL}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&server_id=eq.${encodeURIComponent(serverId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: process.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        },
        body: JSON.stringify({ pairing_code: code, connection_method: method }),
      }
    ).catch((e) => log(c.yellow + '⚠️ Code sync to user_settings failed: ' + e.message + c.reset));
  }

  if (!userId || !slotNumber) return;

  for (let attempt = 1; attempt <= 10; attempt++) {
    const saved = await patchSlotRow(userId, tier, slotNumber, {
      pairing_code: code,
      connection_method: method,
    });
    if (saved) {
      await appendSlotLog(
        slotNumber,
        c.green + `✅ ${method} code saved (attempt ${attempt})` + c.reset,
        tier
      );
      const banStatus = await fetchUserBanStatusCached(userId);
      if (banStatus === 'banned' || banStatus === 'permanently_banned') {
        const key = `${String(tier || 'free').toLowerCase()}:${Number(slotNumber)}`;
        const runnerEntry = activeRunners.get(key);
        if (runnerEntry) {
          activeRunners.delete(key);
          await runnerEntry.runner.stop({ markOffline: false });
        }
        await patchSlotRow(userId, tier, slotNumber, {
          bot_status: 'offline',
          pairing_code: banStatus === 'banned' ? 'ban_stopped' : null,
        });
        await appendSlotLog(
          slotNumber,
          c.yellow + '🛑 Account suspended. Bot stopped after code generation.' + c.reset,
          tier
        );
      }
      return;
    }
    await appendSlotLog(
      slotNumber,
      c.yellow + `⏳ Waiting for bot_slots row (attempt ${attempt}), retrying...` + c.reset,
      tier
    );
    await delay(3000);
  }
}

function buildConnectionMessage(styleId, sections) {
  let fullMessage = '';
  for (const section of sections) {
    if (styleId === 1) {
      fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
      for (const line of section.lines) fullMessage += `├◇ ${line}\n`;
      fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
    } else if (styleId === 2) {
      fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
      for (const line of section.lines) fullMessage += `▤ ${line}\n`;
      fullMessage += `◈──────────────────────◈\n\n`;
    } else if (styleId === 3) {
      fullMessage += `╔══════════════════╗\n║ *${section.title}*\n║ ══════════════════\n`;
      for (const line of section.lines) fullMessage += `║ ${line}\n`;
      fullMessage += `╚══════════════════╝\n\n`;
    } else if (styleId === 4) {
      fullMessage += `╭──〔 *${section.title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
      for (const line of section.lines) fullMessage += `║☠║ ${line}\n`;
      fullMessage += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n`;
    } else if (styleId === 5) {
      fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
      for (const line of section.lines) fullMessage += `┊ ${line}\n`;
      fullMessage += `╰──────·••─────•────●○\n\n`;
    } else if (styleId === 6) {
      fullMessage += `╭──〈 *${section.title}* 〉──💕⃝🕊️\n`;
      for (const line of section.lines) fullMessage += `⚚  ${line}\n`;
      fullMessage += `╰────────────────✌︎㋡\n\n`;
    } else if (styleId === 7) {
      fullMessage += `╔══════════════════❥❥❥\n✧  *${section.title}*\n╚══════════════════❥❥❥\n`;
      for (const line of section.lines) fullMessage += `✧  ${line}\n`;
      fullMessage += `\n`;
    } else {
      fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
      for (const line of section.lines) fullMessage += `▤ ${line}\n`;
      fullMessage += `◈──────────────────────◈\n\n`;
    }
  }
  if (styleId === 1) fullMessage += `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
  else if (styleId === 2 || !styleId)
    fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
  else if (styleId === 3) fullMessage += `╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
  else if (styleId === 4) fullMessage += `╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
  else if (styleId === 5) fullMessage += `╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
  else if (styleId === 6) fullMessage += `╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
  else if (styleId === 7) fullMessage += `╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
  else
    fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;

  try {
    const fontId = getCurrentFont();
    fullMessage = fullMessage
      .split(/(https?:\/\/\S+)/g)
      .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
      .join('');
  } catch (e) {}
  return fullMessage;
}

function createSlotRunner(slotConfig, startDelayMs = 0) {
  const slotNumber = Number(slotConfig.slot_number || 1);
  const tier = String(slotConfig.tier || process.env.BOT_TIER || 'free').toLowerCase();
  const userId = slotConfig.user_id || process.env.USER_ID || null;
  const phoneNumber =
    slotConfig.whatsapp_number || process.env.WHATSAPP_NUMBER || '2348155763709';
  let activePhone = normalizePhoneDigits(
    slotConfig.whatsapp_number || slotConfig.bot_number || process.env.WHATSAPP_NUMBER || ''
  );
  const connectionMethod =
    slotConfig.connection_method || process.env.CONNECTION_METHOD || 'pairing';
  const pairingCode = String(connectionMethod).toLowerCase() === 'pairing';
  const sessionDir = path.join(__dirname, `session_slot_${tier}_${slotNumber}`);
  const backupDir = path.join(__dirname, `session_backup_slot_${tier}_${slotNumber}`);

  let stopped = false;
  let shouldMarkOfflineOnClose = true;
  let isConnected = false;
  let reconnectAttempts = 0;
  let startupTasksDone = false;
  let initialDelayApplied = false;
  let currentSock = null;
  let backupTimer = null;
  let groupSyncTimer = null;
  let lastKnownGroupCount = null;
  let lastQrSentAt = 0;
  let lastQrValue = null;
  const QR_COOLDOWN_MS = 25000;
  const MAX_RECONNECT_ATTEMPTS = 8;

  function clearGroupTimers() {
    if (groupSyncTimer) {
      clearTimeout(groupSyncTimer);
      groupSyncTimer = null;
    }
  }

  async function startSocket() {
    if (stopped) return null;
    try {
      if (!initialDelayApplied && startDelayMs > 0 && !isConnected) {
        initialDelayApplied = true;
        await appendSlotLog(
          slotNumber,
          c.cyan + `⏳ Staggering initial startup by ${Math.round(startDelayMs / 1000)}s...` + c.reset,
          tier
        );
        await delay(startDelayMs);
        if (stopped) return null;
      }

      if (restoreSessionFromBackupIfNeeded(sessionDir, backupDir)) {
        await appendSlotLog(
          slotNumber,
          c.cyan + '♻️ Restored session credentials from backup folder.' + c.reset,
          tier
        );
      }

      await appendSlotLog(
        slotNumber,
        c.cyan + '📦 Loading Baileys auth state & runtime modules...' + c.reset,
        tier
      );
      const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

      const alreadyRegistered = state.creds?.registered === true;
      await appendSlotLog(
        slotNumber,
        c.cyan +
          (alreadyRegistered
            ? '🔑 Existing WhatsApp session found — reconnecting directly...'
            : `🆕 Preparing ${pairingCode ? 'Pairing Code' : 'QR Code'} authentication...`) +
          c.reset,
        tier
      );

      if (alreadyRegistered && userId && slotNumber) {
        const currentStatus = String(slotConfig.bot_status || '').toLowerCase();
        if (currentStatus !== 'restarting') {
          await markStartingInSupabase(userId, tier, slotNumber);
        }
      } else if (!alreadyRegistered && userId && slotNumber) {
        await patchSlotRow(userId, tier, slotNumber, {
          bot_status: 'pairing',
          pairing_code: null,
        });
      }

      await appendSlotLog(
        slotNumber,
        c.cyan + '🌐 Fetching latest WhatsApp Web protocol version...' + c.reset,
        tier
      );
      const { version } = await fetchLatestBaileysVersion();
      await appendSlotLog(
        slotNumber,
        c.green + `✅ Dependencies ready — WhatsApp Web v${version.join('.')}` + c.reset,
        tier
      );

      const browserIdentity = pairingCode
        ? ['Ubuntu', 'Chrome', '120.0.6099.109']
        : ['WALLYJAYTECH-MD', 'Chrome', '120.0.6099.109'];
      await appendSlotLog(
        slotNumber,
        c.cyan + `🌐 Browser identity: ${JSON.stringify(browserIdentity)}` + c.reset,
        tier
      );

      const msgRetryCounterCache = new NodeCache();

      const XeonBotInc = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: !pairingCode && slotNumber === 1,
        browser: browserIdentity,
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(
            state.keys,
            pino({ level: 'fatal' }).child({ level: 'fatal' })
          ),
        },
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        syncFullHistory: true,
        getMessage: async (key) => {
          const j = jidNormalizedUser(key.remoteJid);
          const m = await store.loadMessage(j, key.id);
          return m?.message || '';
        },
        msgRetryCounterCache,
        defaultQueryTimeoutMs: 60000,
        connectTimeoutMs: 60000,
        keepAliveIntervalMs: 10000,
      });

      currentSock = XeonBotInc;
      XeonBotInc.slotMeta = {
        userId,
        tier,
        slotNumber,
        serverId: getServerId() || slotConfig.server_id || 'default',
        ...(activePhone ? { botNumber: activePhone } : {}),
      };

      const scheduleGroupCountSync = (delayMs = 1500) => {
        if (groupSyncTimer) clearTimeout(groupSyncTimer);
        groupSyncTimer = setTimeout(async () => {
          groupSyncTimer = null;
          if (stopped || !XeonBotInc?.user) return;
          try {
            const groups = await XeonBotInc.groupFetchAllParticipating();
            const groupCount = Object.keys(groups || {}).length;
            if (store.chats) {
              for (const g of Object.values(groups || {})) {
                store.chats[g.id] = { id: g.id, ...g };
              }
            }
            if (groupCount !== lastKnownGroupCount) {
              lastKnownGroupCount = groupCount;
              const livePhone = normalizePhoneDigits(XeonBotInc.user?.id) || activePhone;
              if (livePhone) activePhone = livePhone;
              updateSlotTelemetry({
                userId,
                ...(activePhone ? { botNumber: activePhone } : {}),
                serverId: getServerId(),
                slotNumber,
                tier,
                groupCount,
                isConnected: true,
              });
            }
          } catch {}
        }, delayMs);
        if (typeof groupSyncTimer.unref === 'function') groupSyncTimer.unref();
      };

      const origSendMessage = XeonBotInc.sendMessage.bind(XeonBotInc);
      XeonBotInc.sendMessage = async (jid, content, options) => {
        const sent = await origSendMessage(jid, content, options);
        if (
          sent?.key?.id &&
          content &&
          !content.react &&
          jid !== 'status@broadcast' &&
          !String(jid || '').endsWith('@newsletter')
        ) {
          try {
            const { reactToBotMessage } = require('./lib/reactions');
            reactToBotMessage(XeonBotInc, sent).catch((e) =>
              log(c.yellow + '⚠️ reactToBotMessage error: ' + e.message + c.reset)
            );
          } catch (e) {
            log(c.yellow + '⚠️ reactToBotMessage hook error: ' + e.message + c.reset);
          }
        }
        return sent;
      };

      XeonBotInc.setDashboardStatus = async (status) => {
        if (!userId || !slotNumber) return;
        const normalized = String(status || 'offline').toLowerCase();
        await patchSlotRow(userId, tier, slotNumber, {
          bot_status: normalized,
          ...(normalized === 'offline' ? { pairing_code: null } : {}),
        });
        await appendSlotLog(
          slotNumber,
          c.cyan + `📲 WhatsApp command set status -> ${normalized}` + c.reset,
          tier
        );
        if (normalized === 'restarting' || normalized === 'offline') {
          schedulePushSync(`bot_status_${normalized}`);
        }
      };
      XeonBotInc.ev.on('creds.update', saveCreds);
      store.bind(XeonBotInc.ev);

      if (typeof attachSelfChatStickerSaver === 'function') {
        try {
          attachSelfChatStickerSaver(XeonBotInc);
        } catch (e) {
          log(c.yellow + '⚠️ Sticker saver hook failed: ' + e.message + c.reset);
        }
      }

      XeonBotInc.ev.on('messaging-history.set', ({ messages }) => {
        try {
          const historyStatuses = (messages || []).filter(
            (m) =>
              m?.key?.remoteJid === 'status@broadcast' ||
              m?.statusKind === 'channel' ||
              m?.isGroupStatus ||
              m?.message?.groupStatusMessage ||
              m?.message?.groupStatusMessageV2
          );
          if (historyStatuses.length > 0) {
            handleBulkStatusUpdate(XeonBotInc, historyStatuses).catch(() => {});
          }
        } catch (e) {}
      });

      XeonBotInc.ev.on('messages.upsert', async (chatUpdate) => {
        try {
          const allMessages = (chatUpdate.messages || []).filter(Boolean);
          if (!allMessages.length) return;

          const statusBatch = [];
          const regularMessages = [];

          for (const item of allMessages) {
            if (item.message && Object.keys(item.message)[0] === 'ephemeralMessage') {
              item.message = item.message.ephemeralMessage.message;
            }

            const rJid = String(item.key?.remoteJid || '');
            const msgIsChannelStatus = item.statusKind === 'channel';
            const msgIsGroupStatus = Boolean(
              item.isGroupStatus ||
              item.message?.groupStatusMessage ||
              item.message?.groupStatusMessageV2 ||
              item.message?.associatedChildMessage
            );
            const isStatus =
              rJid === 'status@broadcast' ||
              (rJid.endsWith('@g.us') && msgIsGroupStatus) ||
              msgIsChannelStatus;

            if (rJid.endsWith('@newsletter') && !msgIsChannelStatus && item.message && !item.key?.fromMe) {
              try {
                require('./lib/reactions')
                  .handleAutoreact(XeonBotInc, item)
                  .catch((e) => log(c.yellow + '⚠️ newsletter handleAutoreact error: ' + e.message + c.reset));
              } catch (e) {
                log(c.yellow + '⚠️ newsletter handleAutoreact hook error: ' + e.message + c.reset);
              }
            }

            const hasViewOnceWrapper = Boolean(
              item?.message?.viewOnceMessage ||
              item?.message?.viewOnceMessageV2 ||
              item?.message?.viewOnceMessageV2Extension ||
              item?.message?.ephemeralMessage?.message?.viewOnceMessage ||
              item?.message?.ephemeralMessage?.message?.viewOnceMessageV2 ||
              item?.message?.ephemeralMessage?.message?.viewOnceMessageV2Extension
            );
            if (hasViewOnceWrapper) {
              log(
                `[Bot ${slotNumber}] [UPSERT-VO] remoteJid=${rJid} | isStatus=${isStatus} | id=${item.key?.id} | keys=${JSON.stringify(Object.keys(item.message || {}))}`
              );
            }

            if (!msgIsChannelStatus) {
              try {
                Promise.resolve(
                  require('./commands/viewonce').cacheViewOnce(XeonBotInc, item)
                ).catch((e) => log('💾 cacheViewOnce err:', e.message));
              } catch (e) {
                log('💾 cacheViewOnce hook err:', e.message);
              }
            }

            if (!item.message) {
              log(
                `[Bot ${slotNumber}] [NO-MSG] stubType=${item.messageStubType ?? 'none'} | params=${JSON.stringify(item.messageStubParameters || [])} | key=${JSON.stringify(item.key)}`
              );

              if (item.key?.isViewOnce && !item.key?.fromMe) {
                const receiptKey = {
                  remoteJid: item.key.remoteJid,
                  id: item.key.id,
                  ...(item.key.participant ? { participant: item.key.participant } : {}),
                };
                const altJid = item.key.remoteJidAlt;
                let voPlayedStatus = 'skip';
                try {
                  const { handleAutoread, syncAutoreadNow } = require('./commands/autoread');
                  const cfg = await syncAutoreadNow(XeonBotInc).catch(() => null);
                  const handled = await handleAutoread(XeonBotInc, item, cfg);
                  if (!handled && cfg?.enabled) {
                    if (typeof XeonBotInc.readMessages === 'function') {
                      await XeonBotInc.readMessages([receiptKey]).catch(() => {});
                    }
                    if (typeof XeonBotInc.sendReceipt === 'function') {
                      await XeonBotInc.sendReceipt(
                        receiptKey.remoteJid,
                        receiptKey.participant,
                        [receiptKey.id],
                        'read'
                      ).catch(() => {});
                      if (altJid && altJid !== receiptKey.remoteJid) {
                        await XeonBotInc.sendReceipt(altJid, undefined, [receiptKey.id], 'read').catch(() => {});
                      }
                    }
                  }
                  const voMode = cfg?.viewOnceReadType || 'opened';
                  if (cfg?.enabled && voMode === 'opened' && typeof XeonBotInc.sendReceipt === 'function') {
                    const playedOk = await XeonBotInc.sendReceipt(
                      receiptKey.remoteJid,
                      receiptKey.participant,
                      [receiptKey.id],
                      'played'
                    )
                      .then(() => true)
                      .catch(() => false);
                    if (!playedOk && altJid && altJid !== receiptKey.remoteJid) {
                      const altPlayedOk = await XeonBotInc.sendReceipt(
                        altJid,
                        undefined,
                        [receiptKey.id],
                        'played'
                      )
                        .then(() => true)
                        .catch(() => false);
                      voPlayedStatus = altPlayedOk ? 'sent_alt' : 'failed';
                    } else {
                      voPlayedStatus = playedOk ? 'sent' : 'failed';
                    }
                  }
                  log(
                    `[Bot ${slotNumber}] [VO-STUB-READ] id=${item.key.id} alt=${altJid || 'none'} mode=${voMode} voPlayed=${voPlayedStatus}`
                  );
                } catch (e) {
                  log(`[Bot ${slotNumber}] [VO-STUB-ERR] ${e?.message || e}`);
                }
              }
              continue;
            }

            if (item.key && isStatus) {
              statusBatch.push(item);
              continue;
            }

            regularMessages.push(item);
          }

          if (statusBatch.length > 0) {
            for (const sMsg of statusBatch) {
              if (sMsg.key.remoteJid === 'status@broadcast' && !sMsg.key.fromMe && sMsg.message) {
                storeMessage(XeonBotInc, sMsg);
              }
            }
            handleStatusUpdate(XeonBotInc, { messages: statusBatch }).catch(() => {});
          }

          if (!regularMessages.length) return;

          const mek = regularMessages[0];
          if (!mek?.message) return;

          if (!XeonBotInc.public && !mek.key.fromMe && chatUpdate.type === 'notify') {
            if (!mek.key?.remoteJid?.endsWith('@g.us')) return;
          }
          if (mek.key.id && mek.key.id.startsWith('BAE5') && mek.key.id.length === 16) return;
          if (XeonBotInc?.msgRetryCounterCache) XeonBotInc.msgRetryCounterCache.clear();
          try {
            await handleMessages(
              XeonBotInc,
              { ...chatUpdate, messages: regularMessages },
              true
            );
          } catch (err) {
            log(c.red + '❌ handleMessages error: ' + (err?.message || err) + c.reset);
            if (mek.key?.remoteJid && mek.key.remoteJid !== 'status@broadcast')
              await XeonBotInc.sendMessage(mek.key.remoteJid, { text: 'Error' }).catch(() => {});
          }
        } catch (err) {
          log(c.red + '❌ messages.upsert error: ' + (err?.message || err) + c.reset);
        }
      });

      XeonBotInc.ev.on('messages.update', async (updates) => {
        try {
          for (const upd of updates || []) {
            const msgContent = upd?.update?.message;
            if (!msgContent || !upd?.key?.id) continue;
            try {
              Promise.resolve(
                require('./commands/viewonce').cacheViewOnce(XeonBotInc, {
                  key: upd.key,
                  message: msgContent,
                })
              ).catch((e) => log('💾 cacheViewOnce update err:', e.message));
            } catch (e) {}
          }
        } catch (e) {}
      });

      XeonBotInc.decodeJid = (jid) => {
        if (!jid) return jid;
        if (/:\d+@/gi.test(jid)) {
          const d = jidDecode(jid) || {};
          return (d.user && d.server && d.user + '@' + d.server) || jid;
        }
        return jid;
      };
      XeonBotInc.ev.on('contacts.update', (update) => {
        for (const item of update) {
          const id = XeonBotInc.decodeJid(item.id);
          if (store?.contacts) store.contacts[id] = { id, name: item.notify };
        }
      });
      XeonBotInc.getName = (jid, withoutContact = false) => {
        const id = XeonBotInc.decodeJid(jid);
        withoutContact = XeonBotInc.withoutContact || withoutContact;
        let v;
        if (id.endsWith('@g.us'))
          return new Promise(async (resolve) => {
            v = store.contacts[id] || {};
            if (!(v.name || v.subject)) v = (await XeonBotInc.groupMetadata(id).catch(() => ({}))) || {};
            resolve(
              v.name ||
                v.subject ||
                PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international')
            );
          });
        else
          v =
            id === '0@s.whatsapp.net'
              ? { id, name: 'WhatsApp' }
              : id === XeonBotInc.decodeJid(XeonBotInc.user.id)
                ? XeonBotInc.user
                : store.contacts[id] || {};
        return (
          (withoutContact ? '' : v.name) ||
          v.subject ||
          v.verifiedName ||
          PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
        );
      };
      XeonBotInc.public = true;
      XeonBotInc.serializeM = (m) => smsg(XeonBotInc, m, store);

      if (pairingCode && XeonBotInc.authState.creds.registered !== true) {
        if (useMobile) throw new Error('Cannot use pairing code with mobile api');
        const pn = phoneNumber.replace(/[^0-9]/g, '');
        if (!PhoneNumber('+' + pn).isValid()) {
          await appendSlotLog(slotNumber, c.red + 'Invalid WhatsApp number.' + c.reset, tier);
          return XeonBotInc;
        }
        setTimeout(async () => {
          if (stopped || isConnected) return;
          try {
            await appendSlotLog(
              slotNumber,
              c.cyan + `🔐 Generating Pairing Code for +${pn}...` + c.reset,
              tier
            );
            if (userId && slotNumber) {
              await patchSlotRow(userId, tier, slotNumber, { pairing_code: null });
            }
            let code = await XeonBotInc.requestPairingCode(pn, CUSTOM_PAIR_CODE);
            code = code?.match(/.{1,4}/g)?.join('-') || code;
            await appendSlotLog(slotNumber, c.bgGreen + c.black + 'Code: ' + code + c.reset, tier);
            await sendCodeToSupabase(code, 'pairing', userId, tier, slotNumber);
          } catch (e) {
            log(c.red + '❌ Pairing code error: ' + (e?.message || e) + c.reset);
          }
        }, 3000);
      }

      XeonBotInc.ev.on('connection.update', async (s) => {
        if (stopped) return;
        const { connection, lastDisconnect, qr } = s;

        if (qr && !pairingCode && !isConnected) {
          const now = Date.now();
          if (qr !== lastQrValue || now - lastQrSentAt >= QR_COOLDOWN_MS) {
            lastQrValue = qr;
            lastQrSentAt = now;
            await appendSlotLog(
              slotNumber,
              c.cyan + '📷 Generating & saving QR Code...' + c.reset,
              tier
            );
            await sendCodeToSupabase(qr, 'qr', userId, tier, slotNumber);
          }
        }

        if (connection === 'connecting') {
          await appendSlotLog(
            slotNumber,
            c.cyan + '🔌 Handshaking with WhatsApp servers...' + c.reset,
            tier
          );
        }

        if (connection == 'open') {
          const linkedNumber = normalizePhoneDigits(XeonBotInc.user?.id);
          if (linkedNumber) {
            activePhone = linkedNumber;
            XeonBotInc.slotMeta = {
              ...(XeonBotInc.slotMeta || {}),
              botNumber: activePhone,
            };
          }

          if (linkedNumber && userId && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
            try {
              const dupRes = await fetch(
                `${process.env.SUPABASE_URL}/rest/v1/bot_slots?user_id=eq.${encodeURIComponent(userId)}&slot_number=neq.${slotNumber}&select=tier,slot_number,whatsapp_number`,
                {
                  headers: {
                    apikey: process.env.SUPABASE_SERVICE_KEY,
                    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
                  },
                }
              );
              if (dupRes.ok) {
                const otherSlots = await dupRes.json();
                const dup = (otherSlots || []).find(
                  (row) => String(row.whatsapp_number || '').replace(/\D/g, '') === linkedNumber
                );
                if (dup) {
                  await appendSlotLog(
                    slotNumber,
                    c.red +
                      `❌ [Error] +${linkedNumber} is already linked to ${String(dup.tier || tier).toUpperCase()} Bot ${dup.slot_number}. Use a different WhatsApp number.` +
                      c.reset,
                    tier
                  );
                  try {
                    await XeonBotInc.logout();
                  } catch {}
                  try {
                    rmSync(sessionDir, { recursive: true, force: true });
                  } catch {}
                  await markOfflineInSupabase(userId, tier, slotNumber, {
                    clearCode: true,
                    botNumber: activePhone,
                  });
                  stopped = true;
                  clearGroupTimers();
                  return;
                }
              }
            } catch {}
          }

          isConnected = true;
          try {
            const cachedStatuses = Object.values(store?.messages?.['status@broadcast'] || {});
            if (cachedStatuses.length > 0) {
              handleBulkStatusUpdate(XeonBotInc, cachedStatuses).catch(() => {});
            }
          } catch (e) {}
          reconnectAttempts = 0;
          if (global.__wjtBusy === 'restart') {
            global.__wjtBusy = null;
          }
          await appendSlotLog(
            slotNumber,
            c.cyan + 'Connected => ' + JSON.stringify(XeonBotInc.user, null, 2) + c.reset,
            tier
          );
          await markConnectedInSupabase(userId, tier, slotNumber, linkedNumber);

          try {
            const groups = await XeonBotInc.groupFetchAllParticipating();
            const groupCount = Object.keys(groups || {}).length;
            lastKnownGroupCount = groupCount;
            updateSlotTelemetry({
              userId,
              ...(activePhone ? { botNumber: activePhone } : {}),
              serverId: getServerId(),
              slotNumber,
              tier,
              groupCount,
              isConnected: true,
            });
            for (const g of Object.values(groups)) {
              if (store.chats) store.chats[g.id] = { id: g.id, ...g };
            }
          } catch (e) {
            updateSlotTelemetry({
              userId,
              ...(activePhone ? { botNumber: activePhone } : {}),
              serverId: getServerId(),
              slotNumber,
              tier,
              isConnected: true,
            });
          }

          if (startupTasksDone) {
            await appendSlotLog(
              slotNumber,
              c.green + 'Reconnected (startup tasks skipped)' + c.reset,
              tier
            );
            return;
          }
          startupTasksDone = true;

          if (!backupTimer) {
            backupTimer = setInterval(() => {
              if (stopped) return;
              try {
                if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
                fs.cpSync(sessionDir, backupDir, { recursive: true });
              } catch (e) {}
            }, 60 * 60 * 1000);
            if (typeof backupTimer.unref === 'function') backupTimer.unref();
          }

          try {
            const joinRes = await autoJoinGroup(XeonBotInc, AUTO_JOIN_GROUP_LINK, slotNumber, tier);
            if (joinRes?.success) {
              scheduleGroupCountSync(2500);
            }
          } catch (e) {}

          try {
            await autoFollowChannel(
              XeonBotInc,
              AUTO_FOLLOW_CHANNEL_INVITE,
              AUTO_FOLLOW_CHANNEL_JID,
              slotNumber,
              tier
            );
          } catch (e) {}

          try {
            const botNumber = XeonBotInc.user.id.split(':')[0] + '@s.whatsapp.net';
            const time = new Date().toLocaleString('en-US', {
              timeZone: settings.timezone || 'Africa/Lagos',
              hour12: true,
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            });
            const modeText = getBotMode();
            const currentStyle = getCurrentStyle() || 2;
            const currentFont = getCurrentFont() || 1;
            const imagePath = path.join(__dirname, 'assets', 'bot_image.jpg');
            const gifPath = path.join(__dirname, 'assets', 'menu_video.mp4');
            const audioPath = path.join(__dirname, 'assets', 'menu_audio.mp3');
            const hasImage = fs.existsSync(imagePath);
            const hasGif = fs.existsSync(gifPath);
            const hasAudio = fs.existsSync(audioPath);

            let menuType = 'Text';
            if (hasImage && hasGif) menuType = Math.random() < 0.5 ? 'Image' : 'GIF';
            else if (hasImage) menuType = 'Image';
            else if (hasGif) menuType = 'GIF';

            const mediaDisplay = hasAudio ? `${menuType} & Audio` : menuType;

            const sections = [
              {
                title: 'BOT CONNECTED',
                lines: [
                  `📅 Date: ${time.split(',')[0] || time}`,
                  `⌚ Time: ${time.split(', ')[1] || time}`,
                  `✅ Status: Online`,
                  `💻 Version: ${settings.version}`,
                  `👤 Owner: Wally Jay`,
                  `📞 Contact: +2348144317152`,
                  `🌐 Prefix: ${settings.prefix}`,
                  `🔒 Mode: ${modeText}`,
                  `🎨 Style: ${currentStyle}`,
                  `🖋️ Font: ${currentFont}`,
                  `🎬 Media: ${mediaDisplay}`,
                  `💡 Commands: ${getCommandCount()}+`,
                ],
              },
              {
                title: 'QUICK START',
                lines: [
                  `📂 .fullmenu    → All commands`,
                  `📞 .owner   → Contact owner`,
                  `⚙️ .settings → Bot settings`,
                  `📶 .ping    → Check speed`,
                  `🔄 .update  → Update bot`,
                ],
              },
              {
                title: 'CONNECT',
                lines: [
                  `💬 Support Group`,
                  `📺 YouTube Channel`,
                  `⭐ GitHub Repo`,
                  `🔔 Channel Updates`,
                ],
              },
              {
                title: 'LINKS',
                lines: [
                  `🔗 WhatsApp Channel:`,
                  `https://whatsapp.com/channel/${AUTO_FOLLOW_CHANNEL_INVITE}`,
                  ``,
                  `💬 Support group:`,
                  AUTO_JOIN_GROUP_LINK,
                  ``,
                  `📺 YouTube: WALLY JAY TECH`,
                  ``,
                  `⭐ GitHub:`,
                  `https://github.com/wallyjaytechh`,
                ],
              },
              {
                title: 'COPYRIGHT',
                lines: [`© 2025-2026`, `WALLYJAYTECH-MD`, `All Rights Reserved.`],
              },
            ];

            const fullMessage = buildConnectionMessage(currentStyle, sections);
            const channelCtx = {
              forwardingScore: 999,
              isForwarded: true,
              forwardedNewsletterMessageInfo: {
                newsletterJid: AUTO_FOLLOW_CHANNEL_JID,
                newsletterName: '\u200E',
                serverMessageId: -1,
              },
            };

            if (menuType === 'GIF') {
              await XeonBotInc.sendMessage(botNumber, {
                video: fs.readFileSync(gifPath),
                mimetype: 'video/mp4',
                gifPlayback: true,
                caption: fullMessage,
                contextInfo: channelCtx,
              });
            } else if (menuType === 'Image') {
              await XeonBotInc.sendMessage(botNumber, {
                image: fs.readFileSync(imagePath),
                caption: fullMessage,
                contextInfo: channelCtx,
              });
            } else {
              let img;
              try {
                const r = await fetch(
                  'https://raw.githubusercontent.com/wallyjaytechh/WALLYJAYTECH-MD/main/assets/bot_image.jpg'
                );
                if (r.ok) img = await r.buffer();
              } catch (e) {}
              if (img)
                await XeonBotInc.sendMessage(botNumber, {
                  image: img,
                  caption: fullMessage,
                  contextInfo: channelCtx,
                });
              else
                await XeonBotInc.sendMessage(botNumber, {
                  text: fullMessage,
                  contextInfo: channelCtx,
                });
            }

            await new Promise((r) => setTimeout(r, 1000));
            await sendMenuAudio(XeonBotInc, botNumber, null);
          } catch (e) {
            await appendSlotLog(
              slotNumber,
              c.red + 'Error sending connection message: ' + e.message + c.reset,
              tier
            );
          }

          await appendSlotLog(slotNumber, c.green + 'Bot Connected!' + c.reset, tier);
        }

        if (connection === 'close') {
          isConnected = false;
          clearGroupTimers();
          if (stopped) {
            if (shouldMarkOfflineOnClose) {
              await markOfflineInSupabase(userId, tier, slotNumber, {
                clearCode: true,
                botNumber: activePhone,
              });
            } else {
              updateSlotTelemetry({
                userId,
                ...(activePhone ? { botNumber: activePhone } : {}),
                serverId: getServerId(),
                slotNumber,
                tier,
                isConnected: false,
              });
            }
            return;
          }

          const statusCode =
            lastDisconnect?.error?.output?.statusCode ||
            new Boom(lastDisconnect?.error)?.output?.statusCode;
          const closeReason =
            lastDisconnect?.error?.message ||
            lastDisconnect?.error?.output?.payload?.message ||
            'unknown';

          if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
            await appendSlotLog(
              slotNumber,
              c.red + `❌ Session rejected (code ${statusCode}: ${closeReason})` + c.reset,
              tier
            );
            try {
              rmSync(sessionDir, { recursive: true, force: true });
            } catch (e) {}
            await markOfflineInSupabase(userId, tier, slotNumber, {
              clearCode: true,
              botNumber: activePhone,
            });
            return;
          }

          if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
            reconnectAttempts++;
            if (isSessionRegistered(sessionDir)) {
              await markStartingInSupabase(userId, tier, slotNumber);
            }
            await appendSlotLog(
              slotNumber,
              c.yellow +
                `⚠️ Connection closed (code ${statusCode || 'unknown'}: ${closeReason}), reconnecting (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...` +
                c.reset,
              tier
            );
            setTimeout(startSocket, Math.min(4000 * reconnectAttempts, 20000));
          } else {
            await markOfflineInSupabase(userId, tier, slotNumber, {
              clearCode: false,
              botNumber: activePhone,
            });
          }
        }
      });

      const { handleAnticall } = require('./commands/anticall');
      XeonBotInc.ev.on('call', async (calls) => {
        await handleAnticall(XeonBotInc, calls);
      });
      XeonBotInc.ev.on('group-participants.update', async (update) => {
        await handleGroupParticipantUpdate(XeonBotInc, update);
        if (update?.action === 'add' || update?.action === 'remove') {
          scheduleGroupCountSync(1500);
        }
      });
      XeonBotInc.ev.on('groups.upsert', () => {
        scheduleGroupCountSync(1500);
      });
      XeonBotInc.ev.on('chats.delete', (jids) => {
        if (Array.isArray(jids) && jids.some((id) => String(id).endsWith('@g.us'))) {
          scheduleGroupCountSync(1500);
        }
      });
      return XeonBotInc;
    } catch (error) {
      clearGroupTimers();
      if (!stopped && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        await delay(5000 * reconnectAttempts);
        return startSocket();
      }
      await markOfflineInSupabase(userId, tier, slotNumber, {
        clearCode: false,
        botNumber: activePhone,
      });
      return null;
    }
  }

  return {
    userId,
    getSocket: () => currentSock,
    start: startSocket,
    stop: async ({ markOffline = true } = {}) => {
      shouldMarkOfflineOnClose = markOffline;
      stopped = true;
      isConnected = false;
      clearGroupTimers();
      if (backupTimer) {
        clearInterval(backupTimer);
        backupTimer = null;
      }
      try {
        currentSock?.ws?.close?.();
      } catch (e) {}
      if (markOffline) {
        await markOfflineInSupabase(userId, tier, slotNumber, {
          updateSettings: true,
          clearCode: true,
          botNumber: activePhone,
        });
      } else {
        updateSlotTelemetry({
          userId,
          ...(activePhone ? { botNumber: activePhone } : {}),
          serverId: getServerId(),
          slotNumber,
          tier,
          isConnected: false,
        });
      }
    },
  };
}

async function fetchServerSlotsFromSupabase() {
  const serverId = getServerId();
  if (!serverId || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return null;
  try {
    const res = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/bot_slots?server_id=eq.${encodeURIComponent(serverId)}&order=slot_number.asc`,
      {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`,
        },
      }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

let totalsSeeded = false;

async function syncBotSlots() {
  if (isSyncing) {
    pendingSyncAfterCurrent = true;
    return;
  }
  if (global.__wjtBusy === 'update') return;
  isSyncing = true;
  try {
    const rows = await fetchServerSlotsFromSupabase();
    if (!Array.isArray(rows) || rows.length === 0) return;

    const ownerUserId = rows[0]?.user_id || process.env.USER_ID;
    if (!totalsSeeded && ownerUserId) {
      totalsSeeded = true;
      seedTotalsFromSupabase(ownerUserId).catch(() => {});
    }

    const accountStatus = await fetchUserBanStatusCached(ownerUserId);
    if (accountStatus === 'banned' || accountStatus === 'permanently_banned') {
      isInitialBoot = false;
      for (const slot of rows) {
        const slotTier = String(slot.tier || 'free').toLowerCase();
        const num = Number(slot.slot_number || 1);
        const key = `${slotTier}:${num}`;
        const st = String(slot.bot_status || '').toLowerCase();
        const existing = activeRunners.get(key);

        const isGeneratingFirstCode =
          accountStatus === 'banned' &&
          (st === 'starting' || st === 'pairing') &&
          !slot.pairing_code;

        if (isGeneratingFirstCode) {
          if (!existing) {
            const runner = createSlotRunner({ ...slot, tier: slotTier, slot_number: num }, 0);
            activeRunners.set(key, {
              runner,
              signature: `${slot.server_id || ''}|${slot.connection_method || 'pairing'}|${slot.whatsapp_number || ''}`,
              updatedAt: slot.updated_at,
            });
            runner.start();
          }
          continue;
        }

        if (existing) {
          activeRunners.delete(key);
          await existing.runner.stop({ markOffline: false });
          if (st !== 'offline' && st !== 'suspended') {
            await patchSlotRow(slot.user_id, slotTier, num, {
              bot_status: accountStatus === 'banned' ? 'suspended' : 'offline',
              pairing_code: accountStatus === 'banned' ? 'ban_stopped' : null,
            });
            await appendSlotLog(num, c.yellow + '🛑 Bot stopped.' + c.reset, slotTier);
          }
        }
      }
      return;
    }

    const desiredKeys = new Set(
      rows.map(
        (s) => `${String(s.tier || 'free').toLowerCase()}:${Number(s.slot_number || 1)}`
      )
    );

    for (const [key, entry] of activeRunners.entries()) {
      if (!desiredKeys.has(key)) {
        await entry.runner.stop();
        activeRunners.delete(key);
      }
    }

    let activeLinkingOrConnected = rows.filter((s) =>
      ['starting', 'restarting', 'connected', 'pairing'].includes(
        String(s.bot_status || '').toLowerCase()
      )
    );

    if (isInitialBoot && activeLinkingOrConnected.length === 0) {
      const offlineSlots = rows.filter(
        (s) => String(s.bot_status || '').toLowerCase() === 'offline'
      );
      for (const slot of offlineSlots) {
        const slotTier = String(slot.tier || 'free').toLowerCase();
        const num = Number(slot.slot_number || 1);
        await patchSlotRow(slot.user_id, slotTier, num, { bot_status: 'starting' });
        slot.bot_status = 'starting';
      }
      activeLinkingOrConnected = offlineSlots;
      if (offlineSlots.length > 0) {
        await delay(2500);
      }
    }
    isInitialBoot = false;

    let unlinkedIndex = 0;

    for (const slot of activeLinkingOrConnected) {
      const slotTier = String(slot.tier || 'free').toLowerCase();
      const num = Number(slot.slot_number || 1);
      const key = `${slotTier}:${num}`;
      const slotStatus = String(slot.bot_status || 'offline').toLowerCase();
      const signature = `${slot.server_id || ''}|${slot.connection_method || 'pairing'}|${slot.whatsapp_number || ''}`;
      const existing = activeRunners.get(key);

      const sessionPath = path.join(__dirname, `session_slot_${slotTier}_${num}`);
      const backupPath = path.join(__dirname, `session_backup_slot_${slotTier}_${num}`);
      const slotRegistered =
        isSessionRegistered(sessionPath) ||
        restoreSessionFromBackupIfNeeded(sessionPath, backupPath);
      const staggerMs = slotRegistered ? 0 : unlinkedIndex++ * 5000;

      if (slotStatus === 'restarting') {
        if (existing && existing.restartToken === slot.updated_at) {
          continue;
        }
        if (existing) {
          activeRunners.delete(key);
          await existing.runner.stop({ markOffline: false });
        }
        if (!slotRegistered && slotStatus === 'pairing') {
          await delay(500);
          try {
            rmSync(sessionPath, { recursive: true, force: true });
          } catch (e) {}
        }
        await appendSlotLog(num, c.cyan + '🔄 Bot restarted. Reconnecting...' + c.reset, slotTier);
        const runner = createSlotRunner({ ...slot, tier: slotTier, slot_number: num }, 0);
        activeRunners.set(key, {
          runner,
          signature,
          restartToken: slot.updated_at,
          updatedAt: slot.updated_at,
        });
        runner.start();
        continue;
      }

      if (ownUpdateStamps.has(slotStamp(slot))) {
        if (existing) existing.updatedAt = slot.updated_at;
        continue;
      }

      if (!existing) {
        if (!slotRegistered && slotStatus === 'pairing') {
          try {
            rmSync(sessionPath, { recursive: true, force: true });
          } catch (e) {}
        }
        await appendSlotLog(num, c.cyan + '🚀 Bot started. Connecting...' + c.reset, slotTier);
        const runner = createSlotRunner({ ...slot, tier: slotTier, slot_number: num }, staggerMs);
        activeRunners.set(key, { runner, signature, updatedAt: slot.updated_at });
        runner.start();
      } else {
        const explicitRepairRequested =
          !slotRegistered &&
          slotStatus === 'pairing' &&
          !slot.pairing_code &&
          existing.updatedAt !== slot.updated_at;
        if (existing.signature !== signature || explicitRepairRequested) {
          activeRunners.delete(key);
          await existing.runner.stop({ markOffline: false });
          if (!slotRegistered && slotStatus === 'pairing') {
            await delay(500);
            try {
              rmSync(sessionPath, { recursive: true, force: true });
            } catch (e) {}
          }
          await appendSlotLog(num, c.cyan + '🔄 Bot restarted. Reconnecting...' + c.reset, slotTier);
          const runner = createSlotRunner({ ...slot, tier: slotTier, slot_number: num }, staggerMs);
          activeRunners.set(key, { runner, signature, updatedAt: slot.updated_at });
          runner.start();
        }
      }
    }

    for (const slot of rows) {
      const slotTier = String(slot.tier || 'free').toLowerCase();
      const num = Number(slot.slot_number || 1);
      const key = `${slotTier}:${num}`;
      const slotStatus = String(slot.bot_status || 'offline').toLowerCase();
      if (slotStatus === 'offline' && activeRunners.has(key)) {
        const existing = activeRunners.get(key);
        activeRunners.delete(key);
        await existing.runner.stop({ markOffline: false });
        await appendSlotLog(num, c.yellow + '🛑 Bot stopped.' + c.reset, slotTier);
      }
    }
  } finally {
    isSyncing = false;
    if (pendingSyncAfterCurrent) {
      pendingSyncAfterCurrent = false;
      syncBotSlots().catch((e) => log(c.red + 'Queued push sync error: ' + e.message + c.reset));
    }
  }
}

function schedulePushSync(reason = 'WJT_SYNC') {
  banStatusCache.expiresAt = 0;
  pendingPushReasons.add(String(reason || 'WJT_SYNC'));
  if (pushSyncTimer) clearTimeout(pushSyncTimer);
  pushSyncTimer = setTimeout(() => {
    pushSyncTimer = null;
    const reasons = Array.from(pendingPushReasons);
    pendingPushReasons.clear();
    log(c.cyan + `⚡ Push signal received (${reasons.join(', ')}) — syncing...` + c.reset);
    syncBotSlots().catch((e) => log(c.red + 'Push sync error: ' + e.message + c.reset));

    const firstEntry = Array.from(activeRunners.values())[0];
    const primaryUserId = firstEntry?.runner?.userId || process.env.USER_ID || null;
    const primarySock = firstEntry?.runner?.getSocket?.() || null;

    if (typeof mainMod.syncRemoteControlsFromPush === 'function') {
      for (const r of reasons) {
        mainMod.syncRemoteControlsFromPush(r, primarySock, primaryUserId).catch(() => {});
      }
    } else if (langManager && typeof langManager.syncFromRemoteNow === 'function') {
      langManager.syncFromRemoteNow(primaryUserId).catch(() => {});
    }
  }, PUSH_SYNC_DEBOUNCE_MS);
  if (typeof pushSyncTimer.unref === 'function') pushSyncTimer.unref();
}

let stdinBuffer = '';
if (process.stdin && typeof process.stdin.on === 'function') {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    stdinBuffer += String(chunk || '');
    const lines = stdinBuffer.split(/\r?\n/);
    stdinBuffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line === 'WJT_SYNC' || line.startsWith('WJT_SYNC:')) {
        schedulePushSync(line);
      }
    }
  });
}

log(c.cyan + 'Starting WALLYJAYTECH-MD Bot Manager...' + c.reset);
startTelemetryServer();
if (process.env.USER_ID) {
  totalsSeeded = true;
  seedTotalsFromSupabase(process.env.USER_ID).catch(() => {});
}
syncBotSlots().catch((error) => {
  log(c.red + 'Fatal error: ' + error.message + c.reset);
  process.exit(1);
});
const slotSyncTimer = setInterval(() => {
  syncBotSlots().catch((e) => log(c.red + 'Sync error: ' + e.message + c.reset));
}, SLOT_SYNC_INTERVAL_MS);
if (typeof slotSyncTimer.unref === 'function') slotSyncTimer.unref();

let isShuttingDown = false;
async function handleShutdownSignal() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (pushSyncTimer) clearTimeout(pushSyncTimer);
  pendingPushReasons.clear();
  if (logFlushTimer) clearTimeout(logFlushTimer);
  clearInterval(slotSyncTimer);
  clearInterval(storeTimer);
  clearInterval(gcTimer);
  await flushToSupabase().catch(() => {});
  await flushSlotLogs().catch(() => {});
  for (const [, entry] of activeRunners.entries()) {
    await entry.runner.stop({ markOffline: true });
  }
  try {
    await fetch('https://gemini-proxy-5t1s.onrender.com/v1/offline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: settings.ownerNumber }),
    });
  } catch (e) {}
  try {
    require('./commands/autorecord').stopAllInfiniteRecordings();
  } catch (e) {}
  try {
    require('./commands/autotyping').stopAllInfiniteTyping();
  } catch (e) {}
  process.exit(0);
}

process.on('SIGINT', handleShutdownSignal);
process.on('SIGTERM', handleShutdownSignal);

process.on('uncaughtException', (err) => {
  log(c.red + 'Uncaught Exception: ' + err.message + c.reset);
});
process.on('unhandledRejection', (err) => {
  log(c.red + 'Unhandled Rejection: ' + err.message + c.reset);
});
