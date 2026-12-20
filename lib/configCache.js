import fs from "fs";
import path from "path";

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_BACKOFF_MS = 20 * 60 * 1000;

export function createConfigCache({
  cacheFilePath,
  ttlMs = DEFAULT_TTL_MS,
  backoffMs = DEFAULT_BACKOFF_MS,
  fetchRemote,
}) {
  let memoryCache = null;
  let lastLoadedAt = 0;
  let backoffUntil = 0;
  let inflight = null;
  let queuedForceRefresh = false;

  function readDisk() {
    try {
      if (!fs.existsSync(cacheFilePath)) return null;
      const raw = JSON.parse(fs.readFileSync(cacheFilePath, "utf8"));
      if (raw && typeof raw === "object" && "data" in raw) {
        lastLoadedAt = Number(raw.savedAt || 0);
        return raw.data;
      }
      return raw;
    } catch {
      return null;
    }
  }

  function writeDisk(data) {
    try {
      fs.mkdirSync(path.dirname(cacheFilePath), { recursive: true });
      const tmp = `${cacheFilePath}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ savedAt: Date.now(), data }, null, 2),
        "utf8"
      );
      fs.renameSync(tmp, cacheFilePath);
    } catch {}
  }

  function getSync() {
    if (memoryCache !== null) return memoryCache;
    const diskData = readDisk();
    if (diskData !== null) {
      memoryCache = diskData;
      return memoryCache;
    }
    return null;
  }

  async function refresh({ force = false } = {}) {
    const now = Date.now();
    if (!force && memoryCache !== null && now - lastLoadedAt < ttlMs) {
      return memoryCache;
    }
    if (!force && now < backoffUntil) {
      return getSync();
    }
    if (inflight) {
      if (force) queuedForceRefresh = true;
      return inflight;
    }

    inflight = (async () => {
      try {
        const fresh = await fetchRemote();
        if (fresh !== undefined && fresh !== null) {
          memoryCache = fresh;
          lastLoadedAt = Date.now();
          backoffUntil = 0;
          writeDisk(fresh);
        }
        return memoryCache;
      } catch (err) {
        const status = err?.status || err?.code;
        if (status === 429 || status === 403) {
          backoffUntil = Date.now() + backoffMs;
        } else {
          backoffUntil = Date.now() + Math.min(backoffMs, 10 * 60 * 1000);
        }
        return getSync();
      } finally {
        inflight = null;
        if (queuedForceRefresh) {
          queuedForceRefresh = false;
          refresh({ force: true }).catch(() => {});
        }
      }
    })();

    return inflight;
  }

  function setLocal(nextData) {
    memoryCache = nextData;
    lastLoadedAt = Date.now();
    writeDisk(nextData);
  }

  function startBackgroundSync() {
    const jitterMs = Math.floor(Math.random() * 60 * 1000);
    const timer = setInterval(() => {
      refresh().catch(() => {});
    }, ttlMs + jitterMs);
    if (typeof timer.unref === "function") timer.unref();
    return () => clearInterval(timer);
  }

  return { getSync, refresh, setLocal, startBackgroundSync };
}
