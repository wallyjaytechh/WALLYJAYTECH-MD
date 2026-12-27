// telemetry.js
import http from "http";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const USER_ID = process.env.BOT_USER_ID;         // owner's Supabase auth user_id
const SERVER_ID = process.env.PTERO_SERVER_ID;   // Pterodactyl server identifier
const SLOT_NUMBER = Number(process.env.BOT_SLOT_NUMBER || 1);
const TELEMETRY_PORT = Number(process.env.TELEMETRY_PORT || process.env.SERVER_PORT || 3001);
const TELEMETRY_SECRET = process.env.TELEMETRY_SECRET || "";

const supabaseAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

// In-memory state (zero DB calls per message)
const state = {
  // Unflushed deltas for the 30-minute Supabase write
  pendingMessages: 0,
  pendingCommands: 0,
  pendingCommandCounts: {},

  // Live session totals streamed to dashboard
  totalMessages: 0,
  totalCommands: 0,
  commandCounts: {},
  groupCount: 0,
  connectedAt: null,
};

const clients = new Set();
let broadcastScheduled = false;

function buildSnapshot() {
  const topCommands = Object.entries(state.commandCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([command_name, run_count]) => ({ command_name, run_count }));

  return JSON.stringify({
    userId: USER_ID,
    serverId: SERVER_ID,
    slotNumber: SLOT_NUMBER,
    totalMessages: state.totalMessages,
    totalCommands: state.totalCommands,
    groupCount: state.groupCount,
    connectedAt: state.connectedAt,
    topCommands,
  });
}

// Debounced push: sends at most once per second when active, 0 bytes when idle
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

// --- Public hooks to call from your WhatsApp message handler ---

export function trackMessage() {
  state.pendingMessages += 1;
  state.totalMessages += 1;
  scheduleBroadcast();
}

export function trackCommand(commandName) {
  const cmd = String(commandName || "").trim().toLowerCase().replace(/^\./, "");
  if (!cmd) return;
  state.pendingCommands += 1;
  state.totalCommands += 1;
  state.pendingCommandCounts[cmd] = (state.pendingCommandCounts[cmd] || 0) + 1;
  state.commandCounts[cmd] = (state.commandCounts[cmd] || 0) + 1;
  scheduleBroadcast();
}

export function setGroupCount(count) {
  const n = Number(count || 0);
  if (n === state.groupCount) return;
  state.groupCount = n;
  scheduleBroadcast();
}

export function setConnected(isConnected) {
  state.connectedAt = isConnected ? state.connectedAt || new Date().toISOString() : null;
  scheduleBroadcast();
  if (supabaseAdmin && USER_ID && SERVER_ID) {
    supabaseAdmin
      .rpc("update_bot_slot_telemetry", {
        p_user_id: USER_ID,
        p_server_id: SERVER_ID,
        p_slot_number: SLOT_NUMBER,
        p_group_count: state.groupCount,
        p_is_connected: isConnected,
      })
      .catch(() => {});
  }
}

// --- 30-Minute Supabase Flush (Ingress only, returns void = 0 egress) ---

export async function flushToSupabase() {
  if (!supabaseAdmin || !USER_ID) return;
  if (state.pendingMessages === 0 && state.pendingCommands === 0) return;

  const msgDelta = state.pendingMessages;
  const cmdDelta = state.pendingCommands;
  const cmdMap = { ...state.pendingCommandCounts };

  // Reset pending counters before awaiting so concurrent messages aren't lost
  state.pendingMessages = 0;
  state.pendingCommands = 0;
  state.pendingCommandCounts = {};

  try {
    await supabaseAdmin.rpc("flush_bot_telemetry", {
      p_user_id: USER_ID,
      p_messages_delta: msgDelta,
      p_commands_delta: cmdDelta,
      p_command_counts: cmdMap,
    });

    if (SERVER_ID) {
      await supabaseAdmin.rpc("update_bot_slot_telemetry", {
        p_user_id: USER_ID,
        p_server_id: SERVER_ID,
        p_slot_number: SLOT_NUMBER,
        p_group_count: state.groupCount,
        p_is_connected: Boolean(state.connectedAt),
      });
    }
  } catch (err) {
    // Restore deltas on transient error so nothing is lost
    state.pendingMessages += msgDelta;
    state.pendingCommands += cmdDelta;
    for (const [k, v] of Object.entries(cmdMap)) {
      state.pendingCommandCounts[k] = (state.pendingCommandCounts[k] || 0) + v;
    }
    console.error("[telemetry] flush failed:", err?.message || err);
  }
}

// --- Start SSE Server + 30-Min Timer ---

export function startTelemetryServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host}`);
    if (url.pathname !== "/telemetry/stream") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    if (TELEMETRY_SECRET && url.searchParams.get("secret") !== TELEMETRY_SECRET) {
      res.writeHead(401);
      res.end("Unauthorized");
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });

    // Send immediate snapshot on connect
    res.write(`data: ${buildSnapshot()}\n\n`);
    clients.add(res);

    // Keep-alive ping every 25s so proxies don't close the stream
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        clients.delete(res);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(keepAlive);
      clients.delete(res);
    });
  });

  server.listen(TELEMETRY_PORT, "0.0.0.0", () => {
    console.log(`[telemetry] SSE stream listening on port ${TELEMETRY_PORT}`);
  });

  // Flush to Supabase every 30 minutes
  const flushTimer = setInterval(flushToSupabase, 30 * 60 * 1000);
  flushTimer.unref?.();

  // Flush once on clean shutdown
  process.on("SIGTERM", async () => {
    await flushToSupabase();
    process.exit(0);
  });
}
