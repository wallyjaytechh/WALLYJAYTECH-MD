"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { supabase } from "../../../lib/supabase";
import { useUser } from "../UserContext";
import { useLocale } from "../../providers";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Rocket,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Terminal,
  KeyRound,
  QrCode,
  Play,
  Square,
  RotateCcw,
  Trash2,
  ChevronLeft,
  Bot,
  Copy,
  Check,
  Info,
  X,
  Clock,
  Zap,
  Crown,
} from "lucide-react";

const DEFAULT_SLOTS = {
  free: { used: 0, max: 30, available: 30 },
  premium: { used: 0, max: 10, available: 10 },
  vip: { used: 0, max: 5, available: 5 },
};

const INFLIGHT_DEPLOY_MS = 150000;
const RESUME_AFTER_MS = 10000;
const POWER_PERSIST_MS = 30000;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function stripAnsiCodes(str) {
  return String(str ?? "").replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
}

function formatTerminalLogLine(rawLine, tr) {
  const clean = stripAnsiCodes(rawLine).trim();
  if (!clean) return "";

  const prefixMatch = clean.match(
    /^(\[Bot\s+\d+\]\s*(?:\[(?:FREE|PREMIUM|VIP)\]\s*)?)([\s\S]*)$/i
  );
  const prefix = prefixMatch ? prefixMatch[1] : "";
  const body = (prefixMatch ? prefixMatch[2] : clean).trim();

  if (body === "Initializing deployment...") {
    return `${prefix}${tr("dep_log_init_deploy", "Initializing deployment...")}`;
  }
  if (body === "Contacting Pterodactyl API...") {
    return `${prefix}${tr("dep_log_contact_ptero", "Contacting Pterodactyl API...")}`;
  }
  if (body === "[System] Server created.") {
    return `${prefix}${tr("dep_log_server_created", "[System] Server created.")}`;
  }
  if (body === "[System] Starting Bot...") {
    return `${prefix}${tr("dep_log_starting_bot", "[System] Starting Bot...")}`;
  }
  if (body === "[System] npm installed successfully.") {
    return `${prefix}${tr("dep_log_npm_installed", "[System] npm installed successfully.")}`;
  }
  if (body === "[System] Server is running.") {
    return `${prefix}${tr("dep_log_server_running", "[System] Server is running.")}`;
  }
  if (body === "[System] Generating Pairing Code...") {
    return `${prefix}${tr("dep_log_gen_pair", "[System] Generating Pairing Code...")}`;
  }
  if (body === "[System] Generating QR Code...") {
    return `${prefix}${tr("dep_log_gen_qr", "[System] Generating QR Code...")}`;
  }

  const sendCmdMatch = body.match(/^\[System\] Sending (\w+) command\.\.\.$/);
  if (sendCmdMatch) {
    return `${prefix}${tr("dep_log_sending_cmd", "[System] Sending {signal} command...").replace(
      "{signal}",
      sendCmdMatch[1]
    )}`;
  }

  const sentCmdMatch = body.match(/^\[System\] (\w+) command sent\.$/);
  if (sentCmdMatch) {
    return `${prefix}${tr("dep_log_cmd_sent", "[System] {signal} command sent.").replace(
      "{signal}",
      sentCmdMatch[1]
    )}`;
  }

  const switchMatch = body.match(/^\[System\] Switching to (.+)\.\.\.$/);
  if (switchMatch) {
    return `${prefix}${tr("dep_log_switching_to", "[System] Switching to {method}...").replace(
      "{method}",
      switchMatch[1]
    )}`;
  }

  if (body.includes("Bot started. Connecting...")) {
    return `${prefix}${tr("dep_log_bot_started_connecting", "🚀 Bot started. Connecting...")}`;
  }
  if (body.includes("Loading Baileys auth state")) {
    return `${prefix}${tr("dep_log_loading_auth", "📦 Loading Baileys auth state & runtime modules...")}`;
  }
  if (body.includes("Preparing Pairing Code authentication")) {
    return `${prefix}${tr("dep_log_preparing_pair", "🆕 Preparing Pairing Code authentication...")}`;
  }
  if (body.includes("Preparing QR Code authentication")) {
    return `${prefix}${tr("dep_log_preparing_qr", "🆕 Preparing QR Code authentication...")}`;
  }
  if (body.includes("Fetching latest WhatsApp Web protocol version")) {
    return `${prefix}${tr("dep_log_fetching_version", "🌐 Fetching latest WhatsApp Web protocol version...")}`;
  }

  const depsReadyMatch = body.match(/Dependencies ready\s*[—-]\s*WhatsApp Web\s*(.+)$/i);
  if (depsReadyMatch) {
    return `${prefix}${tr(
      "dep_log_deps_ready",
      "✅ Dependencies ready — WhatsApp Web {version}"
    ).replace("{version}", depsReadyMatch[1].trim())}`;
  }

  if (body.includes("Handshaking with WhatsApp servers")) {
    return `${prefix}${tr("dep_log_handshaking", "🔌 Handshaking with WhatsApp servers...")}`;
  }

  if (body.includes("Generating & saving QR Code")) {
    return `${prefix}${tr("dep_log_gen_save_qr", "📷 Generating & saving QR Code...")}`;
  }

  const qrSavedMatch = body.match(/qr code saved\s*\(attempt (\d+)\)/i);
  if (qrSavedMatch) {
    return `${prefix}${tr(
      "dep_log_qr_saved",
      "✅ qr code saved (attempt {attempt})"
    ).replace("{attempt}", qrSavedMatch[1])}`;
  }

  const genPairPhoneMatch = body.match(/Generating Pairing Code for (\+?\d+)\.\.\./);
  if (genPairPhoneMatch) {
    return `${prefix}${tr(
      "dep_log_gen_pair_for",
      "🔐 Generating Pairing Code for {phone}..."
    ).replace("{phone}", genPairPhoneMatch[1])}`;
  }

  const pairCodeMatch = body.match(/^Code:\s*(.+)$/i);
  if (pairCodeMatch) {
    return `${prefix}${tr("dep_log_pair_code", "Code: {code}").replace(
      "{code}",
      pairCodeMatch[1].trim()
    )}`;
  }

  const pairSavedMatch = body.match(/pairing code saved\s*\(attempt (\d+)\)/i);
  if (pairSavedMatch) {
    return `${prefix}${tr(
      "dep_log_pair_saved",
      "✅ pairing code saved (attempt {attempt})"
    ).replace("{attempt}", pairSavedMatch[1])}`;
  }

  if (body.includes("Existing WhatsApp session found")) {
    return `${prefix}${tr(
      "dep_log_existing_session",
      "🔑 Existing WhatsApp session found — reconnecting directly..."
    )}`;
  }
  if (body.startsWith("Connected =>")) {
    const rest = body.slice("Connected =>".length);
    return `${prefix}${tr("dep_log_connected_payload", "Connected =>")}${rest}`;
  }
  if (body.includes("Bot is connected!") || body === "Bot Connected!") {
    return `${prefix}${tr("dep_log_bot_connected", "✅ Bot is connected!")}`;
  }

  const joinAttemptMatch = body.match(/Attempting to join group \(attempt (\d+)\)\.\.\./);
  if (joinAttemptMatch) {
    return `${prefix}${tr(
      "dep_log_join_group_attempt",
      "🔄 Attempting to join group (attempt {attempt})..."
    ).replace("{attempt}", joinAttemptMatch[1])}`;
  }

  const joinRetryMatch = body.match(/Join failed, retrying\.\.\.\s*\((\d+\/\d+)\)/);
  if (joinRetryMatch) {
    return `${prefix}${tr(
      "dep_log_join_failed_retry",
      "⚠️ Join failed, retrying... ({attempt})"
    ).replace("{attempt}", joinRetryMatch[1])}`;
  }

  const allJoinFailedMatch = body.match(/All join methods failed:\s*(.+)$/);
  if (allJoinFailedMatch) {
    return `${prefix}${tr(
      "dep_log_all_join_failed",
      "❌ All join methods failed: {reason}"
    ).replace("{reason}", allJoinFailedMatch[1].trim())}`;
  }

  const followChannelMatch = body.match(/Trying to follow channel using:\s*(.+)$/);
  if (followChannelMatch) {
    return `${prefix}${tr(
      "dep_log_follow_channel",
      "🔄 Trying to follow channel using: {method}"
    ).replace("{method}", followChannelMatch[1].trim())}`;
  }

  if (body.includes("Reconnected (startup tasks skipped)")) {
    return `${prefix}${tr("dep_log_reconnected_skip", "Reconnected (startup tasks skipped)")}`;
  }

  const closedMatch = body.match(/Connection closed \(code (\d+)\),\s*reconnecting \((\d+\/\d+)\)\.\.\./);
  if (closedMatch) {
    return `${prefix}${tr(
      "dep_log_conn_closed_reconnecting",
      "⚠️ Connection closed (code {code}), reconnecting ({attempt})..."
    )
      .replace("{code}", closedMatch[1])
      .replace("{attempt}", closedMatch[2])}`;
  }

  return `${prefix}${body}`;
}

function writeInflightDeploy(slotKey, method, payload = null) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    localStorage.setItem(
      `deploy_inflight_${slotKey}`,
      JSON.stringify({
        ts: Date.now(),
        method: method || "pairing",
        payload,
        resumed: false,
      })
    );
  } catch (e) {}
}

function readInflightDeploy(slotKey) {
  if (typeof window === "undefined" || !slotKey) return null;
  try {
    const raw = localStorage.getItem(`deploy_inflight_${slotKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const age = Date.now() - Number(parsed?.ts || 0);
    if (age >= 0 && age < INFLIGHT_DEPLOY_MS) {
      return parsed;
    }
    localStorage.removeItem(`deploy_inflight_${slotKey}`);
    return null;
  } catch (e) {
    return null;
  }
}

function markInflightResumed(slotKey) {
  try {
    const raw = localStorage.getItem(`deploy_inflight_${slotKey}`);
    if (!raw) return;
    localStorage.setItem(
      `deploy_inflight_${slotKey}`,
      JSON.stringify({ ...JSON.parse(raw), resumed: true })
    );
  } catch (e) {}
}

function clearInflightDeploy(slotKey) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    localStorage.removeItem(`deploy_inflight_${slotKey}`);
  } catch (e) {}
}

function writePowerMarker(slotKey, signal) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    localStorage.setItem(
      `deploy_power_${slotKey}`,
      JSON.stringify({ ts: Date.now(), signal })
    );
  } catch (e) {}
}

function readPowerMarker(slotKey) {
  if (typeof window === "undefined" || !slotKey) return null;
  try {
    const raw = localStorage.getItem(`deploy_power_${slotKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const age = Date.now() - Number(parsed?.ts || 0);
    if (age >= 0 && age < POWER_PERSIST_MS) return parsed;
    localStorage.removeItem(`deploy_power_${slotKey}`);
    return null;
  } catch (e) {
    return null;
  }
}

function clearPowerMarker(slotKey) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    localStorage.removeItem(`deploy_power_${slotKey}`);
  } catch (e) {}
}

function writeCachedLogs(slotKey, logs) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    sessionStorage.setItem(
      `deploy_logs_cache_${slotKey}`,
      JSON.stringify(logs.slice(-100))
    );
  } catch (e) {}
}

function readCachedLogs(slotKey) {
  if (typeof window === "undefined" || !slotKey) return [];
  try {
    const raw = sessionStorage.getItem(`deploy_logs_cache_${slotKey}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function clearCachedLogs(slotKey) {
  if (typeof window === "undefined" || !slotKey) return;
  try {
    sessionStorage.removeItem(`deploy_logs_cache_${slotKey}`);
  } catch (e) {}
}

function readSavedConnectionMethod(tier, slotNum) {
  if (typeof window === "undefined") return "pairing";
  try {
    const saved = localStorage.getItem(
      `deploy_connection_method_${tier}_${slotNum}`
    );
    return saved === "qr" ? "qr" : "pairing";
  } catch (e) {
    return "pairing";
  }
}

function writeSavedConnectionMethod(tier, slotNum, method) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      `deploy_connection_method_${tier}_${slotNum}`,
      method === "qr" ? "qr" : "pairing"
    );
  } catch (e) {}
}

export default function DeployPage() {
  const router = useRouter();
  const { settings, setSettings, isLoading: userLoading } = useUser();
  const { tr } = useLocale();

  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [connectionMethod, setConnectionMethod] = useState("pairing");

  const [isDeploying, setIsDeploying] = useState(false);
  const [deployError, setDeployError] = useState("");

  const [serverStatus, setServerStatus] = useState("loading");
  const [terminalLogs, setTerminalLogs] = useState([]);
  const [pairingCode, setPairingCode] = useState(null);
  const [isPowerLoading, setIsPowerLoading] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [showClearLogsModal, setShowClearLogsModal] = useState(false);
  const [isClearingLogs, setIsClearingLogs] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);
  const [startLock, setStartLock] = useState(false);
  const [showTutorialModal, setShowTutorialModal] = useState(false);

  const [botAction, setBotAction] = useState(null);
  const [restartLock, setRestartLock] = useState(false);
  const [deployGrace, setDeployGrace] = useState(false);
  const [hasLinked, setHasLinked] = useState(false);

  const [activeSlot, setActiveSlot] = useState(1);
  const [botSlots, setBotSlots] = useState([]);
  const [pendingDeploy, setPendingDeploy] = useState(null);
  const [slotsLoadedTier, setSlotsLoadedTier] = useState(null);
  const [inflightActive, setInflightActive] = useState(false);

  const [isSwitchingMethod, setIsSwitchingMethod] = useState(false);
  const [showSwitchPhoneModal, setShowSwitchPhoneModal] = useState(false);
  const [switchPhoneInput, setSwitchPhoneInput] = useState("");
  const [switchPhoneError, setSwitchPhoneError] = useState("");

  const [userPlan, setUserPlan] = useState("free");
  const [selectedTier, setSelectedTier] = useState("free");
  const [expiresAt, setExpiresAt] = useState(null);
  const [timeLeft, setTimeLeft] = useState(null);
  const [afkTimeLeft, setAfkTimeLeft] = useState(null);
  const [globalSlots, setGlobalSlots] = useState(null);

  const staleCodeRef = useRef({ key: null, code: null, at: 0 });
  const freshFetchRef = useRef(false);
  const resumingRef = useRef(false);
  const isUnloadingRef = useRef(false);
  const activeTierRef = useRef("free");
  const pausedUntilRef = useRef(0);
  const prevStatusRef = useRef(settings?.status || "active");

  const isTempBanned = settings?.status === "banned";
  const isPermBanned = settings?.status === "permanently_banned";
  const isFrozen = isTempBanned || isPermBanned;

  const requiredDeletePhrase = tr(
    "dep_delete_confirm_phrase",
    "DELETE MY SERVER"
  ).trim();
  const isDeleteConfirmed =
    requiredDeletePhrase.length > 0 &&
    deleteConfirmText === requiredDeletePhrase;

  const pollIfVisible = (fn) => () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    if (Date.now() < pausedUntilRef.current) return;
    fn();
  };

  useEffect(() => {
    const markUnloading = () => {
      isUnloadingRef.current = true;
    };
    window.addEventListener("beforeunload", markUnloading);
    window.addEventListener("pagehide", markUnloading);
    return () => {
      window.removeEventListener("beforeunload", markUnloading);
      window.removeEventListener("pagehide", markUnloading);
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    try {
      const savedTier = localStorage.getItem("deploy_selected_tier");
      const tier =
        savedTier === "free" || savedTier === "premium" || savedTier === "vip"
          ? savedTier
          : "free";
      setSelectedTier(tier);
      activeTierRef.current = tier;

      const savedSlotNum = Number(localStorage.getItem(`deploy_active_slot_${tier}`));
      const slotNum =
        Number.isFinite(savedSlotNum) && savedSlotNum >= 1 ? savedSlotNum : 1;
      setActiveSlot(slotNum);
      setConnectionMethod(readSavedConnectionMethod(tier, slotNum));

      const cachedLogs = readCachedLogs(`${tier}:${slotNum}`);
      if (cachedLogs.length > 0) {
        setTerminalLogs(cachedLogs);
      }

      const inflight = readInflightDeploy(`${tier}:${slotNum}`);
      if (inflight) {
        setInflightActive(true);
        if (inflight.method) setConnectionMethod(inflight.method);
        setServerStatus("starting");
      }

      const cachedSlots = sessionStorage.getItem(`deploy_bot_slots_${tier}`);
      if (cachedSlots) {
        const parsed = JSON.parse(cachedSlots);
        if (Array.isArray(parsed)) {
          setBotSlots(
            inflight
              ? parsed.filter((r) => Number(r.slot_number) !== slotNum)
              : parsed
          );
          setSlotsLoadedTier(tier);
        }
      }

      const cachedGlobal = sessionStorage.getItem("deploy_global_slots");
      if (cachedGlobal) setGlobalSlots(JSON.parse(cachedGlobal));
    } catch (e) {}
  }, []);

  const activeDisplayTier = selectedTier;
  activeTierRef.current = activeDisplayTier;

  const activeSlotKey = `${activeDisplayTier}:${Number(activeSlot)}`;

  useEffect(() => {
    if (terminalLogs.length > 0) {
      writeCachedLogs(activeSlotKey, terminalLogs);
    }
  }, [terminalLogs, activeSlotKey]);

  useEffect(() => {
    const inflight = readInflightDeploy(activeSlotKey);
    if (!inflight) return;
    setInflightActive(true);
    if (inflight.method) setConnectionMethod(inflight.method);
    const t = setTimeout(() => {
      if (!readInflightDeploy(activeSlotKey)) setInflightActive(false);
    }, Math.max(0, INFLIGHT_DEPLOY_MS - (Date.now() - inflight.ts)) + 50);
    return () => clearTimeout(t);
  }, [activeSlotKey]);

  const selectSlot = (num) => {
    setActiveSlot(num);
    setDeployError("");
    setPairingCode(null);
    setBotAction(null);
    setRestartLock(false);
    restartLockRef.current = false;
    setStartLock(false);
    setDeployGrace(false);
    restartClickedAt.current = 0;
    stopClickedAt.current = 0;
    const targetSlot = botSlots.find((s) => Number(s.slot_number) === num);
    if (String(targetSlot?.bot_status || "").toLowerCase() === "connected") {
      setServerStatus("running");
    }
    setInflightActive(Boolean(readInflightDeploy(`${activeDisplayTier}:${num}`)));
    setConnectionMethod(readSavedConnectionMethod(activeDisplayTier, num));
    setTerminalLogs(readCachedLogs(`${activeDisplayTier}:${num}`));
    try {
      localStorage.setItem(`deploy_active_slot_${activeDisplayTier}`, String(num));
    } catch (e) {}
  };

  const selectConnectionMethod = (
    method,
    tierOverride = activeDisplayTier,
    slotOverride = activeSlot
  ) => {
    const next = method === "qr" ? "qr" : "pairing";
    setConnectionMethod(next);
    writeSavedConnectionMethod(tierOverride, slotOverride, next);
  };

  const handleSelectTier = (tier) => {
    freshFetchRef.current = false;
    setSelectedTier(tier);
    activeTierRef.current = tier;
    const savedSlotNum =
      typeof window !== "undefined"
        ? Number(localStorage.getItem(`deploy_active_slot_${tier}`))
        : 1;
    const nextSlot =
      Number.isFinite(savedSlotNum) && savedSlotNum >= 1 ? savedSlotNum : 1;
    setActiveSlot(nextSlot);
    setConnectionMethod(readSavedConnectionMethod(tier, nextSlot));
    setDeployError("");
    setPairingCode(null);
    setBotAction(null);
    setRestartLock(false);
    restartLockRef.current = false;
    setStartLock(false);
    setDeployGrace(false);
    restartClickedAt.current = 0;
    stopClickedAt.current = 0;
    setServerStatus("loading");
    setTerminalLogs(readCachedLogs(`${tier}:${nextSlot}`));
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("deploy_selected_tier", tier);
        const inflight = readInflightDeploy(`${tier}:${nextSlot}`);
        setInflightActive(Boolean(inflight));
        const cachedSlots = sessionStorage.getItem(`deploy_bot_slots_${tier}`);
        if (cachedSlots) {
          const parsed = JSON.parse(cachedSlots);
          if (Array.isArray(parsed)) {
            setBotSlots(
              inflight
                ? parsed.filter((r) => Number(r.slot_number) !== nextSlot)
                : parsed
            );
            setSlotsLoadedTier(tier);
          } else {
            setBotSlots([]);
            setSlotsLoadedTier(null);
          }
        } else {
          setBotSlots([]);
          setSlotsLoadedTier(null);
        }
      } catch (e) {
        setBotSlots([]);
        setSlotsLoadedTier(null);
      }
    }
  };

  const activeSlotRecord =
    botSlots.find(
      (s) =>
        Number(s.slot_number) === Number(activeSlot) &&
        String(s.tier || "free").toLowerCase() === activeDisplayTier
    ) || null;

  const rawServerId = activeSlotRecord?.server_id || null;
  const isReservedPending = rawServerId === "pending";

  useEffect(() => {
    if (!freshFetchRef.current || !activeSlotRecord || isReservedPending) return;
    const inflight = readInflightDeploy(activeSlotKey);
    if (!inflight) return;
    const upd = Date.parse(
      activeSlotRecord.updated_at || activeSlotRecord.created_at || ""
    );
    if (upd >= inflight.ts - 2000) {
      clearInflightDeploy(activeSlotKey);
      setInflightActive(false);
    }
  }, [activeSlotRecord, isReservedPending, activeSlotKey]);

  const hasPersistedInflight =
    typeof window !== "undefined" && Boolean(readInflightDeploy(activeSlotKey));

  const isPendingThisSlot =
    inflightActive ||
    hasPersistedInflight ||
    isReservedPending ||
    (pendingDeploy?.tier === activeDisplayTier &&
      Number(pendingDeploy?.slot) === Number(activeSlot));

  const effectiveServerId =
    rawServerId && !isReservedPending ? rawServerId : null;

  const activePowerMarker =
    typeof window !== "undefined" ? readPowerMarker(activeSlotKey) : null;

  const rowStatusLower = String(activeSlotRecord?.bot_status || "").toLowerCase();

  const isLinkedPersisted = Boolean(
    rowStatusLower !== "pairing" &&
      (hasLinked ||
        rowStatusLower === "connected" ||
        (typeof window !== "undefined" &&
          effectiveServerId &&
          localStorage.getItem(`bot_linked_${effectiveServerId}_${activeSlot}`) === "true"))
  );

  const effectiveBotStatus = isTempBanned
    ? "offline"
    : rowStatusLower === "connected" && (!activePowerMarker || activePowerMarker.signal !== "stop")
      ? "connected"
      : activePowerMarker?.signal === "stop"
        ? "offline"
        : activePowerMarker?.signal === "restart" && isLinkedPersisted
          ? "restarting"
          : activePowerMarker
            ? "starting"
            : String(
                activeSlotRecord?.bot_status ||
                  (isPendingThisSlot ? "starting" : "offline")
              ).toLowerCase();

  const rawPairingCode =
    activeSlotRecord?.pairing_code === "ban_stopped"
      ? null
      : activeSlotRecord?.pairing_code;

  const effectivePairingCode =
    isFrozen ||
    effectiveBotStatus === "offline" ||
    effectiveBotStatus === "suspended" ||
    effectiveBotStatus === "connected" ||
    botAction === "restarting" ||
    botAction === "stopping" ||
    restartLock ||
    startLock
      ? null
      : pairingCode ?? (isPendingThisSlot ? null : rawPairingCode) ?? null;

  const effectiveConnectionMethod =
    activeSlotRecord?.connection_method || connectionMethod || "pairing";

  const slotsReady =
    isDeploying ||
    isPendingThisSlot ||
    (!userLoading && Boolean(settings) && slotsLoadedTier === activeDisplayTier);

  const botStatusRef = useRef(effectiveBotStatus);
  const pairingCodeRef = useRef(effectivePairingCode);
  const restartLockRef = useRef(false);
  const restartClickedAt = useRef(0);
  const stopClickedAt = useRef(0);
  const serverStatusRef = useRef("loading");
  const deployingRef = useRef(false);
  const lastLoggedStatusRef = useRef(null);

  useEffect(() => {
    botStatusRef.current = effectiveBotStatus;
  }, [effectiveBotStatus]);
  useEffect(() => {
    pairingCodeRef.current = effectivePairingCode;
  }, [effectivePairingCode]);
  useEffect(() => {
    restartLockRef.current = restartLock;
  }, [restartLock]);
  useEffect(() => {
    serverStatusRef.current = serverStatus;
  }, [serverStatus]);

  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    const currStatus = settings?.status || "active";
    prevStatusRef.current = currStatus;

    if (prevStatus === "banned" && currStatus === "active") {
      stopClickedAt.current = 0;
      clearPowerMarker(activeSlotKey);
      if (effectiveServerId && rowStatusLower === "restarting") {
        restartClickedAt.current = Date.now();
        setServerStatus("starting");
        setBotAction(isLinkedPersisted ? "restarting" : null);
        setRestartLock(isLinkedPersisted);
        restartLockRef.current = isLinkedPersisted;
        const t = setTimeout(() => checkServerStatus(effectiveServerId), 2000);
        return () => clearTimeout(t);
      }
    }
  }, [settings?.status, activeSlotKey, effectiveServerId, isLinkedPersisted, rowStatusLower]);

  useEffect(() => {
    if (!effectiveServerId) {
      setHasLinked(false);
      return;
    }
    const linkedKey = `bot_linked_${effectiveServerId}_${activeSlot}`;
    if (rowStatusLower === "pairing") {
      setHasLinked(false);
      if (typeof window !== "undefined") {
        localStorage.removeItem(linkedKey);
      }
      return;
    }
    if (effectiveBotStatus === "connected") {
      setHasLinked(true);
      if (typeof window !== "undefined") {
        localStorage.setItem(linkedKey, "true");
      }
    } else if (
      typeof window !== "undefined" &&
      localStorage.getItem(linkedKey) === "true"
    ) {
      setHasLinked(true);
    } else {
      setHasLinked(false);
    }
  }, [effectiveServerId, activeSlot, effectiveBotStatus, rowStatusLower]);

  const isValidPairingCode =
    Boolean(effectivePairingCode) &&
    String(effectivePairingCode).length <= 12 &&
    !String(effectivePairingCode).includes("http");

  const resolveExpiry = (data) => {
    if (!data) return null;
    if (data.expires_at) return data.expires_at;
    if (data.last_deployed_at) {
      const plan = (data.plan_type || "free").toLowerCase();
      const durationMs =
        plan === "free" ? 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
      return new Date(
        new Date(data.last_deployed_at).getTime() + durationMs
      ).toISOString();
    }
    return null;
  };

  const pushLog = async (msg, slotNum = activeSlot) => {
    const tagged = msg.startsWith(`[Bot ${slotNum}]`)
      ? msg
      : `[Bot ${slotNum}] ${msg}`;
    setTerminalLogs((prev) => {
      if (
        prev.some(
          (item) =>
            item.log === tagged && Number(item.slot_number || 1) === slotNum
        )
      ) {
        return prev;
      }
      return [...prev, { log: tagged, slot_number: slotNum }];
    });

    if (!effectiveServerId || deployingRef.current) return;
    try {
      await supabase.from("deploy_logs").insert({
        server_id: effectiveServerId,
        slot_number: slotNum,
        log: tagged,
      });
    } catch (e) {}
  };

  const safeParse = async (res) => {
    try {
      const text = await res.text();
      if (!text) {
        return res.ok
          ? { success: true }
          : {
              success: false,
              error: `Empty response from server (HTTP ${res.status})`,
            };
      }
      return JSON.parse(text);
    } catch (e) {
      return {
        success: false,
        error: `Invalid JSON response from server (HTTP ${res.status})`,
      };
    }
  };

  const fetchGlobalSlots = async () => {
    if (Date.now() < pausedUntilRef.current) return;
    try {
      const res = await fetch("/api/slots", { cache: "no-store" });
      if (res.status === 429 || res.status === 403) {
        pausedUntilRef.current = Date.now() + 60000;
        return;
      }
      const data = await safeParse(res);
      if (data.success && data.slots) {
        setGlobalSlots(data.slots);
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem(
              "deploy_global_slots",
              JSON.stringify(data.slots)
            );
          } catch (e) {}
        }
      }
    } catch (e) {}
  };

  useEffect(() => {
    fetchGlobalSlots();
    const interval = setInterval(pollIfVisible(fetchGlobalSlots), 60000);
    return () => clearInterval(interval);
  }, []);

  const authFetch = async (url, method, body) => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify(body),
    });
  };

  const loadSettings = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase
      .from("user_settings")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    return data;
  };

  const resumeInflightDeploy = async (tierKey, rows) => {
    if (resumingRef.current || deployingRef.current || isFrozen) return;
    const slotNum = Number(activeSlot);
    const key = `${tierKey}:${slotNum}`;
    const inflight = readInflightDeploy(key);
    if (!inflight || inflight.resumed || !inflight.payload) return;
    if (Date.now() - inflight.ts < RESUME_AFTER_MS) return;

    const row = rows.find((r) => Number(r.slot_number) === slotNum);
    const ts = Date.parse(row?.updated_at || row?.created_at || "");
    const rowAge = Number.isFinite(ts) ? Date.now() - ts : Infinity;
    const stuck = !row || (row.server_id === "pending" && rowAge > 45000);
    if (!stuck) return;

    resumingRef.current = true;
    markInflightResumed(key);
    try {
      const res = await authFetch("/api/deploy", "POST", inflight.payload);
      const result = await safeParse(res);
      if (!result.success) throw new Error(result.error || tr("dep_err_deploy_failed", "Deployment failed"));
      await fetchBotSlots(tierKey);
      await fetchGlobalSlots();
    } catch (err) {
      if (isUnloadingRef.current) return;
      clearInflightDeploy(key);
      setInflightActive(false);
      setPendingDeploy(null);
      setDeployError(err.message);
    } finally {
      resumingRef.current = false;
    }
  };

  const scrubStale = (row, tierKey) => {
    const s = staleCodeRef.current;
    if (!s.code || s.key !== `${tierKey}:${Number(row.slot_number)}`) return row;
    if (Date.now() - s.at > 120000) {
      staleCodeRef.current = { key: null, code: null, at: 0 };
      return row;
    }
    return row.pairing_code === s.code ? { ...row, pairing_code: null } : row;
  };

  const fetchBotSlots = async (tierKey = activeDisplayTier) => {
    if (!settings?.user_id) return;
    try {
      const [{ data, error }, { data: statusRow }] = await Promise.all([
        supabase
          .from("bot_slots")
          .select("*")
          .eq("user_id", settings.user_id)
          .eq("tier", tierKey)
          .order("slot_number", { ascending: true }),
        supabase
          .from("user_settings")
          .select("status")
          .eq("user_id", settings.user_id)
          .maybeSingle(),
      ]);

      if (statusRow?.status && statusRow.status !== settings?.status) {
        setSettings((prev) => (prev ? { ...prev, status: statusRow.status } : prev));
      }

      if (error || !Array.isArray(data)) return;
      if (tierKey !== activeTierRef.current) return;

      const normalized = data.map((r) => {
        const scrubbed = scrubStale(r, tierKey);
        const key = `${tierKey}:${Number(r.slot_number)}`;
        const pm = readPowerMarker(key);
        const rowStatus = String(scrubbed.bot_status || "").toLowerCase();
        if (pm?.signal === "stop") {
          if (rowStatus === "offline" || rowStatus === "suspended") {
            clearPowerMarker(key);
            return scrubbed;
          }
          return { ...scrubbed, bot_status: "offline", pairing_code: null };
        }
        if ((pm?.signal === "restart" || pm?.signal === "start") && rowStatus === "connected") {
          const rowUpdatedMs = Date.parse(scrubbed.updated_at || "");
          if (!Number.isFinite(rowUpdatedMs) || rowUpdatedMs >= pm.ts - 1500) {
            clearPowerMarker(key);
            return scrubbed;
          }
          return {
            ...scrubbed,
            bot_status: pm.signal === "restart" ? "restarting" : "starting",
            pairing_code: null,
          };
        }
        if (pm && (rowStatus === "offline" || rowStatus === "suspended")) {
          return {
            ...scrubbed,
            bot_status: pm.signal === "restart" ? "restarting" : "starting",
            pairing_code: null,
          };
        }
        return scrubbed;
      });
      freshFetchRef.current = true;
      setBotSlots(normalized);
      setSlotsLoadedTier(tierKey);
      resumeInflightDeploy(tierKey, normalized);
      try {
        sessionStorage.setItem(
          `deploy_bot_slots_${tierKey}`,
          JSON.stringify(normalized)
        );
      } catch (e) {}
    } catch (e) {}
  };

  useEffect(() => {
    if (!settings?.user_id) return;
    fetchBotSlots(activeDisplayTier);
    const interval = setInterval(
      pollIfVisible(() => fetchBotSlots(activeDisplayTier)),
      3000
    );
    return () => clearInterval(interval);
  }, [settings?.user_id, activeDisplayTier, activeSlot, isFrozen]);

  const activeTierExpiresAt =
    activeDisplayTier === "free"
      ? activeSlotRecord?.created_at
        ? new Date(
            new Date(activeSlotRecord.created_at).getTime() + 24 * 60 * 60 * 1000
          ).toISOString()
        : null
      : activeDisplayTier === "premium"
        ? settings?.premium_expires_at || expiresAt
        : settings?.vip_expires_at || expiresAt;

  useEffect(() => {
    if (!activeTierExpiresAt) {
      setTimeLeft(null);
      return;
    }
    const calculateTime = () => {
      const distance = new Date(activeTierExpiresAt).getTime() - new Date().getTime();
      if (distance <= 0) return setTimeLeft(tr("dep_time_expired", "Expired"));
      const days = Math.floor(distance / (1000 * 60 * 60 * 24));
      const hours = Math.floor(
        (distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)
      );
      const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((distance % (1000 * 60)) / 1000);
      if (days > 0) setTimeLeft(`${days}d ${hours}h ${minutes}m`);
      else if (hours > 0) setTimeLeft(`${hours}h ${minutes}m ${seconds}s`);
      else setTimeLeft(`${minutes}m ${seconds}s`);
    };
    calculateTime();
    const interval = setInterval(calculateTime, 1000);
    return () => clearInterval(interval);
  }, [activeTierExpiresAt, tr]);

  useEffect(() => {
    if (
      activeDisplayTier !== "free" ||
      !settings?.stopped_at ||
      effectiveBotStatus !== "offline"
    ) {
      setAfkTimeLeft(null);
      return;
    }
    const AFK_LIMIT_MS = 30 * 60 * 1000;
    const targetTime = new Date(settings.stopped_at).getTime() + AFK_LIMIT_MS;

    const calculateAfk = () => {
      const distance = targetTime - Date.now();
      if (distance <= 0) return setAfkTimeLeft(tr("dep_afk_deleting_soon", "Deleting soon..."));
      const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((distance % (1000 * 60)) / 1000);
      setAfkTimeLeft(`${minutes}m ${seconds}s`);
    };

    calculateAfk();
    const interval = setInterval(calculateAfk, 1000);
    return () => clearInterval(interval);
  }, [settings?.stopped_at, effectiveBotStatus, activeDisplayTier, tr]);

  const planLimits = {
    free: {
      max: 1,
      name: tr("bill_plan_free_name", "Free Trial"),
      deployLabel: tr("dep_btn_deploy_bot", "Deploy Bot"),
      actionBtnClass:
        "bg-slate-800 hover:bg-slate-900 text-white dark:bg-slate-200 dark:hover:bg-white dark:text-slate-900",
      icon: Rocket,
      color: "text-slate-700 dark:text-slate-200",
      badge:
        "bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-600",
    },
    premium: {
      max: 2,
      name: tr("bill_plan_premium_name", "Premium"),
      deployLabel: tr("dep_btn_deploy_bot", "Deploy Bot"),
      actionBtnClass: "bg-blue-600 hover:bg-blue-700 text-white",
      icon: Zap,
      color: "text-blue-600 dark:text-blue-400",
      badge:
        "bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800",
    },
    vip: {
      max: 3,
      name: tr("bill_plan_vip_name", "VIP"),
      deployLabel: tr("dep_btn_deploy_bot", "Deploy Bot"),
      actionBtnClass: "bg-[#FFD700] hover:bg-yellow-500 text-black",
      icon: Crown,
      color: "text-[#FFD700]",
      badge:
        "bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800",
    },
  };

  const resolvedSlots = globalSlots || DEFAULT_SLOTS;
  const currentPlan = planLimits[activeDisplayTier] || planLimits.free;
  const activeUserPlanConfig = planLimits[userPlan] || planLimits.free;
  const TierIcon = currentPlan.icon;
  const currentTierSlots = resolvedSlots[activeDisplayTier] || DEFAULT_SLOTS.free;
  const isTierFull = currentTierSlots.available <= 0;

  useEffect(() => {
    if (activeSlot > currentPlan.max) {
      setActiveSlot(1);
    }
  }, [activeSlot, currentPlan.max]);

  const nowMs = Date.now();
  const highestPlanKey = (settings?.highest_plan || "free").toLowerCase();
  const legacyPaidActive = Boolean(
    settings?.expires_at && new Date(settings.expires_at).getTime() > nowMs
  );

  const isPremiumActive = Boolean(
    (settings?.premium_expires_at &&
      new Date(settings.premium_expires_at).getTime() > nowMs) ||
      (legacyPaidActive &&
        (userPlan === "premium" || highestPlanKey === "premium"))
  );

  const isVipActive = Boolean(
    (settings?.vip_expires_at &&
      new Date(settings.vip_expires_at).getTime() > nowMs) ||
      (legacyPaidActive && (userPlan === "vip" || highestPlanKey === "vip"))
  );

  const isSubscribedToSelectedTier =
    activeDisplayTier === "free" ||
    (activeDisplayTier === "premium" && isPremiumActive) ||
    (activeDisplayTier === "vip" && isVipActive);

  useEffect(() => {
    if (!effectiveServerId) {
      if (!isDeploying && !deployingRef.current && !isPendingThisSlot) {
        setTerminalLogs([]);
      }
      return;
    }
    const fetchLogs = async () => {
      const { data } = await supabase
        .from("deploy_logs")
        .select("log, slot_number")
        .eq("server_id", effectiveServerId)
        .order("created_at", { ascending: true });
      if (data && data.length > 0) {
        setTerminalLogs(data);
      }
    };
    fetchLogs();
  }, [effectiveServerId, isDeploying, isPendingThisSlot]);

  useEffect(() => {
    if (!effectiveServerId) return;
    const t = setInterval(
      pollIfVisible(async () => {
        if (deployingRef.current) return;
        const { data } = await supabase
          .from("deploy_logs")
          .select("log, slot_number")
          .eq("server_id", effectiveServerId)
          .order("created_at", { ascending: true });
        if (data && data.length > 0) {
          setTerminalLogs((prev) =>
            data.length >= prev.length ? data : prev
          );
        }
      }),
      3000
    );
    return () => clearInterval(t);
  }, [effectiveServerId]);

  useEffect(() => {
    if (!restartLock) return;
    const t = setTimeout(() => {
      restartLockRef.current = false;
      setRestartLock(false);
      setBotAction(null);
      setStartLock(false);
    }, 120000);
    return () => clearTimeout(t);
  }, [restartLock]);

  useEffect(() => {
    if (!effectiveServerId) return;
    const graceKey = `deploy_grace_${effectiveServerId}_${activeSlot}`;
    const saved = localStorage.getItem(graceKey);
    if (!saved) return;

    const elapsed = Date.now() - Number(saved);
    if (elapsed < 180000 && effectiveBotStatus !== "connected" && effectiveBotStatus !== "offline" && effectiveBotStatus !== "suspended") {
      setDeployGrace(true);
      const remaining = 180000 - elapsed;
      const t = setTimeout(() => {
        setDeployGrace(false);
        localStorage.removeItem(graceKey);
      }, remaining);
      return () => clearTimeout(t);
    } else {
      localStorage.removeItem(graceKey);
    }
  }, [effectiveServerId, activeSlot, effectiveBotStatus]);

  useEffect(() => {
    if (!deployGrace) return;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [deployGrace]);

  useEffect(() => {
    if (!showDeleteModal) setDeleteConfirmText("");
  }, [showDeleteModal]);

  useEffect(() => {
    if (!showSwitchPhoneModal) {
      setSwitchPhoneInput("");
      setSwitchPhoneError("");
    }
  }, [showSwitchPhoneModal]);

  useEffect(() => {
    if (userLoading) return;

    const savedTier =
      typeof window !== "undefined"
        ? localStorage.getItem("deploy_selected_tier")
        : null;
    const hasSavedTier =
      savedTier === "free" || savedTier === "premium" || savedTier === "vip";

    const hydrate = (data) => {
      if (!data) return;
      setExpiresAt(resolveExpiry(data));
      if (data.plan_type) {
        const normalizedPlan = data.plan_type.toLowerCase();
        setUserPlan(normalizedPlan);
        if (!hasSavedTier) {
          handleSelectTier(normalizedPlan);
        }
      }
    };

    if (settings) {
      hydrate(settings);
      return;
    }

    (async () => {
      const data = await loadSettings();
      if (data) {
        setSettings(data);
        hydrate(data);
      }
    })();
  }, [
    userLoading,
    settings?.plan_type,
    settings?.highest_plan,
    settings?.expires_at,
    settings?.premium_expires_at,
    settings?.vip_expires_at,
  ]);

  const handlePhoneChange = (e) => {
    const val = e.target.value;
    setPhoneNumber(val);
    if (val === "") return setPhoneError("");
    if (!/^\d+$/.test(val))
      return setPhoneError(
        tr("dep_err_numbers_only", "Numbers only. Do not include +, spaces, or symbols.")
      );
    if (val.length < 10)
      return setPhoneError(
        tr("dep_err_number_short", "Number too short. Include country code (e.g. 234...).")
      );
    setPhoneError("");
  };

  const handleSwitchPhoneChange = (e) => {
    const val = e.target.value;
    setSwitchPhoneInput(val);
    if (val === "") return setSwitchPhoneError("");
    if (!/^\d+$/.test(val))
      return setSwitchPhoneError(
        tr("dep_err_numbers_only", "Numbers only. Do not include +, spaces, or symbols.")
      );
    if (val.length < 10)
      return setSwitchPhoneError(
        tr("dep_err_number_short", "Number too short. Include country code (e.g. 234...).")
      );
    setSwitchPhoneError("");
  };

  useEffect(() => {
    if (!effectiveServerId) {
      setServerStatus(isPendingThisSlot ? "starting" : "loading");
      return;
    }
    setServerStatus("loading");
    checkServerStatus(effectiveServerId);
  }, [effectiveServerId, isPendingThisSlot]);

  useEffect(() => {
    if (!activeSlotRecord) return;
    const justStopped = Date.now() - stopClickedAt.current < 15000;
    const currentRowStatus = String(
      activeSlotRecord.bot_status || ""
    ).toLowerCase();

    if (currentRowStatus === "offline" || currentRowStatus === "suspended") {
      setPairingCode(null);
      setDeployGrace(false);
      setPendingDeploy(null);
      if (effectiveServerId) {
        localStorage.removeItem(`deploy_grace_${effectiveServerId}_${activeSlot}`);
      }
    }

    if (currentRowStatus === "pairing" && !justStopped) {
      clearPowerMarker(activeSlotKey);
      restartLockRef.current = false;
      setRestartLock(false);
      setStartLock(false);
      setBotAction(null);
      setHasLinked(false);
      if (effectiveServerId) {
        localStorage.removeItem(`bot_linked_${effectiveServerId}_${activeSlot}`);
      }
    }

    const s = staleCodeRef.current;
    const isStaleCode =
      Boolean(s.code) &&
      s.key === `${activeDisplayTier}:${Number(activeSlot)}` &&
      Date.now() - s.at <= 120000 &&
      rawPairingCode === s.code;

    if (
      rawPairingCode &&
      !isStaleCode &&
      !justStopped &&
      currentRowStatus !== "connected" &&
      currentRowStatus !== "offline" &&
      currentRowStatus !== "suspended"
    ) {
      clearPowerMarker(activeSlotKey);
      setPairingCode(rawPairingCode);
      setPendingDeploy(null);
      if (activeSlotRecord.connection_method) {
        selectConnectionMethod(
          activeSlotRecord.connection_method,
          activeDisplayTier,
          activeSlot
        );
      }
      if (restartLockRef.current) {
        restartLockRef.current = false;
        setRestartLock(false);
        setBotAction(null);
      }
      setStartLock(false);
      setServerStatus("running");
    }

    if (currentRowStatus === "connected" && !justStopped) {
      clearPowerMarker(activeSlotKey);
      setServerStatus("running");
      setPendingDeploy(null);
      restartLockRef.current = false;
      restartClickedAt.current = 0;
      setBotAction(null);
      setRestartLock(false);
      setStartLock(false);
      setDeployGrace(false);
      setHasLinked(true);
      setPairingCode(null);
      if (effectiveServerId) {
        localStorage.setItem(
          `bot_linked_${effectiveServerId}_${activeSlot}`,
          "true"
        );
        localStorage.removeItem(
          `deploy_grace_${effectiveServerId}_${activeSlot}`
        );
      }
    }
  }, [
    rawPairingCode,
    activeSlotRecord?.bot_status,
    activeSlotRecord?.updated_at,
    activeSlotRecord?.connection_method,
    effectiveServerId,
    activeSlot,
    activeDisplayTier,
    activeSlotKey,
  ]);

  const handleCopy = () => {
    if (!isValidPairingCode) return;
    navigator.clipboard.writeText(String(effectivePairingCode));
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  const activeSlotLogs = terminalLogs.filter((item) => {
    const logSlot = Number(item.slot_number || 1);
    if (logSlot === activeSlot) return true;
    return (
      typeof item.log === "string" &&
      item.log.startsWith(`[Bot ${activeSlot}]`)
    );
  });

  const handleCopyLogs = () => {
    if (!activeSlotLogs.length) return;
    navigator.clipboard.writeText(
      activeSlotLogs
        .map((l) => {
          const display = formatTerminalLogLine(l.log || l, tr);
          return `container@wallyjaytech_md:~# ${display}`;
        })
        .join("\n")
    );
    setLogsCopied(true);
    setTimeout(() => setLogsCopied(false), 2000);
  };

  const handleClearConsoleLogs = async () => {
    if (!activeSlotLogs.length || isClearingLogs) return;
    setIsClearingLogs(true);
    try {
      clearCachedLogs(activeSlotKey);
      if (effectiveServerId) {
        const { error } = await supabase
          .from("deploy_logs")
          .delete()
          .eq("server_id", effectiveServerId)
          .eq("slot_number", activeSlot);
        if (error) {
          alert(
            tr("dep_err_clear_logs", "Failed to clear logs: {message}").replace(
              "{message}",
              error.message
            )
          );
          return;
        }
        setTerminalLogs((prev) =>
          prev.filter((item) => Number(item.slot_number || 1) !== activeSlot)
        );
      } else {
        setTerminalLogs([]);
      }
      setShowClearLogsModal(false);
    } finally {
      setIsClearingLogs(false);
    }
  };

  const clearLocal = () => {
    clearPowerMarker(activeSlotKey);
    clearInflightDeploy(activeSlotKey);
    clearCachedLogs(activeSlotKey);
    setInflightActive(false);
    if (effectiveServerId) {
      localStorage.removeItem(
        `deploy_grace_${effectiveServerId}_${activeSlot}`
      );
      localStorage.removeItem(`bot_linked_${effectiveServerId}_${activeSlot}`);
    }
    setBotSlots((prev) => {
      const updated = prev.filter(
        (row) =>
          !(
            row.server_id === effectiveServerId &&
            Number(row.slot_number) === Number(activeSlot)
          )
      );
      try {
        sessionStorage.setItem(
          `deploy_bot_slots_${activeDisplayTier}`,
          JSON.stringify(updated)
        );
      } catch (e) {}
      return updated;
    });
    setPendingDeploy(null);
    setPairingCode(null);
    setTerminalLogs([]);
    lastLoggedStatusRef.current = null;
    setServerStatus("offline");
    setBotAction(null);
    setRestartLock(false);
    setStartLock(false);
    setDeployGrace(false);
    setHasLinked(false);
    restartLockRef.current = false;
    setAfkTimeLeft(null);
    fetchBotSlots(activeDisplayTier);
    fetchGlobalSlots();
  };

  const checkServerStatus = async (serverId) => {
    if (!serverId || serverId === "pending") return;
    if (Date.now() < pausedUntilRef.current) return;
    try {
      const res = await fetch("/api/server-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serverId }),
      });

      if (res.status === 429 || res.status === 403) {
        pausedUntilRef.current = Date.now() + 60000;
        return;
      }

      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;

      const data = await safeParse(res);
      if (!data.success) return;

      if (data.status === "deleted") {
        if (readInflightDeploy(activeSlotKey)) return;
        clearLocal();
        return;
      }

      const rawStatus = data.status.toLowerCase();

      const justStopped = Date.now() - stopClickedAt.current < 8000;
      if (justStopped && (rawStatus === "running" || rawStatus === "online"))
        return;

      const justRestarted = Date.now() - restartClickedAt.current < 8000;
      if (justRestarted && rawStatus === "offline") return;

      setServerStatus(rawStatus);

      if (
        restartLockRef.current &&
        !justRestarted &&
        (rawStatus === "running" || rawStatus === "online") &&
        pairingCodeRef.current
      ) {
        restartLockRef.current = false;
        setRestartLock(false);
        setBotAction(null);
      }

      if (
        !restartLockRef.current &&
        (rawStatus === "running" ||
          rawStatus === "online" ||
          rawStatus === "offline")
      ) {
        setBotAction(null);
      }

      if (lastLoggedStatusRef.current === null) {
        lastLoggedStatusRef.current = rawStatus;
      } else if (rawStatus !== lastLoggedStatusRef.current) {
        const prevStatus = lastLoggedStatusRef.current;
        lastLoggedStatusRef.current = rawStatus;
        if (rawStatus === "installing") {
          pushLog(
            "[System] Installing dependencies (npm packages)...",
            activeSlot
          );
        } else if (rawStatus === "starting") {
          if (prevStatus === "installing") {
            pushLog("[System] npm installed successfully.", activeSlot);
          }
          pushLog(
            `[System] Starting Bot (${effectiveConnectionMethod === "pairing" ? "Pairing Code" : "QR Code"} mode)...`,
            activeSlot
          );
        } else if (rawStatus === "running" || rawStatus === "online") {
          if (prevStatus === "installing") {
            pushLog("[System] npm installed successfully.", activeSlot);
          }
          pushLog("[System] Server is running.", activeSlot);
          if (!isLinkedPersisted && !pairingCodeRef.current) {
            pushLog(
              effectiveConnectionMethod === "pairing"
                ? "[System] Generating Pairing Code..."
                : "[System] Generating QR Code...",
              activeSlot
            );
          }
        }
      }
    } catch (e) {}
  };

  const handlePowerAction = async (signal) => {
    if (!effectiveServerId || isFrozen) return;
    setIsPowerLoading(true);
    if (signal === "restart" || signal === "stop") {
      staleCodeRef.current = {
        key: `${activeDisplayTier}:${activeSlot}`,
        code: rawPairingCode || pairingCodeRef.current || null,
        at: Date.now(),
      };
    }
    pushLog(`[System] Sending ${signal} command...`, activeSlot);

    const alreadyLinked = hasLinked || botStatusRef.current === "connected";

    if (signal === "start") {
      writePowerMarker(activeSlotKey, "start");
      setSettings((prev) => (prev ? { ...prev, stopped_at: null } : prev));
      restartLockRef.current = false;
      setRestartLock(false);
      setBotAction(null);
      setServerStatus("starting");
      setStartLock(alreadyLinked);
      setPairingCode(null);

      setBotSlots((prev) => {
        const updated = prev.map((row) =>
          row.server_id === effectiveServerId &&
          Number(row.slot_number) === Number(activeSlot)
            ? { ...row, bot_status: "starting", pairing_code: null }
            : row
        );
        try {
          sessionStorage.setItem(
            `deploy_bot_slots_${activeDisplayTier}`,
            JSON.stringify(updated)
          );
        } catch (e) {}
        return updated;
      });
    }

    if (signal === "stop") {
      writePowerMarker(activeSlotKey, "stop");
      setSettings((prev) =>
        prev ? { ...prev, stopped_at: new Date().toISOString() } : prev
      );
      stopClickedAt.current = Date.now();
      restartLockRef.current = false;
      setRestartLock(false);
      setBotAction("stopping");
      setServerStatus("stopping");
      setStartLock(false);
      setDeployGrace(false);
      setPairingCode(null);
      localStorage.removeItem(
        `deploy_grace_${effectiveServerId}_${activeSlot}`
      );

      setBotSlots((prev) => {
        const updated = prev.map((row) =>
          row.server_id === effectiveServerId &&
          Number(row.slot_number) === Number(activeSlot)
            ? { ...row, bot_status: "offline", pairing_code: null }
            : row
        );
        try {
          sessionStorage.setItem(
            `deploy_bot_slots_${activeDisplayTier}`,
            JSON.stringify(updated)
          );
        } catch (e) {}
        return updated;
      });
    }

    if (signal === "restart") {
      writePowerMarker(activeSlotKey, "restart");
      setSettings((prev) => (prev ? { ...prev, stopped_at: null } : prev));
      restartClickedAt.current = Date.now();
      setServerStatus("starting");
      setStartLock(false);
      setPairingCode(null);

      setBotSlots((prev) => {
        const updated = prev.map((row) =>
          row.server_id === effectiveServerId &&
          Number(row.slot_number) === Number(activeSlot)
            ? {
                ...row,
                bot_status: alreadyLinked ? "restarting" : "starting",
                pairing_code: null,
              }
            : row
        );
        try {
          sessionStorage.setItem(
            `deploy_bot_slots_${activeDisplayTier}`,
            JSON.stringify(updated)
          );
        } catch (e) {}
        return updated;
      });

      if (alreadyLinked) {
        restartLockRef.current = true;
        setBotAction("restarting");
        setRestartLock(true);
      } else {
        restartLockRef.current = false;
        setRestartLock(false);
        setBotAction(null);
      }
    }

    try {
      const res = await authFetch("/api/server-power", "POST", {
        serverId: effectiveServerId,
        signal,
        slotNumber: activeSlot,
      });
      const data = await safeParse(res);

      if (!data.success) throw new Error(data.error);

      pushLog(`[System] ${signal} command sent.`, activeSlot);

      if (signal === "stop") {
        setBotAction(null);
        setServerStatus("offline");
      }

      setTimeout(() => checkServerStatus(effectiveServerId), 2000);
    } catch (err) {
      if (isUnloadingRef.current) return;
      clearPowerMarker(activeSlotKey);
      pushLog(`[Error] Failed to ${signal}: ${err.message}`, activeSlot);
      if (signal === "start") {
        setServerStatus("offline");
        setStartLock(false);
      }
      if (signal === "stop") {
        setBotAction(null);
        setServerStatus("running");
        setSettings((prev) => (prev ? { ...prev, stopped_at: null } : prev));
        if (alreadyLinked) {
          setBotSlots((prev) => {
            const updated = prev.map((row) =>
              row.server_id === effectiveServerId &&
              Number(row.slot_number) === Number(activeSlot)
                ? { ...row, bot_status: "connected" }
                : row
            );
            try {
              sessionStorage.setItem(
                `deploy_bot_slots_${activeDisplayTier}`,
                JSON.stringify(updated)
              );
            } catch (e) {}
            return updated;
          });
        }
      }
      if (signal === "restart") {
        restartLockRef.current = false;
        setBotAction(null);
        setRestartLock(false);
        setServerStatus(alreadyLinked ? "running" : "offline");
      }
    } finally {
      setIsPowerLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!isDeleteConfirmed) return;
    if (!effectiveServerId) {
      alert(tr("dep_err_no_active_server", "No active server ID found to delete."));
      return;
    }
    setShowDeleteModal(false);
    setIsPowerLoading(true);
    try {
      const res = await authFetch("/api/server-power", "DELETE", {
        serverId: effectiveServerId,
      });
      const data = await safeParse(res);
      if (!data.success) throw new Error(data.error);

      clearLocal();
    } catch (err) {
      alert(err.message);
    } finally {
      setIsPowerLoading(false);
    }
  };

  const handleDeploy = async (e) => {
    e.preventDefault();
    setDeployError("");

    if (isFrozen) {
      setDeployError(
        tr("dep_err_account_suspended", "Your account is suspended and cannot deploy bots.")
      );
      return;
    }

    if (!isSubscribedToSelectedTier) {
      router.push(`/dashboard/billing?plan=${selectedTier}`);
      return;
    }

    const selectedMethod = connectionMethod;
    const cleanPhone = String(phoneNumber || "").replace(/\D/g, "");

    if (selectedMethod === "pairing") {
      if (!cleanPhone || cleanPhone.length < 10)
        return setPhoneError(
          tr("dep_err_invalid_whatsapp", "Please enter a valid WhatsApp number.")
        );
      if (!/^\d+$/.test(cleanPhone))
        return setPhoneError(tr("dep_err_numbers_allowed", "Numbers only allowed."));

      const duplicateSlot = botSlots.find(
        (s) =>
          Number(s.slot_number) !== Number(activeSlot) &&
          String(s.whatsapp_number || "").replace(/\D/g, "") === cleanPhone
      );
      if (duplicateSlot) {
        return setPhoneError(
          tr(
            "dep_err_duplicate_number",
            "Number +{phone} is already used in {plan} Bot {slot}."
          )
            .replace("{phone}", cleanPhone)
            .replace("{plan}", currentPlan.name)
            .replace("{slot}", String(duplicateSlot.slot_number))
        );
      }
    }

    const slotKey = `${selectedTier}:${Number(activeSlot)}`;
    const deployPayload = {
      name: settings?.first_name || tr("sec_default_user", "User"),
      connectionMethod: selectedMethod,
      phoneNumber: cleanPhone,
      tier: selectedTier,
      slotNumber: activeSlot,
    };
    writeInflightDeploy(slotKey, selectedMethod, deployPayload);
    setInflightActive(true);
    deployingRef.current = true;
    setIsDeploying(true);
    setPendingDeploy({ tier: selectedTier, slot: activeSlot });
    setPairingCode(null);
    lastLoggedStatusRef.current = null;
    setHasLinked(false);
    setServerStatus("starting");
    const initialLogs = [
      {
        log: `[Bot ${activeSlot}] Initializing deployment...`,
        slot_number: activeSlot,
      },
      {
        log: `[Bot ${activeSlot}] Contacting Pterodactyl API...`,
        slot_number: activeSlot,
      },
    ];
    setTerminalLogs(initialLogs);
    writeCachedLogs(slotKey, initialLogs);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session)
        throw new Error(
          tr("dep_err_session_expired", "Session expired. Please sign in again.")
        );

      const response = await fetch("/api/deploy", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(deployPayload),
      });

      const result = await safeParse(response);
      if (!result.success)
        throw new Error(result.error || tr("dep_err_deploy_failed", "Deployment failed"));

      if (result.inProgress) {
        await fetchBotSlots(selectedTier);
        return;
      }

      localStorage.setItem(
        `deploy_grace_${result.serverId}_${activeSlot}`,
        Date.now().toString()
      );
      setDeployGrace(true);

      setBotSlots((prev) => {
        const filtered = prev.filter(
          (row) =>
            !(
              String(row.tier || "free").toLowerCase() === selectedTier &&
              Number(row.slot_number) === Number(activeSlot)
            )
        );
        const updated = [
          ...filtered,
          {
            user_id: settings?.user_id,
            tier: selectedTier,
            slot_number: activeSlot,
            server_id: result.serverId,
            whatsapp_number: cleanPhone,
            bot_status: "starting",
            connection_method: selectedMethod,
            pairing_code: null,
            created_at: new Date().toISOString(),
          },
        ];
        try {
          sessionStorage.setItem(
            `deploy_bot_slots_${selectedTier}`,
            JSON.stringify(updated)
          );
        } catch (e) {}
        return updated;
      });
      clearInflightDeploy(slotKey);
      setInflightActive(false);

      const newLogRows = [
        {
          server_id: result.serverId,
          slot_number: activeSlot,
          log: `[Bot ${activeSlot}] Initializing deployment...`,
        },
        {
          server_id: result.serverId,
          slot_number: activeSlot,
          log: `[Bot ${activeSlot}] Contacting Pterodactyl API...`,
        },
        {
          server_id: result.serverId,
          slot_number: activeSlot,
          log: `[Bot ${activeSlot}] [System] Server created.`,
        },
        {
          server_id: result.serverId,
          slot_number: activeSlot,
          log: `[Bot ${activeSlot}] [System] Starting Bot...`,
        },
      ];
      setTerminalLogs(newLogRows);
      writeCachedLogs(slotKey, newLogRows);

      const fresh = await loadSettings();
      if (fresh) {
        setSettings(fresh);
        if (fresh.plan_type) setUserPlan(fresh.plan_type.toLowerCase());
        setExpiresAt(result.expiresAt || resolveExpiry(fresh));
      } else if (result.expiresAt) {
        setExpiresAt(result.expiresAt);
      }

      await fetchBotSlots(selectedTier);
      await fetchGlobalSlots();
      setTimeout(() => checkServerStatus(result.serverId), 3000);
    } catch (err) {
      if (isUnloadingRef.current) return;
      clearInflightDeploy(slotKey);
      setInflightActive(false);
      setPendingDeploy(null);
      setDeployError(err.message);
      setTerminalLogs((prev) => [
        ...prev,
        {
          log: `[Bot ${activeSlot}] [Error] ${err.message}`,
          slot_number: activeSlot,
        },
      ]);
    } finally {
      setIsDeploying(false);
      deployingRef.current = false;
    }
  };

  const executeSwitchMethod = async (targetMethod, targetPhone = "") => {
    if (!effectiveServerId || isSwitchingMethod || isFrozen) return;

    setShowSwitchPhoneModal(false);
    setDeployError("");
    deployingRef.current = true;
    setIsSwitchingMethod(true);
    setPendingDeploy({ tier: selectedTier, slot: activeSlot });
    lastLoggedStatusRef.current = null;
    setPairingCode(null);
    setServerStatus("starting");
    setTerminalLogs((prev) => [
      ...prev,
      {
        log: `[Bot ${activeSlot}] [System] Switching to ${targetMethod === "pairing" ? "Pairing Code" : "QR Code"}...`,
        slot_number: activeSlot,
      },
    ]);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session)
        throw new Error(
          tr("dep_err_session_expired", "Session expired. Please sign in again.")
        );

      selectConnectionMethod(targetMethod, selectedTier, activeSlot);
      if (targetMethod === "pairing" && targetPhone) {
        setPhoneNumber(targetPhone);
      }

      const response = await fetch("/api/deploy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          name: settings?.first_name || tr("sec_default_user", "User"),
          connectionMethod: targetMethod,
          phoneNumber: targetMethod === "pairing" ? targetPhone : "",
          tier: selectedTier,
          slotNumber: activeSlot,
        }),
      });

      const result = await safeParse(response);
      if (!result.success)
        throw new Error(
          result.error || tr("dep_err_method_switch_failed", "Method switch failed")
        );

      await fetchBotSlots(selectedTier);
      setTimeout(() => checkServerStatus(result.serverId), 2000);
    } catch (err) {
      setPendingDeploy(null);
      setDeployError(err.message);
      setTerminalLogs((prev) => [
        ...prev,
        {
          log: `[Bot ${activeSlot}] [Error] ${err.message}`,
          slot_number: activeSlot,
        },
      ]);
    } finally {
      setIsSwitchingMethod(false);
      deployingRef.current = false;
    }
  };

  const handleSwitchMethodClick = () => {
    if (isFrozen) return;
    const targetMethod =
      effectiveConnectionMethod === "pairing" ? "qr" : "pairing";
    if (targetMethod === "pairing") {
      if (
        phoneNumber &&
        /^\d+$/.test(phoneNumber) &&
        phoneNumber.length >= 10
      ) {
        executeSwitchMethod("pairing", phoneNumber);
      } else {
        setShowSwitchPhoneModal(true);
      }
    } else {
      executeSwitchMethod("qr");
    }
  };

  const handleConfirmSwitchToPairing = (e) => {
    e.preventDefault();
    if (isFrozen) return;
    const cleanSwitchPhone = String(switchPhoneInput || "").replace(/\D/g, "");
    if (!cleanSwitchPhone || cleanSwitchPhone.length < 10) {
      return setSwitchPhoneError(
        tr("dep_err_invalid_whatsapp", "Please enter a valid WhatsApp number.")
      );
    }
    if (!/^\d+$/.test(cleanSwitchPhone)) {
      return setSwitchPhoneError(
        tr("dep_err_numbers_allowed", "Numbers only allowed.")
      );
    }
    const duplicateSlot = botSlots.find(
      (s) =>
        Number(s.slot_number) !== Number(activeSlot) &&
        String(s.whatsapp_number || "").replace(/\D/g, "") === cleanSwitchPhone
    );
    if (duplicateSlot) {
      return setSwitchPhoneError(
        tr(
          "dep_err_duplicate_number",
          "Number +{phone} is already used in {plan} Bot {slot}."
        )
          .replace("{phone}", cleanSwitchPhone)
          .replace("{plan}", currentPlan.name)
          .replace("{slot}", String(duplicateSlot.slot_number))
      );
    }
    executeSwitchMethod("pairing", cleanSwitchPhone);
  };

  const restartActive =
    restartLock && effectiveBotStatus !== "connected";
  const hasServer = Boolean(activeSlotRecord || isPendingThisSlot);
  const serverDown = serverStatus === "offline" || serverStatus === "stopping";
  const isPteroRunning = serverStatus === "running" || serverStatus === "online";
  const statusUnknown = serverStatus === "loading";

  const isConnected =
    !isFrozen && effectiveBotStatus === "connected" && !restartActive;
  const isStopped =
    hasServer &&
    !restartActive &&
    !isSwitchingMethod &&
    effectiveBotStatus !== "restarting" &&
    effectiveBotStatus !== "starting" &&
    (isTempBanned ||
      activePowerMarker?.signal === "stop" ||
      effectiveBotStatus === "offline" ||
      effectiveBotStatus === "suspended" ||
      (!deployGrace && serverDown && effectiveBotStatus !== "connected"));

  const hasGeneratedCodeOrLinked = Boolean(
    hasLinked ||
      isLinkedPersisted ||
      effectiveBotStatus === "connected" ||
      effectivePairingCode
  );

  const showRestarting =
    !isFrozen &&
    effectiveBotStatus !== "connected" &&
    (botAction === "restarting" ||
      restartActive ||
      effectiveBotStatus === "restarting" ||
      (activePowerMarker?.signal === "restart" && isLinkedPersisted));

  const showStartingBot =
    !isFrozen &&
    hasServer &&
    isLinkedPersisted &&
    !restartActive &&
    !isConnected &&
    !isStopped &&
    !deployGrace &&
    !isSwitchingMethod &&
    (startLock || effectiveBotStatus === "starting") &&
    !effectivePairingCode;

  const isGeneratingCode =
    !isFrozen &&
    hasServer &&
    !isConnected &&
    !isStopped &&
    !showRestarting &&
    !showStartingBot &&
    !effectivePairingCode;

  const isStarting =
    !isFrozen &&
    !isStopped &&
    !isConnected &&
    (serverStatus === "starting" ||
      serverStatus === "installing" ||
      restartActive ||
      deployGrace ||
      effectiveBotStatus === "starting" ||
      (hasServer && !isPteroRunning && !serverDown && !statusUnknown));

  const canStart =
    !isFrozen &&
    !isPowerLoading &&
    !isSwitchingMethod &&
    !restartActive &&
    (serverStatus === "offline" || isStopped);
  const canStop =
    !isFrozen &&
    !isPowerLoading &&
    !isSwitchingMethod &&
    !serverDown &&
    !isStopped &&
    !isGeneratingCode &&
    activePowerMarker?.signal !== "stop" &&
    (hasGeneratedCodeOrLinked || isPteroRunning || isStarting || isConnected);
  const canRestart =
    !isFrozen &&
    !isPowerLoading &&
    !isSwitchingMethod &&
    !restartActive &&
    (canStop || serverStatus === "offline" || isStopped);

  const linkedPhoneNumber = String(
    activeSlotRecord?.whatsapp_number || settings?.whatsapp_number || ""
  ).replace(/\D/g, "");

  let dotColor = "bg-red-500";
  let statusText = tr("dep_status_offline", "Offline");

  if (!hasServer || isStopped) {
    dotColor = "bg-red-500";
    statusText = tr("dep_status_offline", "Offline");
  } else if (isConnected) {
    dotColor = "bg-green-500";
    statusText = tr("dep_status_online", "Online");
  } else if (restartActive || deployGrace || isSwitchingMethod || isStarting || statusUnknown) {
    dotColor = "bg-yellow-500";
    statusText = tr("dep_status_starting", "Starting");
  } else {
    dotColor = "bg-yellow-500";
    statusText = tr("dep_status_starting", "Starting");
  }

  const slotNumbers = Array.from(
    { length: currentPlan.max },
    (_, idx) => idx + 1
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-6xl mx-auto pb-10"
    >
      <div className="space-y-6">
        <style>{`
          .log-scroll::-webkit-scrollbar { width: 8px; }
          .log-scroll::-webkit-scrollbar-track { background: #FFD700; }
          .log-scroll::-webkit-scrollbar-thumb { background: #ffffff; border-radius: 9999px; }
          .dark .log-scroll::-webkit-scrollbar-track { background: #000000; }
          .dark .log-scroll::-webkit-scrollbar-thumb { background: #444444; }
          @supports not selector(::-webkit-scrollbar) {
            .log-scroll { scrollbar-width: thin; scrollbar-color: #ffffff #FFD700; }
            .dark .log-scroll { scrollbar-color: #444444 #000000; }
          }
        `}</style>

        <div className="w-full flex justify-start mb-2">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label={tr("prof_aria_back", "Back")}
            className="text-gray-900 dark:text-white hover:text-[#FFD700] transition-colors p-2 -ml-2 cursor-pointer"
          >
            <ChevronLeft size={28} />
          </button>
        </div>

        {isFrozen && (
          <div className="w-full px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 flex items-center gap-3">
            <AlertTriangle size={20} className="shrink-0 text-red-500 animate-bounce" />
            <p className="text-xs sm:text-sm leading-relaxed font-semibold">
              {isPermBanned
                ? tr(
                    "dep_banner_perm_banned",
                    "Your account has been permanently banned and all servers have been removed. Contact support if you believe this is a mistake."
                  )
                : tr(
                    "dep_banner_temp_banned",
                    "Your account is temporarily suspended. Your bots have been stopped and power controls are locked until your account is reinstated."
                  )}
            </p>
          </div>
        )}

        <div className="space-y-6">
          <div className="flex flex-col xl:flex-row items-center justify-between gap-6 bg-white dark:bg-[#0a0a0a] border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
            <div className="flex items-center gap-4 w-full xl:w-auto justify-between xl:justify-start">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-gray-100 dark:bg-[#111] rounded-full flex items-center justify-center border border-gray-200 dark:border-gray-800 shrink-0">
                  <Bot size={28} className="text-[#FFD700]" />
                </div>
                <div>
                  <h1 className="text-xl md:text-2xl font-black text-black dark:text-white">
                    {tr("dep_dashboard_title", "Deploy Dashboard")}
                  </h1>
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    <span
                      className={`text-[10px] md:text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md border ${currentPlan.badge} ${currentPlan.color}`}
                    >
                      {currentPlan.name}
                    </span>
                    <span className="text-[10px] md:text-[11px] font-bold tracking-wider px-2.5 py-1 rounded-md border bg-gray-100 dark:bg-[#161616] border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300">
                      {tr("dep_bot_limit_label", "Bot Limit:")}{" "}
                      <span className="text-black dark:text-white font-black">
                        {botSlots.length} / {currentPlan.max}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col w-full xl:w-auto">
              <div className="flex flex-wrap items-center justify-center xl:justify-end gap-3 w-full">
                <button
                  type="button"
                  onClick={() => handleSelectTier("free")}
                  className={`flex flex-col text-left bg-slate-100 dark:bg-slate-900/60 border rounded-xl transition-all duration-200 cursor-pointer ${
                    activeDisplayTier === "free"
                      ? "px-5 py-3 border-slate-500 dark:border-slate-300 ring-2 ring-slate-500/20 scale-[1.04] flex-1 xl:flex-none"
                      : "px-3.5 py-2 border-slate-200 dark:border-slate-800 opacity-80 hover:opacity-100 scale-[0.96] flex-1 xl:flex-none"
                  }`}
                >
                  <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-0.5 whitespace-nowrap">
                    {tr("dep_slots_free", "Free Slots")}
                  </span>
                  <div className="flex items-baseline">
                    <span
                      className={`${activeDisplayTier === "free" ? "text-xl" : "text-base"} font-black text-slate-800 dark:text-slate-100`}
                    >
                      {Math.max(0, Math.floor(resolvedSlots.free.available))}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTier("premium")}
                  className={`flex flex-col text-left bg-blue-50 dark:bg-blue-900/10 border rounded-xl transition-all duration-200 cursor-pointer ${
                    activeDisplayTier === "premium"
                      ? "px-5 py-3 border-blue-500 ring-2 ring-blue-500/25 scale-[1.04] flex-1 xl:flex-none"
                      : "px-3.5 py-2 border-blue-200 dark:border-blue-900/30 opacity-80 hover:opacity-100 scale-[0.96] flex-1 xl:flex-none"
                  }`}
                >
                  <span className="text-[10px] font-bold text-blue-500 uppercase tracking-wider mb-0.5 whitespace-nowrap">
                    {tr("dep_slots_premium", "Premium Slots")}
                  </span>
                  <div className="flex items-baseline">
                    <span
                      className={`${activeDisplayTier === "premium" ? "text-xl" : "text-base"} font-black text-blue-600 dark:text-blue-400`}
                    >
                      {Math.max(0, Math.floor(resolvedSlots.premium.available))}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTier("vip")}
                  className={`flex flex-col text-left bg-yellow-50 dark:bg-yellow-900/10 border rounded-xl transition-all duration-200 cursor-pointer ${
                    activeDisplayTier === "vip"
                      ? "px-5 py-3 border-[#FFD700] ring-2 ring-[#FFD700]/30 scale-[1.04] flex-1 xl:flex-none"
                      : "px-3.5 py-2 border-yellow-200 dark:border-yellow-900/30 opacity-80 hover:opacity-100 scale-[0.96] flex-1 xl:flex-none"
                  }`}
                >
                  <span className="text-[10px] font-bold text-yellow-600 dark:text-yellow-500 uppercase tracking-wider mb-0.5 whitespace-nowrap">
                    {tr("dep_slots_vip", "VIP Slots")}
                  </span>
                  <div className="flex items-baseline">
                    <span
                      className={`${activeDisplayTier === "vip" ? "text-xl" : "text-base"} font-black text-yellow-600 dark:text-yellow-400`}
                    >
                      {Math.max(0, Math.floor(resolvedSlots.vip.available))}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {slotsReady && isSubscribedToSelectedTier && currentPlan.max > 1 && (
            <div className="flex bg-gray-100 dark:bg-[#111] border border-gray-200 dark:border-gray-800 p-1.5 rounded-2xl gap-1.5">
              {slotNumbers.map((num) => {
                const isSelected = activeSlot === num;
                const slotEntry = botSlots.find(
                  (s) => Number(s.slot_number) === num
                );
                const slotPm =
                  typeof window !== "undefined"
                    ? readPowerMarker(`${activeDisplayTier}:${num}`)
                    : null;

                const entryStatus = String(slotEntry?.bot_status || "").toLowerCase();
                const rawSlotStatus = isTempBanned
                  ? "offline"
                  : entryStatus === "connected" && (!slotPm || slotPm.signal !== "stop")
                    ? "connected"
                    : isSelected
                      ? effectiveBotStatus
                      : slotPm?.signal === "stop"
                        ? "offline"
                        : entryStatus;

                let dotClass = "bg-gray-400/50";
                if (slotEntry || isSelected) {
                  if (rawSlotStatus === "connected") {
                    dotClass = "bg-green-500";
                  } else if (rawSlotStatus === "offline" || rawSlotStatus === "suspended") {
                    dotClass = "bg-red-500";
                  } else if (rawSlotStatus) {
                    dotClass = "bg-yellow-500";
                  }
                }

                return (
                  <button
                    key={num}
                    type="button"
                    disabled={isDeploying || isSwitchingMethod}
                    onClick={() => selectSlot(num)}
                    className={`flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      isSelected
                        ? "bg-white dark:bg-[#222] text-black dark:text-white shadow-sm"
                        : "text-gray-500 hover:text-black dark:hover:text-white"
                    }`}
                  >
                    <span>
                      {tr("dep_bot_tab", "Bot {num}").replace("{num}", String(num))}
                    </span>
                    <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="flex flex-col h-full">
              {hasServer && activeTierExpiresAt && timeLeft && (
                <div className="mb-4 bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-gray-800 rounded-xl p-3 flex items-center justify-center gap-2 shadow-sm w-full">
                  <Clock
                    size={18}
                    className={
                      activeDisplayTier === "free"
                        ? "text-red-500"
                        : "text-green-500"
                    }
                  />
                  <span className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                    {activeDisplayTier === "free"
                      ? tr("dep_auto_delete_in", "Auto-Delete in:")
                      : tr("dep_expires_in", "Expires in:")}
                  </span>
                  <span
                    className={`text-sm font-black font-mono ${
                      activeDisplayTier === "free"
                        ? "text-red-500"
                        : "text-green-500"
                    }`}
                  >
                    {timeLeft}
                  </span>
                </div>
              )}

              <div
                className={`bg-white dark:bg-[#0a0a0a] border border-gray-200 dark:border-gray-800 rounded-2xl p-6 md:p-8 flex flex-col flex-1 ${
                  hasServer
                    ? isConnected && !showRestarting
                      ? "justify-center py-12"
                      : "justify-center min-h-[250px]"
                    : "justify-start"
                }`}
              >
                {deployError && (
                  <div className="mb-4 p-3 bg-red-500/10 text-red-500 text-sm rounded-xl flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0" /> {deployError}
                  </div>
                )}

                {!slotsReady ? (
                  <div className="w-full min-h-[250px] animate-pulse rounded-xl bg-gray-100 dark:bg-[#111]" />
                ) : !isSubscribedToSelectedTier ? (
                  <div className="text-center w-full flex flex-col items-center justify-center py-8">
                    <div
                      className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
                        activeDisplayTier === "vip"
                          ? "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-[#FFD700]"
                          : "bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      <TierIcon size={32} />
                    </div>
                    <h3 className="text-xl font-black text-gray-900 dark:text-white mb-2">
                      {tr(
                        "dep_sub_required_title",
                        "{plan} Subscription Required"
                      ).replace("{plan}", currentPlan.name)}
                    </h3>
                    <p className="text-gray-500 mb-6 max-w-xs mx-auto">
                      {tr(
                        "dep_sub_required_desc",
                        "You are currently on {currentPlan}. Subscribe to {targetPlan} to unlock up to {max} bots."
                      )
                        .replace(
                          "{currentPlan}",
                          planLimits[userPlan]?.name || tr("bill_plan_free_name", "Free Trial")
                        )
                        .replace("{targetPlan}", currentPlan.name)
                        .replace("{max}", String(currentPlan.max))}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/dashboard/billing?plan=${activeDisplayTier}`
                        )
                      }
                      className={`w-full py-4 rounded-xl font-black transition-colors flex items-center justify-center gap-2 cursor-pointer ${currentPlan.actionBtnClass}`}
                    >
                      <TierIcon size={20} />{" "}
                      {tr("dep_btn_subscribe_to", "Subscribe to {plan}").replace(
                        "{plan}",
                        currentPlan.name
                      )}
                    </button>
                  </div>
                ) : !hasServer ? (
                  isTierFull && botSlots.length === 0 ? (
                    <div className="text-center w-full flex flex-col items-center justify-center py-6">
                      <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mb-4">
                        <AlertCircle size={32} className="text-red-500" />
                      </div>
                      <h3 className="text-xl font-black text-gray-900 dark:text-white mb-2">
                        {tr("dep_slots_full_title", "{plan} Slots Full").replace(
                          "{plan}",
                          currentPlan.name
                        )}
                      </h3>
                      <p className="text-gray-500 mb-6 max-w-xs mx-auto">
                        {activeDisplayTier === "free"
                          ? tr(
                              "dep_slots_full_free_desc",
                              "All {max} {plan} slots are currently occupied. Free servers auto-delete after 24 hours (or after 30 minutes if left stopped). Check back later or upgrade for instant access!"
                            )
                              .replace("{max}", String(currentTierSlots.max))
                              .replace("{plan}", currentPlan.name)
                          : tr(
                              "dep_slots_full_paid_desc",
                              "All {max} {plan} slots are currently occupied. Please check back shortly or contact support."
                            )
                              .replace("{max}", String(currentTierSlots.max))
                              .replace("{plan}", currentPlan.name)}
                      </p>
                      {activeDisplayTier === "free" && (
                        <button
                          type="button"
                          onClick={() => router.push("/dashboard/billing")}
                          className="w-full py-4 rounded-xl font-black bg-[#FFD700] text-black hover:bg-yellow-500 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Crown size={20} />{" "}
                          {tr("dep_btn_upgrade_instant", "Upgrade for Instant Access")}
                        </button>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleDeploy} className="space-y-4 w-full">
                      <div className="text-center mb-6">
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                          {tr("dep_choose_method", "Choose Connection Method")}
                        </h3>
                      </div>

                      <div className="flex bg-gray-100 dark:bg-[#111] p-1 rounded-xl mb-4">
                        <button
                          type="button"
                          disabled={isDeploying}
                          onClick={() =>
                            !isDeploying && selectConnectionMethod("pairing")
                          }
                          className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-1.5 transition-opacity cursor-pointer ${
                            connectionMethod === "pairing"
                              ? "bg-white dark:bg-[#222] shadow-sm text-black dark:text-white"
                              : "text-gray-500"
                          } disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                          {tr("dep_method_pairing", "Pairing Code")}
                          {connectionMethod === "pairing" && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isDeploying) setShowTutorialModal(true);
                              }}
                              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors cursor-pointer"
                            >
                              <Info size={16} />
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isDeploying}
                          onClick={() =>
                            !isDeploying && selectConnectionMethod("qr")
                          }
                          className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-1.5 transition-opacity cursor-pointer ${
                            connectionMethod === "qr"
                              ? "bg-white dark:bg-[#222] shadow-sm text-black dark:text-white"
                              : "text-gray-500"
                          } disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                          {tr("dep_method_qr", "QR Code")}
                          {connectionMethod === "qr" && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isDeploying) setShowTutorialModal(true);
                              }}
                              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors cursor-pointer"
                            >
                              <Info size={16} />
                            </span>
                          )}
                        </button>
                      </div>

                      {connectionMethod === "pairing" && (
                        <div>
                          <label className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 block">
                            {tr("dep_label_whatsapp_number", "WhatsApp Number")}
                          </label>
                          <input
                            type="text"
                            placeholder="23481XXXXXXXX"
                            value={phoneNumber}
                            onChange={handlePhoneChange}
                            disabled={isDeploying}
                            className={`w-full p-4 rounded-xl bg-gray-50 dark:bg-black border ${
                              phoneError
                                ? "border-red-500 focus:border-red-500"
                                : "border-gray-200 dark:border-gray-800 focus:border-[#FFD700]"
                            } text-black dark:text-white outline-none transition-colors`}
                          />
                          {phoneError && (
                            <p className="text-red-500 text-xs mt-2 font-medium">
                              {phoneError}
                            </p>
                          )}
                        </div>
                      )}

                      {activeDisplayTier === "free" && (
                        <div className="text-[11px] leading-snug text-center">
                          <span className="font-bold text-black dark:text-white block">
                            {tr("dep_free_note_title", "Note:")}
                          </span>
                          <span className="text-gray-500 dark:text-gray-400 block">
                            {tr(
                              "dep_free_note_desc",
                              "Free servers automatically delete after 24 hours, and will also be auto-deleted if your bot stays stopped for 30 minutes."
                            )}
                          </span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isFrozen || isDeploying}
                        className={`w-full py-4 mt-2 rounded-xl font-black flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${currentPlan.actionBtnClass}`}
                      >
                        {isDeploying ? (
                          <>
                            <RefreshCw className="animate-spin" size={20} />{" "}
                            {tr("dep_btn_deploying", "Deploying...")}
                          </>
                        ) : (
                          <>
                            <TierIcon size={20} /> {currentPlan.deployLabel}
                          </>
                        )}
                      </button>
                    </form>
                  )
                ) : (
                  <div className="text-center w-full flex flex-col items-center justify-center">
                    <div className="flex items-center justify-center gap-3 mb-2">
                      {(showRestarting || showStartingBot) && (
                        <span className="relative flex h-4 w-4">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75 animate-ping"></span>
                          <span className="relative inline-flex rounded-full h-4 w-4 bg-yellow-500"></span>
                        </span>
                      )}
                      {isConnected && !showRestarting && !showStartingBot && (
                        <span className="relative flex h-4 w-4">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75 animate-ping"></span>
                          <span className="relative inline-flex rounded-full h-4 w-4 bg-green-500"></span>
                        </span>
                      )}
                      {isStopped && !showRestarting && !showStartingBot && (
                        <span className="relative flex h-4 w-4">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75 animate-ping"></span>
                          <span className="relative inline-flex rounded-full h-4 w-4 bg-red-500"></span>
                        </span>
                      )}

                      <h3 className="text-xl md:text-2xl font-black whitespace-nowrap">
                        {showRestarting
                          ? tr("dep_state_restarting_title", "Restarting Bot")
                          : showStartingBot
                            ? tr("dep_state_starting_title", "Starting Bot")
                            : isStopped
                              ? tr("dep_state_offline_title", "Bot Offline")
                              : isConnected
                                ? tr("dep_state_connected_title", "Bot Connected")
                                : tr(
                                    "dep_state_creating_title",
                                    "Creating WhatsApp Session"
                                  )}
                      </h3>
                    </div>

                    <p
                      className={`text-gray-500 ${
                        isStopped && activeDisplayTier === "free" && afkTimeLeft
                          ? "mb-4"
                          : "mb-8"
                      }`}
                    >
                      {showRestarting
                        ? tr(
                            "dep_state_restarting_desc",
                            "Please wait while the bot restarts. This usually takes a few seconds."
                          )
                        : showStartingBot
                          ? tr(
                              "dep_state_starting_desc",
                              "Please wait while the bot starts. This usually takes a few seconds."
                            )
                          : isStopped
                            ? tr(
                                "dep_state_offline_desc",
                                "Your bot is stopped. Press Start or Restart to bring it back online."
                              )
                            : isConnected
                              ? tr(
                                  "dep_state_connected_desc",
                                  "Your WhatsApp is successfully linked."
                                )
                              : tr(
                                  "dep_state_creating_desc",
                                  "Please wait while we generate your connection code."
                                )}
                    </p>

                    {isConnected &&
                      !showRestarting &&
                      !showStartingBot &&
                      linkedPhoneNumber && (
                        <div className="inline-flex items-center gap-1.5 text-[10px] md:text-[11px] font-bold tracking-wider px-3 py-1.5 rounded-md border bg-gray-100 dark:bg-[#161616] border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 -mt-4">
                          {tr("dep_linked_number_label", "Linked Number:")}{" "}
                          <span className="text-black dark:text-white font-black font-mono">
                            +{linkedPhoneNumber}
                          </span>
                        </div>
                      )}

                    {isStopped && activeDisplayTier === "free" && afkTimeLeft && (
                      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-xs font-semibold text-red-500">
                        <Clock size={14} className="shrink-0" />
                        <span>
                          {tr("dep_idle_auto_delete_in", "Idle auto-delete in:")}{" "}
                          <span className="font-mono font-black">
                            {afkTimeLeft}
                          </span>
                        </span>
                      </div>
                    )}

                    {!isConnected &&
                      !showRestarting &&
                      !isStopped &&
                      !showStartingBot && (
                        <div className="w-full max-w-sm">
                          <div className="flex items-center gap-3 mb-3">
                            {effectiveConnectionMethod === "pairing" ? (
                              <KeyRound className="text-[#FFD700]" size={20} />
                            ) : (
                              <QrCode className="text-[#FFD700]" size={20} />
                            )}
                            <h4 className="text-black dark:text-white font-bold">
                              {effectiveConnectionMethod === "pairing"
                                ? tr(
                                    "dep_link_with_pairing",
                                    "Link with Pairing Code"
                                  )
                                : tr("dep_scan_qr_code", "Scan QR Code")}
                            </h4>
                          </div>

                          <div className="relative bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-gray-800 rounded-xl p-6 flex items-center justify-center min-h-[140px]">
                            {effectiveConnectionMethod === "pairing" &&
                              isValidPairingCode && (
                                <button
                                  type="button"
                                  onClick={handleCopy}
                                  className="absolute top-2 right-2 p-2 bg-white dark:bg-[#222] rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-[#333] transition-colors cursor-pointer"
                                  title={tr("dep_title_copy_code", "Copy code")}
                                >
                                  {copySuccess ? (
                                    <Check
                                      size={16}
                                      className="text-green-500"
                                    />
                                  ) : (
                                    <Copy
                                      size={16}
                                      className="text-gray-500 dark:text-gray-400"
                                    />
                                  )}
                                </button>
                              )}

                            {effectiveConnectionMethod === "pairing" ? (
                              <p
                                className={`${
                                  isValidPairingCode
                                    ? "text-4xl font-mono font-black text-[#FFD700]"
                                    : "text-sm text-gray-500 animate-pulse"
                                }`}
                              >
                                {isValidPairingCode
                                  ? String(effectivePairingCode).includes("-")
                                    ? String(effectivePairingCode)
                                    : `${String(effectivePairingCode).slice(0, 4)}-${String(effectivePairingCode).slice(4)}`
                                  : tr("dep_generating_pair", "Generating Pair...")}
                              </p>
                            ) : (
                              <div className="text-center">
                                {effectivePairingCode ? (
                                  <img
                                    src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(String(effectivePairingCode).split("|t=")[0])}`}
                                    className="w-40 h-40 bg-white p-2 rounded-xl mx-auto"
                                    alt={tr("dep_alt_whatsapp_qr", "WhatsApp QR")}
                                  />
                                ) : (
                                  <p className="text-sm text-gray-500 animate-pulse">
                                    {tr("dep_generating_qr", "Generating QR...")}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex justify-center mt-4">
                            <button
                              type="button"
                              onClick={handleSwitchMethodClick}
                              disabled={isFrozen || isSwitchingMethod || isPowerLoading}
                              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors w-full justify-center disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${activeUserPlanConfig.actionBtnClass}`}
                            >
                              {isSwitchingMethod ? (
                                <>
                                  <RefreshCw
                                    size={14}
                                    className="animate-spin"
                                  />{" "}
                                  {tr("dep_btn_switching", "Switching...")}
                                </>
                              ) : effectiveConnectionMethod === "pairing" ? (
                                <>
                                  <QrCode size={14} />{" "}
                                  {tr("dep_btn_switch_to_qr", "Switch to QR Code")}
                                </>
                              ) : (
                                <>
                                  <KeyRound size={14} />{" "}
                                  {tr(
                                    "dep_btn_switch_to_pairing",
                                    "Switch to Pairing Code"
                                  )}
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0a0a0a] border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden flex flex-col h-[550px] shadow-xl transition-colors duration-300">
              <div className="bg-gray-50 dark:bg-[#111] border-b border-gray-200 dark:border-gray-800 p-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal size={18} className="text-[#FFD700] shrink-0" />
                  <span className="font-mono text-xs sm:text-sm text-black dark:text-gray-300 font-bold whitespace-nowrap truncate">
                    {tr("dep_console_title", "WALLYJAYTECH-MD Console")}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`}></span>
                  <span className="text-[11px] sm:text-xs font-mono uppercase text-gray-500 dark:text-gray-400 font-bold whitespace-nowrap">
                    {statusText}
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#161616] border-b border-gray-200 dark:border-gray-800 p-2 flex justify-between gap-1 transition-colors duration-300">
                <button
                  type="button"
                  onClick={() => handlePowerAction("start")}
                  disabled={isFrozen || !effectiveServerId || !canStart || isPowerLoading}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md bg-blue-800 text-white dark:text-black hover:bg-blue-900 disabled:opacity-50 disabled:cursor-not-allowed text-[10px] sm:text-xs font-bold transition-colors cursor-pointer"
                >
                  <Play size={12} className="shrink-0" />{" "}
                  {tr("dep_btn_start", "Start")}
                </button>
                <button
                  type="button"
                  onClick={() => handlePowerAction("restart")}
                  disabled={isFrozen || !effectiveServerId || !canRestart || isPowerLoading}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md bg-gray-500 text-white dark:text-black hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed text-[10px] sm:text-xs font-bold transition-colors cursor-pointer"
                >
                  <RotateCcw size={12} className="shrink-0" />{" "}
                  {tr("dep_btn_restart", "Restart")}
                </button>
                <button
                  type="button"
                  onClick={() => handlePowerAction("stop")}
                  disabled={isFrozen || !effectiveServerId || !canStop || isPowerLoading}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md bg-red-600 text-white dark:text-black hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-[10px] sm:text-xs font-bold transition-colors cursor-pointer"
                >
                  <Square size={12} className="shrink-0" />{" "}
                  {tr("dep_btn_stop", "Stop")}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  disabled={
                    !effectiveServerId || isPowerLoading || isSwitchingMethod
                  }
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-md bg-red-600 text-white dark:text-black hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-[10px] sm:text-xs font-bold transition-colors ml-1 border border-red-700 cursor-pointer"
                >
                  <Trash2 size={12} className="shrink-0" />{" "}
                  {tr("dep_btn_delete", "Delete")}
                </button>
              </div>

              <div className="relative flex-1 min-h-0 bg-gray-50 dark:bg-black transition-colors duration-300">
                <div className="absolute top-2.5 right-6 z-10 flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyLogs}
                    disabled={!activeSlotLogs.length}
                    title={tr("dep_title_copy_logs", "Copy logs")}
                    className="p-1.5 rounded-md bg-white dark:bg-[#222] border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-[#333] disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    {logsCopied ? (
                      <Check size={14} className="text-green-500" />
                    ) : (
                      <Copy
                        size={14}
                        className="text-gray-500 dark:text-gray-400"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowClearLogsModal(true)}
                    disabled={!activeSlotLogs.length || isClearingLogs}
                    title={tr("dep_title_clear_logs", "Clear logs")}
                    className="p-1.5 rounded-md bg-white dark:bg-[#222] border border-gray-200 dark:border-gray-700 hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-300 dark:hover:border-red-800 disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    <Trash2 size={14} className="text-red-500" />
                  </button>
                </div>

                <div className="log-scroll h-full p-5 pr-16 font-mono text-[9px] overflow-y-auto space-y-1">
                  {activeSlotLogs.length === 0 ? (
                    <p className="text-gray-500 dark:text-gray-600 italic text-[10px]">
                      {tr(
                        "dep_waiting_sequence",
                        "Waiting for deployment sequence..."
                      )}
                    </p>
                  ) : (
                    activeSlotLogs.map((entry, i) => {
                      const line = formatTerminalLogLine(entry.log || entry, tr);
                      return (
                        <div
                          key={i}
                          className={`${line.includes("[Error]") ? "text-red-500" : "text-gray-700 dark:text-gray-300"} break-words whitespace-pre-wrap`}
                        >
                          <span className="text-[#FFD700] font-bold mr-1">
                            container@wallyjaytech_md:~#
                          </span>{" "}
                          {line}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {showTutorialModal && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-[#111] rounded-2xl p-2 max-w-lg w-full shadow-2xl border border-gray-200 dark:border-gray-800 relative"
              >
                <button
                  type="button"
                  onClick={() => setShowTutorialModal(false)}
                  aria-label={tr("dep_aria_close_tutorial", "Close tutorial")}
                  className="absolute -top-3 -right-3 bg-white dark:bg-[#222] rounded-full p-1.5 shadow-md border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-black dark:hover:text-white transition-colors z-10 cursor-pointer"
                >
                  <X size={20} />
                </button>
                <div className="w-full rounded-xl overflow-hidden bg-gray-50 dark:bg-black">
                  <img
                    src={
                      effectiveConnectionMethod === "pairing"
                        ? "/assets/images/paircode_tutorial.png"
                        : "/assets/images/qrcode_tutorial.png"
                    }
                    alt={tr("dep_alt_tutorial", "Tutorial")}
                    className="w-full h-auto object-contain"
                  />
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showSwitchPhoneModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white dark:bg-[#111] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-gray-200 dark:border-gray-800"
              >
                <h3 className="text-xl font-bold text-black dark:text-white mb-2">
                  {tr("dep_switch_modal_title", "Switch to Pairing Code")}
                </h3>
                <p className="text-gray-500 text-sm mb-4">
                  {tr(
                    "dep_switch_modal_desc",
                    "Enter your WhatsApp number with country code. Your current slot will reconnect using Pairing Code."
                  )}
                </p>

                <form
                  onSubmit={handleConfirmSwitchToPairing}
                  className="space-y-4"
                >
                  <div>
                    <label className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 block">
                      {tr("dep_label_whatsapp_number", "WhatsApp Number")}
                    </label>
                    <input
                      type="text"
                      placeholder="23481XXXXXXXX"
                      value={switchPhoneInput}
                      onChange={handleSwitchPhoneChange}
                      className={`w-full p-3 rounded-xl bg-gray-50 dark:bg-black border ${
                        switchPhoneError
                          ? "border-red-500 focus:border-red-500"
                          : "border-gray-200 dark:border-gray-800 focus:border-[#FFD700]"
                      } text-black dark:text-white text-sm outline-none transition-colors`}
                      autoFocus
                    />
                    {switchPhoneError && (
                      <p className="text-red-500 text-xs mt-2 font-medium">
                        {switchPhoneError}
                      </p>
                    )}
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setShowSwitchPhoneModal(false)}
                      className="flex-1 py-3 rounded-xl font-bold bg-gray-100 dark:bg-[#222] text-black dark:text-white hover:bg-gray-200 dark:hover:bg-[#333] transition-colors cursor-pointer"
                    >
                      {tr("btn_cancel", "Cancel")}
                    </button>
                    <button
                      type="submit"
                      disabled={
                        !switchPhoneInput ||
                        !!switchPhoneError ||
                        switchPhoneInput.length < 10
                      }
                      className={`flex-1 py-3 rounded-xl font-bold disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer ${activeUserPlanConfig.actionBtnClass}`}
                    >
                      {tr("dep_btn_switch_deploy", "Switch & Deploy")}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showClearLogsModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white dark:bg-[#111] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-gray-200 dark:border-gray-800"
              >
                <h3 className="text-xl font-bold text-black dark:text-white mb-2">
                  {tr("dep_clear_logs_title", "Clear Console Logs?")}
                </h3>
                <p className="text-gray-500 text-sm mb-6">
                  {tr(
                    "dep_clear_logs_desc",
                    "Are you sure you want to clear all console logs? This will remove the current terminal output from your dashboard."
                  )}
                </p>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowClearLogsModal(false)}
                    disabled={isClearingLogs}
                    className="flex-1 py-3 rounded-xl font-bold bg-gray-100 dark:bg-[#222] text-black dark:text-white hover:bg-gray-200 dark:hover:bg-[#333] transition-colors cursor-pointer"
                  >
                    {tr("btn_cancel", "Cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearConsoleLogs}
                    disabled={isClearingLogs}
                    className="flex-1 py-3 rounded-xl font-bold bg-red-600 text-white dark:text-black hover:bg-red-700 disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    {isClearingLogs
                      ? tr("dep_btn_clearing_logs", "Clearing...")
                      : tr("dep_btn_clear_logs", "Clear Logs")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showDeleteModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white dark:bg-[#111] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-gray-200 dark:border-gray-800"
              >
                <h3 className="text-xl font-bold text-black dark:text-white mb-2">
                  {tr("dep_delete_modal_title", "Delete Server?")}
                </h3>
                <p className="text-gray-500 text-sm mb-4">
                  {tr(
                    "dep_delete_modal_desc",
                    "This will permanently delete the server from Pterodactyl and clear your dashboard. This action cannot be undone."
                  )}
                </p>

                <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl">
                  <p className="text-xs text-gray-700 dark:text-gray-300 mb-2">
                    {tr("dep_delete_confirm_prefix", "To confirm, type")}{" "}
                    <span className="font-mono font-bold text-black dark:text-white">
                      &quot;
                    </span>
                    <span className="font-mono font-bold text-red-500">
                      {requiredDeletePhrase}
                    </span>
                    <span className="font-mono font-bold text-black dark:text-white">
                      &quot;
                    </span>{" "}
                    {tr("dep_delete_confirm_suffix", "in the box below.")}
                  </p>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder={tr("dep_delete_placeholder", "Type here...")}
                    className="w-full p-3 rounded-lg bg-white dark:bg-black border border-gray-300 dark:border-gray-700 text-black dark:text-white text-sm outline-none focus:border-red-500 font-mono"
                    autoFocus
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowDeleteModal(false)}
                    className="flex-1 py-3 rounded-xl font-bold bg-gray-100 dark:bg-[#222] text-black dark:text-white hover:bg-gray-200 dark:hover:bg-[#333] transition-colors cursor-pointer"
                  >
                    {tr("btn_cancel", "Cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={!isDeleteConfirmed}
                    className="flex-1 py-3 rounded-xl font-bold bg-red-600 text-white dark:text-black hover:bg-red-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {tr("dep_btn_delete", "Delete")}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
