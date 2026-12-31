// telemetry.js (CommonJS, Zero Extra Dependencies)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  ''
).trim();
const BOT_USER_ID = (process.env.BOT_USER_ID || process.env.USER_ID || '').trim();
const BOT_PHONE = String(
  process.env.BOT_PHONE || process.env.BOT_NUMBER || process.env.PHONE_NUMBER || ''
).replace(/\D/g, '');
const TELEMETRY_PORT = Number(process.env.TELEMETRY_PORT || process.env.SERVER_PORT || 3001);
const TELEMETRY_SECRET = process.env.TELEMETRY_SECRET || '';

// Hub ingest settings (survives container redeploys & IP changes)
const TELEMETRY_HUB_URL = (
  process.env.TELEMETRY_HUB_URL ||
  process.env.TELEMETRY_INGEST_URL ||
  'https://telemetry.wallyjaytech-md.online'
)
  .trim()
  .replace(/\/+$/, '');
const TELEMETRY_HUB_SECRET = (
  process.env.TELEMETRY_HUB_SECRET ||
  process.env.BOT_TELEMETRY_SECRET ||
  TELEMETRY_SECRET ||
  ''
).trim();
const HUB_HEARTBEAT_MS = Number(process.env.TELEMETRY_HEARTBEAT_MS || 5000);

const ROLLING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const GLOBAL_CMD_FILE = path.join(__dirname, 'data', 'global_commands.json');
const SEEN_INGEST_TTL_MS = 10 * 60 * 1000;
const MAX_SEEN_INGEST_IDS = 5000;

const state = {
  pendingMessages: 0,
  pendingCommands: 0,
  pendingCommandCounts: {},
  pendingHubCommandDeltas: {},
  totalMessages: 0,
  totalCommands: 0,
  commandCounts: {},
  dailyGlobalCommands: {}, // { 'YYYY-MM-DD': { cmd: count } }
  primaryUserId: BOT_USER_ID || null,
  primaryBotNumber: BOT_PHONE || null,
  slots: new Map(),
};

const clients = new Set();
const seenIngestIds = new Map();

let broadcastScheduled = false;
let ingestScheduled = false;
let ingestInFlight = false;
let ingestPendingAgain = false;
let serverStarted = false;
let debouncedFlushTimer = null;
let saveGlobalCmdTimer = null;
let heartbeatTimer = null;
let shutdownHooksAttached = false;
let flushingPromise = null;

function normalizePhone(raw) {
  const digits = String(raw || '')
    .split('@')[0]
    .split(':')[0]
    .replace(/\D/g, '');
  return digits.length >= 7 ? digits : '';
}

function cleanCommandName(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^\.+/, '');
}

function dayKeyFromDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function pruneOldGlobalDays(nowMs = Date.now()) {
  const cutoffKey = dayKeyFromDate(new Date(nowMs - (ROLLING_DAYS - 1) * DAY_MS));
  for (const key of Object.keys(state.dailyGlobalCommands)) {
    if (key < cutoffKey) {
      delete state.dailyGlobalCommands[key];
    }
  }
}

function loadGlobalCommandsFromDisk() {
  try {
    if (!fs.existsSync(GLOBAL_CMD_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(GLOBAL_CMD_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return;

    const sourceDays = parsed.days && typeof parsed.days === 'object' ? parsed.days : {};
    for (const [dayKey, cmdMap] of Object.entries(sourceDays)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !cmdMap || typeof cmdMap !== 'object') continue;
      state.dailyGlobalCommands[dayKey] = {};
      for (const [cmdRaw, countRaw] of Object.entries(cmdMap)) {
        const cmd = cleanCommandName(cmdRaw);
        const count = Number(countRaw || 0);
        if (cmd && Number.isFinite(count) && count > 0) {
          state.dailyGlobalCommands[dayKey][cmd] = count;
        }
      }
    }
    pruneOldGlobalDays();
  } catch {}
}

function scheduleSaveGlobalCommands() {
  if (saveGlobalCmdTimer) return;
  saveGlobalCmdTimer = setTimeout(() => {
    saveGlobalCmdTimer = null;
    try {
      pruneOldGlobalDays();
      fs.mkdirSync(path.dirname(GLOBAL_CMD_FILE), { recursive: true });
      fs.writeFileSync(
        GLOBAL_CMD_FILE,
        JSON.stringify({
          windowDays: ROLLING_DAYS,
          days: state.dailyGlobalCommands,
        })
      );
    } catch {}
  }, 2000);
  if (typeof saveGlobalCmdTimer.unref === 'function') saveGlobalCmdTimer.unref();
}

function addGlobalCommandDeltas(deltaMap, tsMs = Date.now()) {
  if (!deltaMap || typeof deltaMap !== 'object') return;
  const dayKey = dayKeyFromDate(new Date(tsMs));
  if (!state.dailyGlobalCommands[dayKey]) {
    state.dailyGlobalCommands[dayKey] = {};
  }

  let changed = false;
  for (const [rawCmd, rawDelta] of Object.entries(deltaMap)) {
    const cmd = cleanCommandName(rawCmd);
    const delta = Number(rawDelta || 0);
    if (!cmd || !Number.isFinite(delta) || delta <= 0) continue;
    state.dailyGlobalCommands[dayKey][cmd] =
      Number(state.dailyGlobalCommands[dayKey][cmd] || 0) + delta;
    changed = true;
  }

  if (changed) {
    pruneOldGlobalDays(tsMs);
    scheduleSaveGlobalCommands();
  }
}

function buildGlobalCommandTotals() {
  pruneOldGlobalDays();
  const totals = {};
  for (const cmdMap of Object.values(state.dailyGlobalCommands)) {
    if (!cmdMap || typeof cmdMap !== 'object') continue;
    for (const [cmd, count] of Object.entries(cmdMap)) {
      const n = Number(count || 0);
      if (n > 0) {
        totals[cmd] = (totals[cmd] || 0) + n;
      }
    }
  }
  return totals;
}

function buildGlobalTopCommands(limit = 4) {
  const totals = buildGlobalCommandTotals();
  const source = Object.keys(totals).length > 0 ? totals : state.commandCounts;

  return Object.entries(source)
    .filter(([cmd, count]) => Boolean(cmd) && Number(count || 0) > 0)
    .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
    .slice(0, limit)
    .map(([command_name, run_count]) => ({
      command_name,
      run_count: Number(run_count || 0),
    }));
}

function pruneSeenIngestIds(now = Date.now()) {
  for (const [id, exp] of seenIngestIds.entries()) {
    if (exp <= now) seenIngestIds.delete(id);
  }
  while (seenIngestIds.size > MAX_SEEN_INGEST_IDS) {
    const oldestKey = seenIngestIds.keys().next().value;
    if (oldestKey === undefined) break;
    seenIngestIds.delete(oldestKey);
  }
}

function isDuplicateIngestBatch(batchId) {
  if (!batchId) return false;
  const now = Date.now();
  pruneSeenIngestIds(now);
  if (seenIngestIds.has(batchId)) return true;
  seenIngestIds.set(batchId, now + SEEN_INGEST_TTL_MS);
  return false;
}

function resolveDefaultServerId() {
  if (process.env.SERVER_ID) return String(process.env.SERVER_ID).trim();
  const fullUuid = String(process.env.P_SERVER_UUID || '').trim();
  if (fullUuid) return fullUuid.split('-')[0];
  for (const s of state.slots.values()) {
    if (s.serverId && s.serverId !== 'default') return s.serverId;
  }
  return 'default';
}

function slotKey(userId, serverId, slotNumber) {
  const uid = String(userId || 'anon').trim().toLowerCase();
  const sid = String(serverId || 'default').trim().toLowerCase();
  const num = Number(slotNumber || 1);
  return `${uid}:${sid}:${num}`;
}

function supabaseHeaders() {
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
  };
}

async function callRpc(fnName, body) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: supabaseHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`RPC ${fnName} failed (${res.status}): ${txt}`);
  }
}

function ensureSlot(meta) {
  const resolvedUserId = meta?.userId || state.primaryUserId || BOT_USER_ID || null;
  const serverId = String(meta?.serverId || resolveDefaultServerId());
  const slotNumber = Number(meta?.slotNumber || 1);
  const key = slotKey(resolvedUserId, serverId, slotNumber);
  const incomingPhone = normalizePhone(
    meta?.botNumber || meta?.phoneNumber || meta?.phone || state.primaryBotNumber || BOT_PHONE
  );

  if (incomingPhone && !state.primaryBotNumber) {
    state.primaryBotNumber = incomingPhone;
  }

  if (!state.slots.has(key)) {
    state.slots.set(key, {
      userId: resolvedUserId,
      botNumber: incomingPhone || null,
      serverId,
      slotNumber,
      tier: String(meta?.tier || process.env.BOT_TIER || 'free').toLowerCase(),
      groupCount: 0,
      messagesCount: 0,
      commandsCount: 0,
      pendingMessages: 0,
      pendingCommands: 0,
      connectedAt: null,
    });
  }

  const slot = state.slots.get(key);
  if (meta?.userId && !slot.userId) slot.userId = meta.userId;
  if (incomingPhone) slot.botNumber = incomingPhone;
  if (meta?.tier) slot.tier = String(meta.tier).toLowerCase();
  if (meta?.connectedAt) {
    slot.connectedAt = meta.connectedAt;
  }
  return slot;
}

function buildSnapshotObject() {
  const topCommands = buildGlobalTopCommands(4);

  const slotList = Array.from(state.slots.values()).map((s) => ({
    userId: s.userId,
    botNumber: s.botNumber || state.primaryBotNumber || BOT_PHONE || null,
    serverId: s.serverId,
    slotNumber: s.slotNumber,
    tier: s.tier,
    groupCount: Number(s.groupCount || 0),
    messagesCount: Number(s.messagesCount || 0),
    commandsCount: Number(s.commandsCount || 0),
    connectedAt: s.connectedAt,
  }));

  const totalGroups = slotList.reduce((sum, s) => sum + (Number(s.groupCount) || 0), 0);
  const slotMessagesSum = slotList.reduce((sum, s) => sum + (Number(s.messagesCount) || 0), 0);
  const slotCommandsSum = slotList.reduce((sum, s) => sum + (Number(s.commandsCount) || 0), 0);

  return {
    userId: state.primaryUserId || BOT_USER_ID || slotList[0]?.userId || null,
    botNumber: state.primaryBotNumber || BOT_PHONE || slotList[0]?.botNumber || null,
    serverId: resolveDefaultServerId(),
    totalMessages: Math.max(state.totalMessages, slotMessagesSum),
    totalCommands: Math.max(state.totalCommands, slotCommandsSum),
    totalGroups,
    slots: slotList,
    topCommands,
    ts: Date.now(),
  };
}

function buildSnapshot() {
  return JSON.stringify(buildSnapshotObject());
}

function buildIngestUrl() {
  if (!TELEMETRY_HUB_URL) return '';
  if (TELEMETRY_HUB_URL.endsWith('/telemetry/ingest')) return TELEMETRY_HUB_URL;
  return `${TELEMETRY_HUB_URL}/telemetry/ingest`;
}

async function pushToHubNow() {
  const ingestUrl = buildIngestUrl();
  if (!ingestUrl || typeof fetch !== 'function') return;

  if (ingestInFlight) {
    ingestPendingAgain = true;
    return;
  }

  ingestInFlight = true;
  try {
    const snap = buildSnapshotObject();
    const commandDeltas = { ...state.pendingHubCommandDeltas };
    state.pendingHubCommandDeltas = {};
    const hasDeltas = Object.keys(commandDeltas).length > 0;
    const batchId = hasDeltas ? crypto.randomUUID() : null;

    const slotsToSend =
      snap.slots.length > 0
        ? snap.slots
        : [
            {
              userId: snap.userId,
              botNumber: snap.botNumber,
              serverId: snap.serverId,
              slotNumber: 1,
              tier: String(process.env.BOT_TIER || 'free').toLowerCase(),
              groupCount: 0,
              messagesCount: snap.totalMessages,
              commandsCount: snap.totalCommands,
              connectedAt: null,
            },
          ];

    const headers = {
      'Content-Type': 'application/json',
      ...(TELEMETRY_HUB_SECRET ? { 'x-telemetry-secret': TELEMETRY_HUB_SECRET } : {}),
    };

    const deltaTargetIdx = slotsToSend.findIndex(
      (slot) => slot.serverId && slot.serverId !== 'default'
    );
    let deltaAcked = !hasDeltas || deltaTargetIdx === -1;

    for (let i = 0; i < slotsToSend.length; i++) {
      const slot = slotsToSend[i];
      if (!slot.serverId || slot.serverId === 'default') continue;

      const attachDeltas = hasDeltas && i === deltaTargetIdx;
      const phone = normalizePhone(slot.botNumber || snap.botNumber || BOT_PHONE) || null;

      const res = await fetch(ingestUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          batchId: attachDeltas ? batchId : null,
          userId: slot.userId || snap.userId,
          botNumber: phone,
          phoneNumber: phone,
          phone,
          serverId: slot.serverId,
          tier: slot.tier,
          slotNumber: slot.slotNumber,
          groupCount: slot.groupCount,
          messagesCount: slot.messagesCount,
          commandsCount: slot.commandsCount,
          connectedAt: slot.connectedAt,
          commandDeltas: attachDeltas ? commandDeltas : {},
          topCommands: snap.topCommands,
        }),
      }).catch(() => null);

      if (res && res.ok && attachDeltas) {
        deltaAcked = true;
      }
    }

    if (!deltaAcked && hasDeltas) {
      for (const [cmd, delta] of Object.entries(commandDeltas)) {
        state.pendingHubCommandDeltas[cmd] =
          Number(state.pendingHubCommandDeltas[cmd] || 0) + Number(delta || 0);
      }
    }
  } finally {
    ingestInFlight = false;
    if (ingestPendingAgain) {
      ingestPendingAgain = false;
      scheduleHubIngest(150);
    }
  }
}

function scheduleHubIngest(delayMs = 250) {
  if (!TELEMETRY_HUB_URL || ingestScheduled) return;
  ingestScheduled = true;
  const timer = setTimeout(() => {
    ingestScheduled = false;
    pushToHubNow().catch(() => {});
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
}

function scheduleSupabaseFlush(delayMs = 5000) {
  if (!SUPABASE_URL || !SUPABASE_KEY) return;
  if (debouncedFlushTimer) clearTimeout(debouncedFlushTimer);
  debouncedFlushTimer = setTimeout(() => {
    debouncedFlushTimer = null;
    flushToSupabase().catch(() => {});
  }, delayMs);
  if (typeof debouncedFlushTimer.unref === 'function') debouncedFlushTimer.unref();
}

function scheduleBroadcast() {
  scheduleHubIngest(250);

  if (broadcastScheduled || clients.size === 0) return;
  broadcastScheduled = true;
  setTimeout(() => {
    broadcastScheduled = false;
    if (clients.size === 0) return;
    const payload = `data: ${buildSnapshot()}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  }, 500);
}

function trackMessage(meta = null) {
  const normalizedMeta = typeof meta === 'string' ? { userId: meta } : meta || {};
  if (normalizedMeta.userId && !state.primaryUserId) {
    state.primaryUserId = normalizedMeta.userId;
  }
  const phone = normalizePhone(
    normalizedMeta.botNumber || normalizedMeta.phoneNumber || normalizedMeta.phone
  );
  if (phone && !state.primaryBotNumber) {
    state.primaryBotNumber = phone;
  }

  state.pendingMessages += 1;
  state.totalMessages += 1;

  const slot = ensureSlot(normalizedMeta);
  slot.messagesCount += 1;
  slot.pendingMessages += 1;
  scheduleBroadcast();
  scheduleSupabaseFlush(5000);
}

function trackCommand(commandName, meta = null) {
  const normalizedMeta = typeof meta === 'string' ? { userId: meta } : meta || {};
  if (normalizedMeta.userId && !state.primaryUserId) {
    state.primaryUserId = normalizedMeta.userId;
  }
  const phone = normalizePhone(
    normalizedMeta.botNumber || normalizedMeta.phoneNumber || normalizedMeta.phone
  );
  if (phone && !state.primaryBotNumber) {
    state.primaryBotNumber = phone;
  }

  const cmd = cleanCommandName(commandName);
  if (!cmd) return;

  state.pendingCommands += 1;
  state.totalCommands += 1;
  state.pendingCommandCounts[cmd] = (state.pendingCommandCounts[cmd] || 0) + 1;
  state.pendingHubCommandDeltas[cmd] = (state.pendingHubCommandDeltas[cmd] || 0) + 1;
  state.commandCounts[cmd] = (state.commandCounts[cmd] || 0) + 1;

  addGlobalCommandDeltas({ [cmd]: 1 });

  const slot = ensureSlot(normalizedMeta);
  slot.commandsCount += 1;
  slot.pendingCommands += 1;
  scheduleBroadcast();
  scheduleSupabaseFlush(5000);
}

function updateSlotTelemetry({
  userId,
  botNumber,
  phoneNumber,
  phone,
  serverId,
  slotNumber,
  tier,
  groupCount,
  isConnected,
  connectedAt,
}) {
  if (userId && !state.primaryUserId) state.primaryUserId = userId;
  const resolvedPhone = normalizePhone(botNumber || phoneNumber || phone);
  if (resolvedPhone) state.primaryBotNumber = resolvedPhone;

  const resolvedServerId = String(serverId || resolveDefaultServerId());
  const slot = ensureSlot({
    userId,
    botNumber: resolvedPhone,
    serverId: resolvedServerId,
    slotNumber,
    tier,
  });

  if (typeof groupCount === 'number') {
    slot.groupCount = Math.max(0, groupCount);
  }
  if (connectedAt) {
    slot.connectedAt = connectedAt;
  } else if (isConnected === true) {
    slot.connectedAt = slot.connectedAt || new Date().toISOString();
  } else if (isConnected === false) {
    slot.connectedAt = null;
  }

  scheduleBroadcast();

  if (SUPABASE_URL && SUPABASE_KEY && slot.userId && slot.serverId && typeof isConnected === 'boolean') {
    callRpc('update_bot_slot_telemetry', {
      p_user_id: slot.userId,
      p_server_id: String(slot.serverId),
      p_slot_number: Number(slot.slotNumber),
      p_group_count: Number(slot.groupCount || 0),
      p_is_connected: isConnected,
      p_messages_delta: 0,
      p_commands_delta: 0,
    }).catch(() => {});
  }
}

async function seedTotalsFromSupabase(userId, opts = {}) {
  const targetId = userId || state.primaryUserId || BOT_USER_ID;
  const forceSync = Boolean(opts && opts.forceSync);
  if (!SUPABASE_URL || !SUPABASE_KEY || !targetId) return;
  try {
    const [settingsRes, slotsRes] = await Promise.all([
      fetch(
        `${SUPABASE_URL}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(targetId)}&select=total_messages_count,total_commands_count&limit=1`,
        { headers: supabaseHeaders() }
      ),
      fetch(
        `${SUPABASE_URL}/rest/v1/bot_slots?user_id=eq.${encodeURIComponent(targetId)}&select=server_id,slot_number,tier,bot_status,group_count,messages_count,commands_count`,
        { headers: supabaseHeaders() }
      ),
    ]);

    if (settingsRes.ok) {
      const rows = await settingsRes.json();
      const row = rows?.[0];
      if (row) {
        const dbMsgs = Number(row.total_messages_count || 0);
        const dbCmds = Number(row.total_commands_count || 0);
        state.totalMessages = forceSync ? dbMsgs : Math.max(state.totalMessages, dbMsgs);
        state.totalCommands = forceSync ? dbCmds : Math.max(state.totalCommands, dbCmds);
      }
    }

    if (slotsRes.ok) {
      const slotRows = await slotsRes.json();
      if (Array.isArray(slotRows)) {
        for (const row of slotRows) {
          if (!row?.server_id || row.server_id === 'pending') continue;
          const slot = ensureSlot({
            userId: targetId,
            serverId: row.server_id,
            slotNumber: Number(row.slot_number || 1),
            tier: row.tier,
          });
          if (typeof row.group_count === 'number') {
            slot.groupCount = forceSync
              ? Math.max(0, Number(row.group_count || 0))
              : Math.max(slot.groupCount, Number(row.group_count || 0));
          }
          const dbSlotMsgs = Number(row.messages_count || 0);
          const dbSlotCmds = Number(row.commands_count || 0);
          slot.messagesCount = forceSync
            ? dbSlotMsgs
            : Math.max(slot.messagesCount, dbSlotMsgs);
          slot.commandsCount = forceSync
            ? dbSlotCmds
            : Math.max(slot.commandsCount, dbSlotCmds);
        }
      }
    }

    scheduleBroadcast();
  } catch {}
}

async function flushToSupabase() {
  if (flushingPromise) return flushingPromise;

  flushingPromise = (async () => {
    const targetId =
      state.primaryUserId || BOT_USER_ID || Array.from(state.slots.values())[0]?.userId;
    if (!SUPABASE_URL || !SUPABASE_KEY || !targetId) return;
    if (state.pendingMessages === 0 && state.pendingCommands === 0) return;

    const msgDelta = state.pendingMessages;
    const cmdDelta = state.pendingCommands;
    const cmdMap = { ...state.pendingCommandCounts };

    const slotSnapshot = Array.from(state.slots.values()).map((s) => ({
      slot: s,
      userId: s.userId || targetId,
      serverId: s.serverId ? String(s.serverId) : '',
      slotNumber: Number(s.slotNumber || 1),
      groupCount: Number(s.groupCount || 0),
      isConnected: Boolean(s.connectedAt),
      msgDelta: Number(s.pendingMessages || 0),
      cmdDelta: Number(s.pendingCommands || 0),
    }));

    state.pendingMessages = 0;
    state.pendingCommands = 0;
    state.pendingCommandCounts = {};
    for (const entry of slotSnapshot) {
      entry.slot.pendingMessages = 0;
      entry.slot.pendingCommands = 0;
    }

    const flushableSlots = slotSnapshot.filter((entry) => entry.userId && entry.serverId);
    const hasDefaultOrInvalidSlot = flushableSlots.some(
      (entry) => entry.serverId === 'default' || entry.serverId === 'pending'
    );
    const canUseAtomicRpc = flushableSlots.length === 1 && !hasDefaultOrInvalidSlot;

    try {
      if (canUseAtomicRpc) {
        const onlySlot = flushableSlots[0];
        await callRpc('flush_bot_telemetry_atomic', {
          p_user_id: onlySlot.userId,
          p_server_id: onlySlot.serverId,
          p_slot_number: onlySlot.slotNumber,
          p_group_count: onlySlot.groupCount,
          p_is_connected: onlySlot.isConnected,
          p_messages_delta: msgDelta,
          p_commands_delta: cmdDelta,
          p_command_counts: cmdMap,
        });
        return;
      }

      await callRpc('flush_bot_telemetry', {
        p_user_id: targetId,
        p_messages_delta: msgDelta,
        p_commands_delta: cmdDelta,
        p_command_counts: cmdMap,
      });

      for (const entry of flushableSlots) {
        await callRpc('update_bot_slot_telemetry', {
          p_user_id: entry.userId,
          p_server_id: entry.serverId,
          p_slot_number: entry.slotNumber,
          p_group_count: entry.groupCount,
          p_is_connected: entry.isConnected,
          p_messages_delta: entry.msgDelta,
          p_commands_delta: entry.cmdDelta,
        });
      }
    } catch (err) {
      state.pendingMessages += msgDelta;
      state.pendingCommands += cmdDelta;
      for (const [k, v] of Object.entries(cmdMap)) {
        state.pendingCommandCounts[k] = (state.pendingCommandCounts[k] || 0) + v;
      }
      for (const entry of slotSnapshot) {
        entry.slot.pendingMessages += entry.msgDelta;
        entry.slot.pendingCommands += entry.cmdDelta;
      }
      process.stderr.write(`[telemetry] flush failed: ${err?.message || err}\n`);
    }
  })().finally(() => {
    flushingPromise = null;
  });

  return flushingPromise;
}

function attachShutdownHooks() {
  if (shutdownHooksAttached) return;
  shutdownHooksAttached = true;

  const onSignal = (sig) => {
    if (debouncedFlushTimer) {
      clearTimeout(debouncedFlushTimer);
      debouncedFlushTimer = null;
    }
    if (saveGlobalCmdTimer) {
      clearTimeout(saveGlobalCmdTimer);
      saveGlobalCmdTimer = null;
      try {
        pruneOldGlobalDays();
        fs.mkdirSync(path.dirname(GLOBAL_CMD_FILE), { recursive: true });
        fs.writeFileSync(
          GLOBAL_CMD_FILE,
          JSON.stringify({
            windowDays: ROLLING_DAYS,
            days: state.dailyGlobalCommands,
          })
        );
      } catch {}
    }
    Promise.race([
      Promise.allSettled([flushToSupabase(), pushToHubNow()]),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]).finally(() => {
      process.stderr.write(`[telemetry] flushed on ${sig}\n`);
    });
  };

  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('SIGINT', () => onSignal('SIGINT'));
}

function startTelemetryServer() {
  if (serverStarted) return;
  serverStarted = true;
  loadGlobalCommandsFromDisk();
  attachShutdownHooks();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname === '/telemetry/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(buildSnapshot());
      return;
    }

    if (url.pathname === '/telemetry/top-commands') {
      const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit') || 4)));
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=15',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(
        JSON.stringify({
          windowDays: ROLLING_DAYS,
          updatedAt: Date.now(),
          topCommands: buildGlobalTopCommands(limit),
        })
      );
      return;
    }

    if (url.pathname === '/telemetry/ingest' && req.method === 'POST') {
      if (TELEMETRY_HUB_SECRET && req.headers['x-telemetry-secret'] !== TELEMETRY_HUB_SECRET) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}');
          if (body.batchId && isDuplicateIngestBatch(body.batchId)) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, deduped: true }));
            return;
          }
          if (body.commandDeltas && typeof body.commandDeltas === 'object') {
            addGlobalCommandDeltas(body.commandDeltas);
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400);
          res.end('Bad Request');
        }
      });
      return;
    }

    if (url.pathname !== '/telemetry/stream') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    if (TELEMETRY_SECRET && url.searchParams.get('secret') !== TELEMETRY_SECRET) {
      res.writeHead(401);
      res.end('Unauthorized');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    res.write(`data: ${buildSnapshot()}\n\n`);
    clients.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        clients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      clients.delete(res);
    });
  });

  server.listen(TELEMETRY_PORT, '0.0.0.0', () => {
    process.stderr.write(`[telemetry] SSE stream listening on port ${TELEMETRY_PORT}\n`);
  });

  scheduleHubIngest(500);

  if (HUB_HEARTBEAT_MS > 0) {
    heartbeatTimer = setInterval(() => {
      pushToHubNow().catch(() => {});
    }, HUB_HEARTBEAT_MS);
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
  }
}

module.exports = {
  startTelemetryServer,
  seedTotalsFromSupabase,
  trackMessage,
  trackCommand,
  updateSlotTelemetry,
  flushToSupabase,
};
