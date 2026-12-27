// telemetry.js (CommonJS)
const http = require('http');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const BOT_USER_ID = process.env.BOT_USER_ID || process.env.USER_ID || '';
const TELEMETRY_PORT = Number(process.env.TELEMETRY_PORT || process.env.SERVER_PORT || 3001);
const TELEMETRY_SECRET = process.env.TELEMETRY_SECRET || '';

const supabaseAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

const state = {
  pendingMessages: 0,
  pendingCommands: 0,
  pendingCommandCounts: {},
  totalMessages: 0,
  totalCommands: 0,
  commandCounts: {},
  slots: new Map(), // key: `${serverId}:${slotNumber}` -> { userId, serverId, slotNumber, groupCount, connectedAt }
};

const clients = new Set();
let broadcastScheduled = false;
let serverStarted = false;
let flushTimer = null;

function slotKey(serverId, slotNumber) {
  return `${String(serverId || 'default')}:${Number(slotNumber || 1)}`;
}

function buildSnapshot() {
  const topCommands = Object.entries(state.commandCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([command_name, run_count]) => ({ command_name, run_count }));

  const slotList = Array.from(state.slots.values());
  const totalGroups = slotList.reduce((sum, s) => sum + (Number(s.groupCount) || 0), 0);

  return JSON.stringify({
    userId: BOT_USER_ID || slotList[0]?.userId || null,
    totalMessages: state.totalMessages,
    totalCommands: state.totalCommands,
    totalGroups,
    slots: slotList,
    topCommands,
  });
}

function scheduleBroadcast() {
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
  }, 1000);
}

function trackMessage(userId = null) {
  if (userId && !state.primaryUserId) state.primaryUserId = userId;
  state.pendingMessages += 1;
  state.totalMessages += 1;
  scheduleBroadcast();
}

function trackCommand(commandName, userId = null) {
  if (userId && !state.primaryUserId) state.primaryUserId = userId;
  const cmd = String(commandName || '').trim().toLowerCase().replace(/^\./, '');
  if (!cmd) return;
  state.pendingCommands += 1;
  state.totalCommands += 1;
  state.pendingCommandCounts[cmd] = (state.pendingCommandCounts[cmd] || 0) + 1;
  state.commandCounts[cmd] = (state.commandCounts[cmd] || 0) + 1;
  scheduleBroadcast();
}

function updateSlotTelemetry({ userId, serverId, slotNumber, groupCount, isConnected }) {
  const key = slotKey(serverId, slotNumber);
  const prev = state.slots.get(key) || {
    userId: userId || BOT_USER_ID || null,
    serverId: serverId || null,
    slotNumber: Number(slotNumber || 1),
    groupCount: 0,
    connectedAt: null,
  };

  const next = {
    ...prev,
    userId: userId || prev.userId,
    serverId: serverId || prev.serverId,
    groupCount: typeof groupCount === 'number' ? groupCount : prev.groupCount,
    connectedAt:
      isConnected === true
        ? prev.connectedAt || new Date().toISOString()
        : isConnected === false
          ? null
          : prev.connectedAt,
  };
  state.slots.set(key, next);
  scheduleBroadcast();

  if (supabaseAdmin && next.userId && next.serverId && typeof isConnected === 'boolean') {
    supabaseAdmin
      .rpc('update_bot_slot_telemetry', {
        p_user_id: next.userId,
        p_server_id: String(next.serverId),
        p_slot_number: Number(next.slotNumber),
        p_group_count: next.groupCount,
        p_is_connected: isConnected,
      })
      .then(null, () => {});
  }
}

async function seedTotalsFromSupabase(userId) {
  const targetId = userId || BOT_USER_ID;
  if (!supabaseAdmin || !targetId) return;
  try {
    const { data } = await supabaseAdmin
      .from('user_settings')
      .select('total_messages_count, total_commands_count')
      .eq('user_id', targetId)
      .maybeSingle();
    if (data) {
      state.totalMessages = Math.max(state.totalMessages, Number(data.total_messages_count || 0));
      state.totalCommands = Math.max(state.totalCommands, Number(data.total_commands_count || 0));
    }
  } catch {}
}

async function flushToSupabase() {
  const targetId = BOT_USER_ID || Array.from(state.slots.values())[0]?.userId;
  if (!supabaseAdmin || !targetId) return;
  if (state.pendingMessages === 0 && state.pendingCommands === 0) return;

  const msgDelta = state.pendingMessages;
  const cmdDelta = state.pendingCommands;
  const cmdMap = { ...state.pendingCommandCounts };

  state.pendingMessages = 0;
  state.pendingCommands = 0;
  state.pendingCommandCounts = {};

  try {
    await supabaseAdmin.rpc('flush_bot_telemetry', {
      p_user_id: targetId,
      p_messages_delta: msgDelta,
      p_commands_delta: cmdDelta,
      p_command_counts: cmdMap,
    });

    for (const s of state.slots.values()) {
      if (!s.userId || !s.serverId) continue;
      await supabaseAdmin.rpc('update_bot_slot_telemetry', {
        p_user_id: s.userId,
        p_server_id: String(s.serverId),
        p_slot_number: Number(s.slotNumber),
        p_group_count: Number(s.groupCount || 0),
        p_is_connected: Boolean(s.connectedAt),
      });
    }
  } catch (err) {
    state.pendingMessages += msgDelta;
    state.pendingCommands += cmdDelta;
    for (const [k, v] of Object.entries(cmdMap)) {
      state.pendingCommandCounts[k] = (state.pendingCommandCounts[k] || 0) + v;
    }
    process.stderr.write(`[telemetry] flush failed: ${err?.message || err}\n`);
  }
}

function startTelemetryServer() {
  if (serverStarted) return;
  serverStarted = true;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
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

  flushTimer = setInterval(() => {
    flushToSupabase().catch(() => {});
  }, 30 * 60 * 1000);
  if (typeof flushTimer.unref === 'function') flushTimer.unref();
}

module.exports = {
  startTelemetryServer,
  seedTotalsFromSupabase,
  trackMessage,
  trackCommand,
  updateSlotTelemetry,
  flushToSupabase,
};
