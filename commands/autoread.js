const fs = require('fs');
const path = require('path');

let getCurrentStyle = () => 2;
let getCurrentFont = () => 1;
let applyFont = (text) => text;

try {
    const menuStyleMod = require('./menustyle');
    if (typeof menuStyleMod.getCurrentStyle === 'function') {
        getCurrentStyle = menuStyleMod.getCurrentStyle;
    }
} catch (e) {}

try {
    const menuFontMod = require('./menufont');
    if (typeof menuFontMod.getCurrentFont === 'function') {
        getCurrentFont = menuFontMod.getCurrentFont;
    }
    if (typeof menuFontMod.applyFont === 'function') {
        applyFont = menuFontMod.applyFont;
    }
} catch (e) {}

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'autoread.json');

const DEFAULT_CONFIG = {
    enabled: false,
    style: 'viewed', // 'blue_tick_only' | 'viewed'
    markViewed: true,
    mode: 'all', // 'all' | 'groups' | 'dms'
    filterType: 'include', // 'include' | 'exclude'
    includeMode: true,
    numberList: [],
    includeNumbers: [],
    excludeNumbers: [],
};

function normalizeDigits(val) {
    return String(val || '').replace(/\D/g, '');
}

function cleanNumberArray(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(
        new Set(
            arr
                .map((n) => normalizeDigits(n))
                .filter((n) => n.length >= 7)
        )
    );
}

function normalizeAutoreadConfig(raw = {}) {
    const filterType =
        raw.filterType === 'exclude'
            ? 'exclude'
            : raw.filterType === 'include'
                ? 'include'
                : typeof raw.includeMode === 'boolean'
                    ? (raw.includeMode ? 'include' : 'exclude')
                    : 'include';

    const legacyList = cleanNumberArray(raw.numberList);
    const rawInclude = cleanNumberArray(raw.includeNumbers);
    const rawExclude = cleanNumberArray(raw.excludeNumbers);

    const includeNumbers =
        rawInclude.length > 0 || Array.isArray(raw.includeNumbers)
            ? rawInclude
            : (filterType === 'include' ? legacyList : []);

    const excludeNumbers =
        rawExclude.length > 0 || Array.isArray(raw.excludeNumbers)
            ? rawExclude
            : (filterType === 'exclude' ? legacyList : []);

    const style =
        raw.style === 'blue_tick_only' || raw.markViewed === false
            ? 'blue_tick_only'
            : 'viewed';

    const mode = ['all', 'groups', 'dms'].includes(raw.mode)
        ? raw.mode
        : 'all';

    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CONFIG.enabled,
        style,
        markViewed: style === 'viewed',
        mode,
        filterType,
        includeMode: filterType === 'include',
        numberList: filterType === 'include' ? includeNumbers : excludeNumbers,
        includeNumbers,
        excludeNumbers,
    };
}

function readAutoreadConfig() {
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            return normalizeAutoreadConfig(parsed);
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function isAutoreadEnabled() {
    return Boolean(readAutoreadConfig().enabled);
}

function saveAutoreadConfig(nextConfig) {
    const normalized = normalizeAutoreadConfig(nextConfig);
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
    return normalized;
}

function buildStyledMessage(sections, styleOverride = null, fontOverride = null) {
    const styleId = Number(styleOverride || getCurrentStyle() || 2);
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
    else if (styleId === 2 || !styleId) fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
    else if (styleId === 3) fullMessage += `╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
    else if (styleId === 4) fullMessage += `╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
    else if (styleId === 5) fullMessage += `╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
    else if (styleId === 6) fullMessage += `╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
    else if (styleId === 7) fullMessage += `╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
    else fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;

    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage
            .split(/(https?:\/\/\S+)/g)
            .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
            .join('');
    } catch (e) {}

    return fullMessage;
}

function formatStatusCard(config) {
    const cfg = normalizeAutoreadConfig(config);
    const styleLabel =
        cfg.style === 'blue_tick_only' ? 'Blue Tick Only' : 'Mark as Viewed';
    const modeLabel =
        cfg.mode === 'groups'
            ? 'Groups Only'
            : cfg.mode === 'dms'
                ? 'DMs Only'
                : 'All Chats';
    const filterLabel =
        cfg.filterType === 'exclude' ? 'Exclude' : 'Include';
    const activeNums =
        cfg.filterType === 'exclude' ? cfg.excludeNumbers : cfg.includeNumbers;

    return buildStyledMessage([
        {
            title: 'AUTO-READ SETTINGS',
            lines: [
                `⚡ Status: ${cfg.enabled ? 'Enabled' : 'Disabled'}`,
                `👁️ Receipt Style: ${styleLabel}`,
                `💬 Read Mode: ${modeLabel}`,
                `📋 Filter Type: ${filterLabel}`,
                `🔢 Active Numbers: ${activeNums.length ? activeNums.map((n) => `+${n}`).join(', ') : 'None'}`,
            ],
        },
    ]);
}

function extractSenderNumber(msg, remoteJid) {
    const rawSender = msg?.key?.participant || remoteJid || '';
    const userPart = String(rawSender).split('@')[0].split(':')[0];
    return normalizeDigits(userPart);
}

function matchesMode(remoteJid, mode) {
    const isGroup = String(remoteJid || '').endsWith('@g.us');
    if (mode === 'groups') return isGroup;
    if (mode === 'dms') return !isGroup;
    return true;
}

function matchesFilter(senderNumber, cfg) {
    if (cfg.filterType === 'include') {
        if (!cfg.includeNumbers.length) return false;
        return senderNumber ? cfg.includeNumbers.includes(senderNumber) : false;
    }

    if (!cfg.excludeNumbers.length) return true;
    return senderNumber ? !cfg.excludeNumbers.includes(senderNumber) : true;
}

async function handleAutoreadMessage(sock, msg, overrideConfig = null) {
    try {
        if (!sock || !msg?.key || msg.key.fromMe) return false;

        const remoteJid = msg.key.remoteJid || '';
        if (!remoteJid || remoteJid === 'status@broadcast') return false;

        const cfg = overrideConfig
            ? normalizeAutoreadConfig(overrideConfig)
            : readAutoreadConfig();

        if (!cfg.enabled) return false;
        if (!matchesMode(remoteJid, cfg.mode)) return false;

        const senderNumber = extractSenderNumber(msg, remoteJid);
        if (!matchesFilter(senderNumber, cfg)) return false;

        if (cfg.style === 'viewed') {
            if (typeof sock.readMessages === 'function') {
                await sock.readMessages([msg.key]);
                return true;
            }
        }

        const participant = msg.key.participant || undefined;
        if (typeof sock.sendReceipt === 'function') {
            await sock.sendReceipt(remoteJid, participant, [msg.key.id], 'read');
            return true;
        }

        if (typeof sock.readMessages === 'function') {
            await sock.readMessages([msg.key]);
            return true;
        }

        return false;
    } catch (e) {
        return false;
    }
}

async function handleAutoread(sock, message, overrideConfig = null) {
    return handleAutoreadMessage(sock, message, overrideConfig);
}

async function autoreadCommand(sock, chatId, message, args = [], userArgs = []) {
    const current = readAutoreadConfig();
    const first = String((userArgs[0] || args[0] || '')).toLowerCase().trim();
    const second = String((userArgs[1] || args[1] || '')).toLowerCase().trim();

    if (!first || first === 'status') {
        const card = formatStatusCard(current);
        await sock.sendMessage(chatId, { text: card }, { quoted: message });
        return;
    }

    if (first === 'on' || first === 'enable') {
        const updated = saveAutoreadConfig({ ...current, enabled: true });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    if (first === 'off' || first === 'disable') {
        const updated = saveAutoreadConfig({ ...current, enabled: false });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    if (first === 'bluetick' || first === 'blue_tick_only' || first === 'unread') {
        const updated = saveAutoreadConfig({
            ...current,
            enabled: true,
            style: 'blue_tick_only',
            markViewed: false,
        });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    if (first === 'viewed' || first === 'markviewed' || first === 'read') {
        const updated = saveAutoreadConfig({
            ...current,
            enabled: true,
            style: 'viewed',
            markViewed: true,
        });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    if (first === 'style') {
        const nextStyle =
            second === 'blue' || second === 'bluetick' || second === 'blue_tick_only'
                ? 'blue_tick_only'
                : 'viewed';
        const updated = saveAutoreadConfig({
            ...current,
            style: nextStyle,
            markViewed: nextStyle === 'viewed',
        });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    if (first === 'mode' && ['all', 'groups', 'dms'].includes(second)) {
        const updated = saveAutoreadConfig({ ...current, mode: second });
        await sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated) },
            { quoted: message }
        );
        return;
    }

    const helpText = buildStyledMessage([
        {
            title: 'AUTO-READ COMMANDS',
            lines: [
                '• .autoread on / off',
                '• .autoread bluetick (Blue Tick Only)',
                '• .autoread viewed (Mark as Viewed)',
                '• .autoread mode <all|groups|dms>',
                '• .autoread status',
            ],
        },
    ]);
    await sock.sendMessage(chatId, { text: helpText }, { quoted: message });
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeAutoreadConfig,
    readAutoreadConfig,
    isAutoreadEnabled,
    saveAutoreadConfig,
    buildStyledMessage,
    formatStatusCard,
    handleAutoreadMessage,
    handleAutoread,
    autoreadCommand,
};
