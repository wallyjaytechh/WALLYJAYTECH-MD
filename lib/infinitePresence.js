const SWITCH_INTERVAL_MS = 5000;

// chatId -> { chatId, targets, sock, typingCheck, recordCheck, currentMode, intervalId }
const sessions = new Map();

async function sendPresence(sock, targets, state) {
    if (!sock || typeof sock.sendPresenceUpdate !== 'function') return;
    for (const jid of targets) {
        try { await sock.presenceSubscribe?.(jid); } catch (e) {}
        try { await sock.sendPresenceUpdate('available', jid); } catch (e) {}
        try { await sock.sendPresenceUpdate(state, jid); } catch (e) {}
    }
}

async function sendPaused(sock, targets) {
    if (!sock || typeof sock.sendPresenceUpdate !== 'function') return;
    for (const jid of targets) {
        try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
    }
}

function getActiveModes(session) {
    const typingOn = typeof session.typingCheck === 'function' && Boolean(session.typingCheck());
    const recordOn = typeof session.recordCheck === 'function' && Boolean(session.recordCheck());
    return { typingOn, recordOn };
}

async function tickSession(chatId) {
    const session = sessions.get(chatId);
    if (!session) return;

    const { typingOn, recordOn } = getActiveModes(session);

    if (!typingOn && !recordOn) {
        stopChat(chatId, session.sock);
        return;
    }

    if (typingOn && recordOn) {
        session.currentMode = session.currentMode === 'composing' ? 'recording' : 'composing';
    } else if (typingOn) {
        session.currentMode = 'composing';
    } else {
        session.currentMode = 'recording';
    }

    await sendPresence(session.sock, session.targets, session.currentMode);
}

function stopChat(chatId, sock = null) {
    const session = sessions.get(chatId);
    if (!session) return false;
    if (session.intervalId) clearInterval(session.intervalId);
    sessions.delete(chatId);
    sendPaused(sock || session.sock, session.targets).catch(() => {});
    return true;
}

async function startMode(sock, chatId, targets, mode, isStillActiveFn) {
    if (!chatId || !Array.isArray(targets) || !targets.length) return false;

    let session = sessions.get(chatId);
    if (!session) {
        session = {
            chatId,
            targets: Array.from(new Set(targets)),
            sock,
            typingCheck: null,
            recordCheck: null,
            currentMode: null,
            intervalId: null,
        };
        sessions.set(chatId, session);
    } else {
        session.sock = sock || session.sock;
        session.targets = Array.from(new Set([...session.targets, ...targets]));
    }

    if (mode === 'composing') {
        session.typingCheck = isStillActiveFn;
    } else if (mode === 'recording') {
        session.recordCheck = isStillActiveFn;
    }

    if (!session.intervalId) {
        session.currentMode = mode;
        await sendPresence(session.sock, session.targets, session.currentMode);
        session.intervalId = setInterval(() => {
            tickSession(chatId).catch(() => {});
        }, SWITCH_INTERVAL_MS);
    }

    return true;
}

function stopMode(chatId, mode, sock = null) {
    const session = sessions.get(chatId);
    if (!session) return false;

    if (mode === 'composing') session.typingCheck = null;
    if (mode === 'recording') session.recordCheck = null;

    const { typingOn, recordOn } = getActiveModes(session);
    if (!typingOn && !recordOn) {
        return stopChat(chatId, sock || session.sock);
    }

    // Immediately switch to the remaining active mode
    session.currentMode = typingOn ? 'composing' : 'recording';
    sendPresence(sock || session.sock, session.targets, session.currentMode).catch(() => {});
    return true;
}

function stopAllForMode(mode, sock = null) {
    let count = 0;
    for (const chatId of Array.from(sessions.keys())) {
        const session = sessions.get(chatId);
        const hadMode = mode === 'composing' ? Boolean(session?.typingCheck) : Boolean(session?.recordCheck);
        if (hadMode) {
            stopMode(chatId, mode, sock);
            count++;
        }
    }
    return count;
}

function getActiveCount(mode) {
    let count = 0;
    for (const session of sessions.values()) {
        if (mode === 'composing' && typeof session.typingCheck === 'function' && session.typingCheck()) count++;
        if (mode === 'recording' && typeof session.recordCheck === 'function' && session.recordCheck()) count++;
    }
    return count;
}

module.exports = {
    startMode,
    stopMode,
    stopAllForMode,
    getActiveCount,
};
