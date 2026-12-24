const { handleStickerExportPayload } = require('./commands/mention');

const DEFAULT_POLL_MS = 20000;
const BATCH_LIMIT = 5;

function getSupabaseConfig() {
    const url = String(
        process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || ''
    )
        .trim()
        .replace(/\/+$/, '');
    const key = String(
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
            process.env.SUPABASE_SERVICE_KEY ||
            ''
    ).trim();
    return { url, key };
}

function getOwnerNumbersFilter(sock) {
    const fromEnv = String(process.env.STICKER_OWNER_NUMBERS || '')
        .split(',')
        .map((n) => n.replace(/\D/g, ''))
        .filter((n) => n.length >= 7);

    const fromSock = String(sock?.user?.id || sock?.user?.jid || '')
        .split('@')[0]
        .split(':')[0]
        .replace(/\D/g, '');

    const merged = Array.from(new Set([...fromEnv, ...(fromSock ? [fromSock] : [])]));
    return merged;
}

async function sbFetch(url, key, path, init = {}) {
    const res = await fetch(`${url}/rest/v1/${path}`, {
        ...init,
        headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            ...(init.headers || {}),
        },
    });
    if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Supabase REST ${res.status}: ${body || res.statusText}`);
    }
    const text = await res.text().catch(() => '');
    return text ? JSON.parse(text) : null;
}

async function claimRow(url, key, id) {
    const rows = await sbFetch(
        url,
        key,
        `sticker_export_queue?id=eq.${encodeURIComponent(id)}&status=eq.pending`,
        {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ status: 'processing' }),
        }
    );
    return Array.isArray(rows) && rows.length > 0;
}

async function updateRowStatus(url, key, id, status, extra = {}) {
    await sbFetch(
        url,
        key,
        `sticker_export_queue?id=eq.${encodeURIComponent(id)}`,
        {
            method: 'PATCH',
            body: JSON.stringify({ status, ...extra }),
        }
    );
}

async function processPendingExports(sock) {
    const { url, key } = getSupabaseConfig();
    if (!url || !key || !sock?.user) return;

    const ownerNumbers = getOwnerNumbersFilter(sock);
    const ownerFilter =
        ownerNumbers.length > 0
            ? `&owner_number=in.(${ownerNumbers.map((n) => `"${n}"`).join(',')})`
            : '';

    const query =
        `sticker_export_queue?status=eq.pending${ownerFilter}` +
        `&order=created_at.asc&limit=${BATCH_LIMIT}`;

    const rows = await sbFetch(url, key, query, { cache: 'no-store' });
    if (!Array.isArray(rows) || rows.length === 0) return;

    for (const row of rows) {
        const claimed = await claimRow(url, key, row.id).catch(() => false);
        if (!claimed) continue;

        try {
            const payload = {
                ownerNumber: row.owner_number,
                category: row.category,
                packname: row.packname,
                author: row.author,
                stickers: Array.isArray(row.stickers) ? row.stickers : [],
            };

            const result = await handleStickerExportPayload(sock, payload);
            await updateRowStatus(url, key, row.id, 'sent', {
                sent_count: Number(result?.sent || 0),
                processed_at: new Date().toISOString(),
            });
        } catch (err) {
            console.error('[stickerExportQueue] job failed:', row.id, err?.message || err);
            await updateRowStatus(url, key, row.id, 'failed', {
                error_message: String(err?.message || err).slice(0, 500),
                processed_at: new Date().toISOString(),
            }).catch(() => {});
        }
    }
}

function startStickerExportQueueWorker(sock, options = {}) {
    const intervalMs = Math.max(5000, Number(options.intervalMs) || DEFAULT_POLL_MS);
    let running = false;
    let stopped = false;

    const tick = async () => {
        if (stopped || running) return;
        running = true;
        try {
            await processPendingExports(sock);
        } catch (err) {
            console.warn('[stickerExportQueue] poll error:', err?.message || err);
        } finally {
            running = false;
        }
    };

    const initialTimer = setTimeout(tick, 2500);
    const interval = setInterval(tick, intervalMs);

    return () => {
        stopped = true;
        clearTimeout(initialTimer);
        clearInterval(interval);
    };
}

module.exports = {
    processPendingExports,
    startStickerExportQueueWorker,
};
