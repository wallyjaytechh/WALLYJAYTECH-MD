/**
 * WALLYJAYTECH-MD - A WhatsApp Bot
 * Auto-React Command - Professional reaction system
 * Features: Include/Exclude numbers | Bulk add | Full emoji keyboard | LID support | Supabase sync | Multi-language
 */

const fs = require('fs');
const path = require('path');
const {
    DEFAULT_STATUS_EMOJI,
    resolveStatusEmoji,
} = require('./autostatusEmojis');
const {
    SUPPORTED_LANGUAGES,
    isRtlLang,
    getAutoreactText,
    resolveAutoreactSubcommand,
} = require('../language/autoreact_lang');

let getCurrentStyle = () => 1;
let getCurrentFont = () => 1;
let applyFont = (text) => text;

try {
    const menuStyleMod = require('../commands/menustyle');
    if (typeof menuStyleMod.getCurrentStyle === 'function') getCurrentStyle = menuStyleMod.getCurrentStyle;
} catch (e) {}

try {
    const menuFontMod = require('../commands/menufont');
    if (typeof menuFontMod.getCurrentFont === 'function') getCurrentFont = menuFontMod.getCurrentFont;
    if (typeof menuFontMod.applyFont === 'function') applyFont = menuFontMod.applyFont;
} catch (e) {}

let langManager = null;
try { langManager = require('../language/manager'); } catch (e) {}

let botSettings = {};
try { botSettings = require('../settings'); } catch (e) {}

let isAutoreadEnabled = () => false;
try {
    const autoreadMod = require('../commands/autoread');
    if (typeof autoreadMod.isAutoreadEnabled === 'function') {
        isAutoreadEnabled = autoreadMod.isAutoreadEnabled;
    }
} catch (e) {}

const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

const DEFAULT_CHANNEL_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const channelDefaultOnlyCache = new Map();
const CHANNEL_DEFAULT_CACHE_MS = 60 * 60 * 1000;

function isChannelMarkedDefaultOnly(chatId) {
    if (!chatId) return false;
    const expiresAt = channelDefaultOnlyCache.get(chatId);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
        channelDefaultOnlyCache.delete(chatId);
        return false;
    }
    return true;
}

function pickDefaultChannelEmoji(excludeEmoji = '') {
    const pool = DEFAULT_CHANNEL_EMOJIS.filter((e) => e !== excludeEmoji);
    const list = pool.length > 0 ? pool : DEFAULT_CHANNEL_EMOJIS;
    return list[Math.floor(Math.random() * list.length)];
}

function applyRtlDirection(text, rtl = false) {
    if (!rtl || !text) return text;
    return String(text)
        .split('\n')
        .map((line) => (line.trim() ? `${RLM}${line}` : line))
        .join('\n');
}

function resolveActiveLang(sock = null, message = null) {
    try {
        const rawSender = message?.key?.participant || message?.key?.remoteJid || '';
        const senderDigits = String(rawSender).split('@')[0].split(':')[0];
        if (langManager) {
            if (typeof langManager.getLastSelectedLanguage === 'function') {
                const lastLang = langManager.getLastSelectedLanguage(senderDigits);
                if (lastLang && SUPPORTED_LANGUAGES[String(lastLang).toLowerCase()]) {
                    return String(lastLang).toLowerCase();
                }
            }
            if (typeof langManager.getUserLanguage === 'function' && senderDigits) {
                const userLang = langManager.getUserLanguage(senderDigits);
                if (userLang && SUPPORTED_LANGUAGES[String(userLang).toLowerCase()]) {
                    return String(userLang).toLowerCase();
                }
            }
        }
    } catch (e) {}
    const fallback = String(
        sock?.slotMeta?.language || botSettings?.botLanguage || process.env.BOT_LANGUAGE || 'en'
    ).toLowerCase();
    return SUPPORTED_LANGUAGES[fallback] ? fallback : 'en';
}

function buildStyledMessage(sections, styleOverride = null, fontOverride = null, langCode = 'en') {
    const styleId = Number(styleOverride || getCurrentStyle() || 1);
    const rtl = isRtlLang(langCode);
    let fullMessage = '';

    for (const section of sections) {
        const safeLines = (section.lines || []).map((line) => String(line || '').trim());
        if (styleId === 1) {
            if (rtl) {
                fullMessage += `╮──◆「 *${section.title}* 」◆\n┤\n`;
                for (const line of safeLines) fullMessage += `┤◇ ${line}\n`;
                fullMessage += `┤\n╯─┴─★─☆─♪♪─◆\n\n`;
            } else {
                fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
                for (const line of safeLines) fullMessage += `├◇ ${line}\n`;
                fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
            }
        } else if (styleId === 2) {
            if (rtl) {
                fullMessage += `◈──────────────────────◈\n*${section.title}*\n◈──────────────────────◈\n\n`;
                for (const line of safeLines) fullMessage += `▤ ${line}\n`;
                fullMessage += `◈──────────────────────◈\n\n`;
            } else {
                fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
                for (const line of safeLines) fullMessage += `▤ ${line}\n`;
                fullMessage += `◈──────────────────────◈\n\n`;
            }
        } else if (styleId === 3) {
            if (rtl) {
                fullMessage += `╗══════════════════╔\n║ *${section.title}*\n║ ══════════════════\n`;
                for (const line of safeLines) fullMessage += `║ ${line}\n`;
                fullMessage += `╝══════════════════╚\n\n`;
            } else {
                fullMessage += `╔══════════════════╗\n║ *${section.title}*\n║ ══════════════════\n`;
                for (const line of safeLines) fullMessage += `║ ${line}\n`;
                fullMessage += `╚══════════════════╝\n\n`;
            }
        } else if (styleId === 4) {
            if (rtl) {
                fullMessage += `╮──〔 *${section.title}* 〕─┈꧁𓊉\n║     ╮──────────────┈❀\n`;
                for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
                fullMessage += `║     ╯──────────────┈❀\n╯───────────────────┈꧁𓊉\n\n`;
            } else {
                fullMessage += `╭──〔 *${section.title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
                for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
                fullMessage += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n`;
            }
        } else if (styleId === 5) {
            if (rtl) {
                fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╮──────────●●◀\n`;
                for (const line of safeLines) fullMessage += `┊ ${line}\n`;
                fullMessage += `╯──────·••─────•────●○\n\n`;
            } else {
                fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
                for (const line of safeLines) fullMessage += `┊ ${line}\n`;
                fullMessage += `╰──────·••─────•────●○\n\n`;
            }
        } else if (styleId === 6) {
            if (rtl) {
                fullMessage += `╮──〈 *${section.title}* 〉──💕⃝🕊️\n`;
                for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
                fullMessage += `╯────────────────✌︎㋡\n\n`;
            } else {
                fullMessage += `╭──〈 *${section.title}* 〉──💕⃝🕊️\n`;
                for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
                fullMessage += `╰────────────────✌︎㋡\n\n`;
            }
        } else if (styleId === 7) {
            if (rtl) {
                fullMessage += `${RLI}╗══════════════════❥❥❥${PDI}\n✧  *${section.title}*\n${RLI}╝══════════════════❥❥❥${PDI}\n`;
                for (const line of safeLines) fullMessage += `✧  ${line}\n`;
                fullMessage += `\n`;
            } else {
                fullMessage += `╔══════════════════❥❥❥\n✧  *${section.title}*\n╚══════════════════❥❥❥\n`;
                for (const line of safeLines) fullMessage += `✧  ${line}\n`;
                fullMessage += `\n`;
            }
        } else {
            fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
            for (const line of safeLines) fullMessage += `├◇ ${line}\n`;
            fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
        }
    }

    if (styleId === 1) {
        fullMessage += rtl
            ? `╮──◆「 *WALLYJAYTECH-MD* 」◆\n╯───★─☆─♪♪─◆`
            : `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    } else if (styleId === 2) {
        fullMessage += rtl
            ? `◈──────────────────────◈\n*WALLYJAYTECH-MD*\n◈──────────────────────◈`
            : `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;
    } else if (styleId === 3) {
        fullMessage += rtl
            ? `╗══════════════════╔\n║ *WALLYJAYTECH-MD*\n╝══════════════════╚`
            : `╔══════════════════╗\n║ *WALLYJAYTECH-MD*\n╚══════════════════╝`;
    } else if (styleId === 4) {
        fullMessage += rtl
            ? `╮─〔 *WALLYJAYTECH-MD* 〕──┈꧁𓊉\n╯─────────────────┈꧁𓊉`
            : `╭─〔 *WALLYJAYTECH-MD* 〕──┈𓊉꧂\n╰─────────────────┈𓊉꧂`;
    } else if (styleId === 5) {
        fullMessage += rtl
            ? `╮──────────●●◀\n┊ *WALLYJAYTECH-MD*\n╯──────·••─────•────●○`
            : `╭──────────●●➤\n┊ *WALLYJAYTECH-MD*\n╰──────·••─────•────●○`;
    } else if (styleId === 6) {
        fullMessage += rtl
            ? `╮──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╯──────────────✌︎㋡`
            : `╭──〈 *WALLYJAYTECH-MD* 〉──💕⃝🕊️\n╰──────────────✌︎㋡`;
    } else if (styleId === 7) {
        fullMessage += rtl
            ? `${RLI}╗══════════════════❥❥❥${PDI}\n✧  *WALLYJAYTECH-MD*\n${RLI}╝══════════════════❥❥❥${PDI}`
            : `╔══════════════════❥❥❥\n✧  *WALLYJAYTECH-MD*\n╚══════════════════❥❥❥`;
    } else fullMessage += `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;

    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage
            .split(/(https?:\/\/\S+)/g)
            .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
            .join('');
    } catch (e) {}

    return applyRtlDirection(fullMessage, rtl);
}

const reactionEmojis = [
    // Smileys & Emotion
    '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩',
    '😘', '😗', '☺️', '😚', '😙', '🥲', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔',
    '🤐', '🤨', '😐', '😑', '😶', '😶‍🌫️', '😏', '😒', '🙄', '😬', '😮‍💨', '🤥', '😌', '😔', '😪', '🤤',
    '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '😵‍💫', '🤯', '🤠', '🥳', '🥸',
    '😎', '🤓', '🧐', '😕', '😟', '🙁', '☹️', '😮', '😯', '😲', '😳', '🥺', '😦', '😧', '😨', '😰',
    '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈',
    '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖', '😺', '😸', '😹', '😻', '😼',
    '😽', '🙀', '😿', '😾', '🙈', '🙉', '🙊',
    // Hearts
    '💋', '💌', '💘', '💝', '💖', '💗', '💓', '💞', '💕', '💟', '❣️', '💔', '❤️‍🔥', '❤️‍🩹', '❤️', '🧡',
    '💛', '💚', '💙', '💜', '🤎', '🖤', '🤍',
    // Hands & Body
    '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👈', '👉',
    '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏',
    '✍️', '💅', '🤳', '💪', '🦾', '🦵', '🦿', '🦶', '👂', '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁️',
    '👅', '👄', '👶', '🧒', '👦', '👧', '🧑', '👱', '👨', '🧔', '👩', '🧓', '👴', '👵', '🙍', '🙎',
    '🙅', '🙆', '💁', '🙋', '🧏', '🙇', '🤦', '🤷', '👮', '🕵️', '💂', '🥷', '👷', '🤴', '👸', '👳',
    '👲', '🧕', '🤵', '👰', '🤰', '🤱', '👼', '🎅', '🤶', '🦸', '🦹', '🧙', '🧚', '🧛', '🧜', '🧝',
    '🧞', '🧟', '💆', '💇', '🚶', '🧍', '🧎', '🏃', '💃', '🕺', '🕴️', '👯', '🧖', '🧗', '🤸', '⛹️',
    '🏋️', '🚴', '🚵', '🤼', '🤽', '🤾', '🤺', '⛷️', '🏂', '🏄', '🚣', '🏊', '🤿', '🧘', '🛀', '🛌',
    // People & Family
    '👨‍👩‍👦', '👨‍👩‍👧', '👨‍👩‍👧‍👦', '👨‍👩‍👦‍👦', '👨‍👩‍👧‍👧', '👨‍👨‍👦', '👨‍👨‍👧', '👨‍👨‍👧‍👦', '👨‍👨‍👦‍👦', '👨‍👨‍👧‍👧', '👩‍👩‍👦', '👩‍👩‍👧', '👩‍👩‍👧‍👦', '👩‍👩‍👦‍👦', '👩‍👩‍👧‍👧', '👨‍👦', '👨‍👦‍👦', '👨‍👧', '👨‍👧‍👦', '👨‍👧‍👧', '👩‍👦', '👩‍👦‍👦', '👩‍👧', '👩‍👧‍👦', '👩‍👧‍👧',
    // Animals & Nature
    '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🙈',
    '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴',
    '🦄', '🐝', '🪱', '🐛', '🦋', '🐌', '🐞', '🐜', '🪰', '🪲', '🪳', '🦟', '🦗', '🕷️', '🦂', '🐢',
    '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🐠', '🐟', '🐡', '🐬', '🦈', '🐳', '🐋', '🐊',
    '🦭', '🦧', '🐘', '🦣', '🦏', '🦛', '🐪', '🐫', '🦒', '🦘', '🦬', '🐃', '🐂', '🐄', '🐎', '🐖',
    '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐕‍🦺', '🐈', '🐈‍⬛', '🐓', '🦃', '🦤', '🦚', '🦜',
    '🦢', '🦩', '🕊️', '🐇', '🦫', '🦔', '🦇', '🐻‍❄️', '🐿️', '🦥', '🦦', '🦨', '🐾', '🐉', '🐲',
    '🌵', '🎄', '🌲', '🌳', '🌴', '🪹', '🪺', '🪵', '🌱', '🌿', '☘️', '🍀', '🎍', '🪴', '🎋', '🍃',
    '🍂', '🍁', '🍄', '🐚', '🪨', '🌾', '💐', '🌷', '🌹', '🥀', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝',
    '🌛', '🌜', '🌚', '🌕', '🌖', '🌗', '🌘', '🌑', '🌒', '🌓', '🌔', '🌙', '🌎', '🌍', '🌏', '🪐',
    '💫', '⭐', '🌟', '✨', '⚡', '☄️', '💥', '🔥', '🌪️', '🌈', '☀️', '🌤️', '⛅', '🌥️', '☁️', '🌦️',
    '🌧️', '⛈️', '🌩️', '🌨️', '❄️', '☃️', '⛄', '🌬️', '💨', '💧', '💦', '☔', '☂️', '🌊', '🌫️',
    // Food & Drink
    '🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥',
    '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🫑', '🌽', '🥕', '🫒', '🧄', '🧅', '🥔', '🍠',
    '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈', '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🦴',
    '🌭', '🍔', '🍟', '🍕', '🫓', '🥪', '🥙', '🧆', '🌮', '🌯', '🫔', '🥗', '🥘', '🫕', '🥫', '🍝',
    '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🦪', '🍤', '🍙', '🍚', '🍘', '🍥', '🥠', '🥮', '🍢', '🍡',
    '🍧', '🍨', '🍦', '🥧', '🧁', '🍰', '🎂', '🍮', '🍭', '🍬', '🍫', '🍿', '🍩', '🍪', '🌰', '🥜',
    '🍯', '🥛', '🍼', '🫖', '☕', '🍵', '🧃', '🥤', '🧋', '🍶', '🍺', '🍻', '🥂', '🍷', '🥃', '🍸',
    '🍹', '🧉', '🍾', '🧊', '🥄', '🍴', '🍽️', '🥣', '🥡', '🥢', '🧂',
    // Activities & Sports
    '⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏉', '🥏', '🎱', '🪀', '🏓', '🏸', '🏒', '🏑', '🥍',
    '🏏', '🪃', '🥅', '⛳', '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🎽', '🛹', '🛼', '🛷', '⛸️', '🥌',
    '🎿', '⛷️', '🏂', '🪂', '🏋️', '🤼', '🤸', '🤺', '⛹️', '🤾', '🏌️', '🏇', '🧘', '🏄', '🏊', '🤽',
    '🚣', '🧗', '🚵', '🚴', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '🏵️', '🎗️', '🎫', '🎟️', '🎪', '🤹',
    '🎭', '🩰', '🎨', '🎬', '🎤', '🎧', '🎷', '🎸', '🎹', '🎺', '🎻', '🪕', '🥁', '🪘', '🎮', '👾',
    '🎯', '🎲', '♟️', '🕹️', '🎰', '🎳', '🧩', '🪅', '🪆', '🧿',
    // Travel & Places
    '🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🏍️', '🛵',
    '🚲', '🛴', '🛹', '🦼', '🦽', '🦯', '🚨', '🚔', '🚍', '🚘', '🚖', '🚡', '🚠', '🚟', '🚃', '🚋',
    '🚞', '🚝', '🚄', '🚅', '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫', '🛬', '🛩️', '💺', '🛰️',
    '🚀', '🛸', '🚁', '🛶', '⛵', '🚤', '🛥️', '🛳️', '⛴️', '🚢', '⚓', '🪝', '🚧', '⛽', '🚏', '🚦',
    '🚥', '🗺️', '🗿', '🗽', '🗼', '🏰', '🏯', '🏟️', '🎡', '🎢', '🎠', '🏖️', '🏝️', '🏜️', '🌋', '⛰️',
    '🏔️', '🗻', '🏕️', '🏠', '🏡', '🏘️', '🏚️', '🏗️', '🏢', '🏬', '🏣', '🏤', '🏥', '🏦', '🏨', '🏩',
    '🏪', '🏫', '🏛️', '⛪', '🕌', '🕍', '🛕', '🕋', '⛩️', '🛤️', '🛣️', '🗾', '🎑', '🏞️', '🌅', '🌄',
    '🌠', '🎇', '🎆', '🌇', '🌆', '🏙️', '🌃', '🌌', '🌉', '🌁',
    // Objects
    '⌚', '📱', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '🕹️', '🗜️', '💽', '💾', '💿', '📀', '📼', '📷',
    '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠', '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️',
    '⏲️', '⏰', '🕰️', '⌛', '📡', '🔋', '🔌', '💡', '🔦', '🕯️', '🪔', '🧯', '🛢️', '💸', '💵', '💴',
    '💶', '💷', '🪙', '💰', '💳', '💎', '⚖️', '🪜', '🧰', '🪛', '🔧', '🔨', '⚒️', '🛠️', '⛏️', '🪚',
    '🔩', '⚙️', '🪤', '🧱', '⛓️', '🧲', '🔫', '💣', '🧨', '🪓', '🔪', '🗡️', '⚔️', '🛡️', '🚬', '⚰️',
    '🪦', '⚱️', '🏺', '🔮', '📿', '🧿', '🪬', '💈', '⚗️', '🔭', '🔬', '🕳️', '🩻', '🩹', '🩺', '💊',
    '💉', '🩸', '🧬', '🦠', '🧫', '🧪', '🌡️', '🧹', '🪠', '🧺', '🧻', '🚽', '🚿', '🛁', '🪥', '🪒',
    '🧴', '🧷', '🧹', '🧽', '🧼', '🪣', '🧯', '🛒',
    // Symbols
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖',
    '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎', '☯️', '☦️', '🛐', '⛎', '♈',
    '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴',
    '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲',
    '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '🛑', '⛔', '📛', '🚫', '💯', '💢', '♨️', '🚷',
    '🚯', '🚳', '🚱', '🔞', '📵', '🚭', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️',
    '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ️', '🌀', '💤',
    '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚰', '🚮', '🎦', '📶', '🈁',
    '🔣', 'ℹ️', '🔤', '🔡', '🔠', '🆖', '🆗', '🆙', '🆒', '🆕', '🆓', '🔟', '🔢', '⏏️', '▶️', '⏸️',
    '⏯️', '⏹️', '⏺️', '⏭️', '⏮️', '⏩', '⏪', '⏫', '⏬', '◀️', '🔼', '🔽', '➡️', '⬅️', '⬆️', '⬇️',
    '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '↪️', '↩️', '⤴️', '⤵️', '🔀', '🔁', '🔂', '🔄', '🔃', '🎵',
    '🎶', '➕', '➖', '➗', '✖️', '🟰', '♾️', '💲', '💱', '™️', '©️', '®️', '〰️', '➰', '➿', '🔚',
    '🔙', '🔛', '🔝', '🔜', '☑️', '🔘', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔺',
    '🔻', '🔸', '🔹', '🔶', '🔷', '🔳', '🔲', '▪️', '▫️', '◾', '◽', '◼️', '◻️', '🟥', '🟧', '🟨',
    '🟩', '🟦', '🟪', '⬛', '⬜', '🟫', '🔈', '🔇', '🔉', '🔊', '🔔', '🔕', '📣', '📢', '💬', '💭',
    '🗯️', '♠️', '♣️', '♥️', '♦️', '🃏', '🎴', '🀄', '🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗',
    '🕘', '🕙', '🕚', '🕛', '🕜', '🕝', '🕞', '🕟', '🕠', '🕡', '🕢', '🕣', '🕤', '🕥', '🕦', '🕧',
    // Flags
    '🏳️', '🏴', '🏁', '🚩', '🏳️‍🌈', '🏳️‍⚧️', '🏴‍☠️', '🇺🇳',
    '🇦🇫', '🇦🇽', '🇦🇱', '🇩🇿', '🇦🇸', '🇦🇩', '🇦🇴', '🇦🇮', '🇦🇶', '🇦🇬', '🇦🇷', '🇦🇲', '🇦🇼', '🇦🇺', '🇦🇹', '🇦🇿',
    '🇧🇸', '🇧🇭', '🇧🇩', '🇧🇧', '🇧🇾', '🇧🇪', '🇧🇿', '🇧🇯', '🇧🇲', '🇧🇹', '🇧🇴', '🇧🇦', '🇧🇼', '🇧🇷', '🇧🇳', '🇧🇬',
    '🇧🇫', '🇧🇮', '🇰🇭', '🇨🇲', '🇨🇦', '🇨🇻', '🇧🇶', '🇨🇫', '🇹🇩', '🇨🇱', '🇨🇳', '🇨🇴', '🇰🇲', '🇨🇬', '🇨🇩', '🇨🇰',
    '🇨🇷', '🇨🇮', '🇭🇷', '🇨🇺', '🇨🇼', '🇨🇾', '🇨🇿', '🇩🇰', '🇩🇯', '🇩🇲', '🇩🇴', '🇪🇨', '🇪🇬', '🇸🇻', '🇬🇶', '🇪🇷',
    '🇪🇪', '🇪🇹', '🇫🇰', '🇫🇴', '🇫🇯', '🇫🇮', '🇫🇷', '🇬🇫', '🇵🇫', '🇬🇦', '🇬🇲', '🇬🇪', '🇩🇪', '🇬🇭', '🇬🇮', '🇬🇷',
    '🇬🇱', '🇬🇩', '🇬🇵', '🇬🇺', '🇬🇹', '🇬🇬', '🇬🇳', '🇬🇼', '🇬🇾', '🇭🇹', '🇭🇳', '🇭🇰', '🇭🇺', '🇮🇸', '🇮🇳', '🇮🇩',
    '🇮🇷', '🇮🇶', '🇮🇪', '🇮🇱', '🇮🇹', '🇯🇲', '🇯🇵', '🎌', '🇯🇪', '🇯🇴', '🇰🇿', '🇰🇪', '🇰🇮', '🇰🇵', '🇰🇷', '🇰🇼',
    '🇰🇬', '🇱🇦', '🇱🇻', '🇱🇧', '🇱🇸', '🇱🇷', '🇱🇾', '🇱🇮', '🇱🇹', '🇱🇺', '🇲🇴', '🇲🇬', '🇲🇼', '🇲🇾', '🇲🇻', '🇲🇱',
    '🇲🇹', '🇲🇭', '🇲🇶', '🇲🇷', '🇲🇺', '🇾🇹', '🇲🇽', '🇫🇲', '🇲🇩', '🇲🇨', '🇲🇳', '🇲🇪', '🇲🇸', '🇲🇦', '🇲🇿', '🇲🇲',
    '🇳🇦', '🇳🇷', '🇳🇵', '🇳🇱', '🇳🇨', '🇳🇿', '🇳🇮', '🇳🇪', '🇳🇬', '🇳🇺', '🇳🇫', '🇲🇰', '🇲🇵', '🇳🇴', '🇴🇲', '🇵🇰',
    '🇵🇼', '🇵🇸', '🇵🇦', '🇵🇬', '🇵🇾', '🇵🇪', '🇵🇭', '🇵🇳', '🇵🇱', '🇵🇹', '🇵🇷', '🇶🇦', '🇷🇪', '🇷🇴', '🇷🇺', '🇷🇼',
    '🇼🇸', '🇸🇲', '🇸🇦', '🇸🇳', '🇷🇸', '🇸🇨', '🇸🇱', '🇸🇬', '🇸🇽', '🇸🇰', '🇸🇮', '🇸🇧', '🇸🇴', '🇿🇦', '🇸🇸', '🇪🇸',
    '🇱🇰', '🇸🇩', '🇸🇷', '🇸🇿', '🇸🇪', '🇨🇭', '🇸🇾', '🇹🇼', '🇹🇯', '🇹🇿', '🇹🇭', '🇹🇱', '🇹🇬', '🇹🇰', '🇹🇴', '🇹🇹',
    '🇹🇳', '🇹🇷', '🇹🇲', '🇹🇻', '🇺🇬', '🇺🇦', '🇦🇪', '🇬🇧', '🇺🇸', '🇺🇾', '🇺🇿', '🇻🇺', '🇻🇦', '🇻🇪', '🇻🇳', '🇼🇫',
    '🇪🇭', '🇾🇪', '🇿🇲', '🇿🇼'
];

const USER_GROUP_DATA = path.join(__dirname, '../data/userGroupData.json');

const defaultSettings = {
    enabled: false,
    readMode: 'read',
    reactToCommands: true,
    reactInChannels: true,
    reactToSelf: true,
    reactInGroups: true,
    reactInDMs: true,
    reactInLockedGroups: true,
    randomMode: false,
    specificEmoji: DEFAULT_STATUS_EMOJI,
    emojiPool: reactionEmojis,
    includeMode: false,
    numberList: []
};

let activeSockRef = null;
let activeUserId = process.env.USER_ID || null;
let lastPushAt = 0;
let pushTimer = null;
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_INTERVAL_MS = 600000;
const groupLockCache = new Map();
const GROUP_LOCK_CACHE_MS = 15000;
const recentReactedIds = new Map();

function markRecentlyReacted(chatId, msgId) {
    if (!chatId || !msgId) return false;
    const key = `${chatId}:${msgId}`;
    const now = Date.now();
    const prev = recentReactedIds.get(key);
    if (prev && now - prev < 10000) return true;
    recentReactedIds.set(key, now);
    if (recentReactedIds.size > 300) {
        for (const [k, t] of recentReactedIds.entries()) {
            if (now - t > 15000) recentReactedIds.delete(k);
        }
    }
    return false;
}

function cleanNumbers(arr) {
    if (!Array.isArray(arr)) return [];
    return Array.from(
        new Set(
            arr
                .map((n) => String(n || '').replace(/[^0-9]/g, ''))
                .filter((n) => n.length >= 7)
        )
    );
}

function normalizeReadMode(rawMode) {
    const token = String(rawMode || 'read').trim().toLowerCase();
    if (token === 'unread') return 'unread';
    if (token === 'unviewed_green' || token === 'unviewed' || token === 'green') {
        return 'unviewed_green';
    }
    return 'read';
}

function normalizeAutoReactSettings(raw = {}, fallbackEnabled = false) {
    const enabled =
        typeof raw.enabled === 'boolean'
            ? raw.enabled
            : Boolean(fallbackEnabled);

    return {
        enabled,
        readMode: normalizeReadMode(raw.readMode),
        reactToCommands: raw.reactToCommands !== false,
        reactInChannels: raw.reactInChannels !== false,
        reactToSelf: raw.reactToSelf !== false,
        reactInGroups: raw.reactInGroups !== false,
        reactInDMs: raw.reactInDMs !== false,
        reactInLockedGroups: raw.reactInLockedGroups !== false,
        randomMode: raw.randomMode !== false,
        specificEmoji: resolveStatusEmoji(raw.specificEmoji),
        emojiPool: Array.isArray(raw.emojiPool) && raw.emojiPool.length > 0 ? raw.emojiPool : reactionEmojis,
        includeMode: Boolean(raw.includeMode),
        numberList: cleanNumbers(raw.numberList),
    };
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

function loadAutoReactionState() {
    try {
        if (fs.existsSync(USER_GROUP_DATA)) {
            const data = JSON.parse(fs.readFileSync(USER_GROUP_DATA, 'utf8'));
            return normalizeAutoReactSettings(data.autoReaction || defaultSettings, data.autoReaction?.enabled);
        }
    } catch (error) { console.error('Error loading auto-reaction state:', error); }
    return normalizeAutoReactSettings(defaultSettings, false);
}

function writeLocalAutoReactionState(nextSettings) {
    try {
        const dir = path.dirname(USER_GROUP_DATA);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const data = fs.existsSync(USER_GROUP_DATA)
            ? JSON.parse(fs.readFileSync(USER_GROUP_DATA, 'utf8'))
            : { groups: [], chatbot: {} };
        data.autoReaction = normalizeAutoReactSettings(nextSettings, nextSettings?.enabled);
        fs.writeFileSync(USER_GROUP_DATA, JSON.stringify(data, null, 2));
    } catch (error) { console.error('Error saving auto-reaction state:', error); }
}

async function pushAutoReactToSupabaseNow(normalized, userIdOverride = null) {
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

        const { emojiPool: _pool, ...serializableCfg } = normalized;
        const nextControls = {
            ...existingControls,
            autoreact: normalized.enabled,
            autoreactReadMode: normalized.readMode,
            autoreactConfig: serializableCfg,
        };
        await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
                body: JSON.stringify({ bot_controls: nextControls }),
            }
        );
        lastPushAt = Date.now();
    } catch (e) {
        process.stderr.write(`autoreact push error: ${e.message}\n`);
    }
}

function pushAutoReactToSupabase(normalized, userIdOverride = null) {
    const elapsed = Date.now() - lastPushAt;
    if (elapsed >= 30000) {
        return pushAutoReactToSupabaseNow(normalized, userIdOverride);
    }
    if (!pushTimer) {
        pushTimer = setTimeout(() => {
            pushTimer = null;
            pushAutoReactToSupabaseNow(normalized, userIdOverride).catch(() => {});
        }, 30000 - elapsed);
        if (typeof pushTimer.unref === 'function') pushTimer.unref();
    }
    return Promise.resolve();
}

let settings = loadAutoReactionState();

function saveAutoReactionState(nextSettings, userIdOverride = null) {
    const normalized = normalizeAutoReactSettings(nextSettings, nextSettings?.enabled);
    settings = normalized;
    writeLocalAutoReactionState(normalized);
    lastRemoteSyncAt = Date.now();
    pushAutoReactToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

async function syncAutoReactFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;

    const now = Date.now();
    if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_INTERVAL_MS) return settings;
    lastRemoteSyncAt = now;

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) return settings;

    try {
        const res = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
        );
        if (!res.ok) return settings;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (!remoteControls || typeof remoteControls !== 'object') return settings;

        const remoteCfg =
            remoteControls.autoreactConfig && typeof remoteControls.autoreactConfig === 'object'
                ? remoteControls.autoreactConfig
                : {};

        const mergedRemote = {
            ...remoteCfg,
            enabled:
                typeof remoteControls.autoreact === 'boolean'
                    ? remoteControls.autoreact
                    : typeof remoteCfg.enabled === 'boolean'
                        ? remoteCfg.enabled
                        : settings.enabled,
            readMode: remoteControls.autoreactReadMode ?? remoteCfg.readMode ?? settings.readMode,
        };

        const normalizedRemote = normalizeAutoReactSettings(mergedRemote, mergedRemote.enabled);
        const { emojiPool: _a, ...curComparable } = settings;
        const { emojiPool: _b, ...remComparable } = normalizedRemote;
        if (force || JSON.stringify(curComparable) !== JSON.stringify(remComparable)) {
            settings = normalizedRemote;
            writeLocalAutoReactionState(normalizedRemote);
        }
    } catch (e) {
        process.stderr.write(`autoreact sync error: ${e.message}\n`);
    }
    return settings;
}

async function syncAutoReactNow(sock = null) {
    return syncAutoReactFromSupabaseIfAvailable(sock, true);
}

function ensureAutoReactSync(sock) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    if (lastRemoteSyncAt === 0 && (activeUserId || process.env.USER_ID)) {
        syncAutoReactFromSupabaseIfAvailable(sock, true).catch(() => {});
    }
}

function sendStyledCard(sock, chatId, message, sections, langCode = 'en') {
    const text = buildStyledMessage(sections, null, null, langCode);
    return sock.sendMessage(chatId, { text }, message ? { quoted: message } : {});
}

function getRandomEmoji() {
    const pool = Array.isArray(settings.emojiPool) && settings.emojiPool.length > 0 ? settings.emojiPool : reactionEmojis;
    return pool[Math.floor(Math.random() * pool.length)];
}

function getReactionEmoji() {
    return settings.randomMode ? getRandomEmoji() : resolveStatusEmoji(settings.specificEmoji);
}

function extractPhoneNumber(jid) {
    if (!jid) return null;
    return jid.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function isNumberInList(jid, message) {
    if (!settings.numberList || settings.numberList.length === 0) return null;

    const chatId = message.key.remoteJid;
    const isGroup = chatId?.endsWith('@g.us');
    let phone = null;

    if (isGroup) {
        const participant = message.key.participant || message.participant;
        if (participant) {
            if (participant.endsWith('@lid')) {
                if (message.key.participantAlt) {
                    phone = extractPhoneNumber(message.key.participantAlt);
                }
                if (!phone) {
                    try {
                        const store = require('./lightweight_store');
                        const contact = store.contacts[participant];
                        if (contact?.id?.includes('@s.whatsapp.net')) {
                            phone = extractPhoneNumber(contact.id);
                        }
                    } catch (e) {}
                }
            } else {
                phone = extractPhoneNumber(participant);
            }
        }
    } else {
        if (message.key.remoteJidAlt?.includes('@s.whatsapp.net')) {
            phone = extractPhoneNumber(message.key.remoteJidAlt);
        } else {
            phone = extractPhoneNumber(jid);
        }
    }

    if (!phone || phone.length < 7) return null;

    const found = settings.numberList.some((num) => phone === num || phone.endsWith(num) || num.endsWith(phone));
    return settings.includeMode ? found : !found;
}

async function isGroupLocked(sock, chatId) {
    try {
        if (!chatId.endsWith('@g.us')) return false;
        const now = Date.now();
        const cached = groupLockCache.get(chatId);
        if (cached && cached.expiresAt > now) return cached.locked;

        const metadata = await sock.groupMetadata(chatId);
        const locked = Boolean(metadata?.announce);
        groupLockCache.set(chatId, { locked, expiresAt: now + GROUP_LOCK_CACHE_MS });
        return locked;
    } catch (error) {
        try {
            const store = require('./lightweight_store');
            const chat = store?.chats?.[chatId];
            if (chat && typeof chat.announce === 'boolean') return chat.announce;
        } catch (_) {}
        return false;
    }
}

function hasAnyContent(message) {
    if (!message || !message.message) return false;
    let msg = message.message;
    for (let i = 0; i < 6 && msg && typeof msg === 'object'; i++) {
        if (msg.ephemeralMessage?.message) msg = msg.ephemeralMessage.message;
        else if (msg.viewOnceMessage?.message) msg = msg.viewOnceMessage.message;
        else if (msg.viewOnceMessageV2?.message) msg = msg.viewOnceMessageV2.message;
        else if (msg.viewOnceMessageV2Extension?.message) msg = msg.viewOnceMessageV2Extension.message;
        else if (msg.documentWithCaptionMessage?.message) msg = msg.documentWithCaptionMessage.message;
        else break;
    }
    return !!(
        msg.conversation ||
        msg.extendedTextMessage?.text ||
        msg.imageMessage ||
        msg.videoMessage ||
        msg.audioMessage ||
        msg.stickerMessage ||
        msg.documentMessage ||
        msg.contactMessage ||
        msg.locationMessage ||
        msg.buttonsResponseMessage ||
        msg.listResponseMessage ||
        msg.reactionMessage
    );
}

async function shouldReactToMessage(sock, message) {
    ensureAutoReactSync(sock);
    if (lastRemoteSyncAt === 0) {
        await syncAutoReactFromSupabaseIfAvailable(sock, true).catch(() => {});
    }
    if (!settings.enabled) return false;
    if (!hasAnyContent(message)) return false;
    if (message.message?.protocolMessage) return false;

    const chatId = message.key.remoteJid || '';
    if (chatId.endsWith('@newsletter')) {
        return Boolean(settings.reactInChannels);
    }

    const senderId = message.key.participant || message.key.remoteJid;
    const isGroup = chatId.endsWith('@g.us');
    const isSelf = Boolean(message.key.fromMe);
    const isCommand =
        Boolean(message.message?.conversation?.startsWith('.')) ||
        Boolean(message.message?.extendedTextMessage?.text?.startsWith('.'));

    const listResult = isNumberInList(senderId, message);
    if (settings.numberList.length > 0) {
        const participant = message.key.participant || message.key.remoteJid;
        console.log(`🔍 AREACT | group: ${isGroup} | participant: ${participant} | participantAlt: ${message.key.participantAlt} | result: ${listResult}`);
    }
    if (listResult !== null && !listResult) return false;

    if (isGroup) {
        const locked = await isGroupLocked(sock, chatId);
        if (locked && !settings.reactInLockedGroups) return false;
        if (!locked && !settings.reactInGroups && !isCommand && !isSelf) return false;
    }

    if (isCommand) return Boolean(settings.reactToCommands);
    if (isSelf) return Boolean(settings.reactToSelf);
    if (isGroup) return true;
    return Boolean(settings.reactInDMs);
}

async function applyAutoReactReadMode(sock, message, phase = 'after') {
    const chatId = message?.key?.remoteJid;
    if (!chatId || !message?.key) return;

    const mode = normalizeReadMode(settings.readMode);
    const isChannel = String(chatId).endsWith('@newsletter');
    const ts = Number(
        message.messageTimestamp?.low ??
            message.messageTimestamp ??
            Math.floor(Date.now() / 1000)
    );
    const cleanKey = {
        remoteJid: chatId,
        fromMe: Boolean(message.key.fromMe),
        id: message.key.id,
        ...(message.key.participant ? { participant: message.key.participant } : {}),
    };

    if (mode === 'unread') {
        return;
    }

    if (mode === 'unviewed_green') {
        if (phase === 'before') {
            if (isChannel) {
                if (typeof sock.readMessages === 'function') {
                    await sock.readMessages([message.key]).catch(() => {});
                }
            } else if (typeof sock.sendReceipt === 'function') {
                await sock.sendReceipt(
                    chatId,
                    message.key.participant || undefined,
                    [message.key.id],
                    'read'
                ).catch(() => {});
            } else if (typeof sock.readMessages === 'function') {
                await sock.readMessages([cleanKey]).catch(() => {});
            }
        } else if (typeof sock.chatModify === 'function') {
            setTimeout(async () => {
                try {
                    await sock.chatModify(
                        {
                            markRead: false,
                            lastMessages: [{ key: cleanKey, messageTimestamp: ts }],
                        },
                        chatId
                    );
                } catch (_) {}
            }, 1500);
        }
        return;
    }

    if (phase === 'before') {
        if (typeof sock.readMessages === 'function') {
            await sock.readMessages([isChannel ? message.key : cleanKey]).catch(() => {});
        }
        if (isChannel) {
            if (!isAutoreadEnabled() && typeof sock.chatModify === 'function') {
                await sock.chatModify(
                    {
                        markRead: true,
                        lastMessages: [{ key: cleanKey, messageTimestamp: ts }],
                    },
                    chatId
                ).catch(() => {});
            }
        } else if (typeof sock.sendReceipt === 'function') {
            await sock.sendReceipt(
                chatId,
                message.key.participant || undefined,
                [message.key.id],
                'read'
            ).catch(() => {});
        }
    }
}

async function sendChannelReactionWithFallback(sock, chatId, serverId, emoji, logTag = 'autoreact') {
    const idStr = String(serverId);
    const defaultOnly = isChannelMarkedDefaultOnly(chatId);
    const primaryEmoji = defaultOnly ? pickDefaultChannelEmoji() : emoji;

    try {
        await sock.newsletterReactMessage(chatId, idStr, primaryEmoji);
        process.stderr.write(
            `✅ Channel ${logTag} (${primaryEmoji}${defaultOnly ? ' [default-only]' : ''}) sent to ${chatId} [server_id: ${idStr}]\n`
        );
        return true;
    } catch (channelErr) {
        const fallbackEmoji = pickDefaultChannelEmoji(primaryEmoji);
        try {
            await sock.newsletterReactMessage(chatId, idStr, fallbackEmoji);
            channelDefaultOnlyCache.set(chatId, Date.now() + CHANNEL_DEFAULT_CACHE_MS);
            process.stderr.write(
                `↩️ Channel ${logTag} fallback (${fallbackEmoji}) sent to ${chatId} [server_id: ${idStr}] after ${primaryEmoji} was rejected\n`
            );
            return true;
        } catch (fallbackErr) {
            process.stderr.write(
                `⚠️ Channel ${logTag} skipped/rejected for ${chatId}: ${fallbackErr?.message || channelErr?.message || channelErr}\n`
            );
            return false;
        }
    }
}

async function handleAutoreact(sock, message) {
    try {
        if (!(await shouldReactToMessage(sock, message))) return;
        const chatId = message?.key?.remoteJid || '';
        const msgId = message?.key?.id || message?.key?.server_id || '';
        if (chatId.endsWith('@newsletter') && markRecentlyReacted(chatId, msgId)) return;

        const emoji = getReactionEmoji();

        if (chatId.endsWith('@newsletter')) {
            const serverId = message?.key?.server_id || message?.server_id || message?.key?.id || '';
            if (serverId && typeof sock.newsletterReactMessage === 'function') {
                await applyAutoReactReadMode(sock, message, 'before');
                await sendChannelReactionWithFallback(sock, chatId, serverId, emoji, 'autoreact');
                await applyAutoReactReadMode(sock, message, 'after');
            } else {
                process.stderr.write(`⚠️ Channel autoreact skipped: missing server_id or newsletterReactMessage for ${chatId}\n`);
            }
            return;
        }

        await applyAutoReactReadMode(sock, message, 'before');
        await sock.sendMessage(chatId, { react: { text: emoji, key: message.key } });
        await applyAutoReactReadMode(sock, message, 'after');
    } catch (error) { console.error('Error in handleAutoreact:', error); }
}

async function addCommandReaction(sock, message) {
    try {
        if (!(await shouldReactToMessage(sock, message)) || !message?.key?.id) return;
        const chatId = message?.key?.remoteJid || '';
        const emoji = getReactionEmoji();

        if (chatId.endsWith('@newsletter')) {
            const serverId = message?.key?.server_id || message?.server_id || message?.key?.id || '';
            if (serverId && typeof sock.newsletterReactMessage === 'function') {
                await applyAutoReactReadMode(sock, message, 'before');
                await sendChannelReactionWithFallback(sock, chatId, serverId, emoji, 'cmd-react');
                await applyAutoReactReadMode(sock, message, 'after');
            }
            return;
        }

        await applyAutoReactReadMode(sock, message, 'before');
        await sock.sendMessage(chatId, { react: { text: emoji, key: message.key } });
        await applyAutoReactReadMode(sock, message, 'after');
    } catch (error) { console.error('Error adding command reaction:', error); }
}

async function reactToBotMessage(sock, sentMsg) {
    try {
        ensureAutoReactSync(sock);
        if (!settings.enabled || !settings.reactToSelf) return;
        const chatId = sentMsg?.key?.remoteJid;
        if (!chatId || chatId === 'status@broadcast' || String(chatId).endsWith('@newsletter') || !sentMsg?.key?.id) return;
        await sock.sendMessage(chatId, { react: { text: getReactionEmoji(), key: sentMsg.key } });
    } catch (_) {}
}

async function handleAreactCommand(sock, chatId, message, isOwner, customArgs = null) {
    try {
        ensureAutoReactSync(sock);
        if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
        const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
        if (langManager && typeof langManager.syncFromSupabase === 'function') {
            await langManager.syncFromSupabase(uid).catch(() => {});
        }
        const langCode = resolveActiveLang(sock, message);
        await syncAutoReactFromSupabaseIfAvailable(sock, true);

        const t = (key) => getAutoreactText(langCode, key);
        const cmd = t('cmdName');

        if (!isOwner) {
            await sendStyledCard(sock, chatId, message, [
                { title: `❌ ${t('ownerOnlyTitle')}`, lines: [t('ownerOnlyLine')] },
            ], langCode);
            return;
        }

        const userMessage = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const rawArgs = Array.isArray(customArgs) && customArgs.length ? customArgs : userMessage.split(/\s+/).slice(1);
        const rawFirstLower = String(rawArgs[0] || '').toLowerCase().trim();
        const action =
            rawFirstLower === 'channel' || rawFirstLower === 'channels'
                ? 'channel'
                : resolveAutoreactSubcommand(rawArgs[0], langCode);

        if (!action) {
            const status = settings.enabled ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`;
            const mode = settings.randomMode
                ? `🎲 ${t('randomMode')} (${settings.specificEmoji})`
                : `🎯 ${t('specificMode')} (${settings.specificEmoji})`;
            const filterMode = settings.numberList.length > 0
                ? (settings.includeMode ? t('includeOnly') : t('exclude'))
                : t('exclude');

            await sendStyledCard(sock, chatId, message, [
                {
                    title: t('settingsTitle'),
                    lines: [
                        `⚡ ${t('status')}: ${status}`,
                        `🎲 ${t('mode')}: ${mode}`,
                        `📦 ${t('emojiPool')}: ${settings.emojiPool.length}+ ${t('availableWord')}`,
                        `📋 ${t('filter')}: ${filterMode}`,
                        `💬 ${t('commands')}: ${settings.reactToCommands ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `📢 Channel: ${settings.reactInChannels ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `👤 ${t('self')}: ${settings.reactToSelf ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `🏘️ ${t('groups')}: ${settings.reactInGroups ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `📩 ${t('dms')}: ${settings.reactInDMs ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `🔒 ${t('lockedGroups')}: ${settings.reactInLockedGroups ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                        `➕ ${t('includeOnly')}: ${settings.includeMode && settings.numberList.length ? settings.numberList.map((n) => `+${n}`).join(', ') : t('none')}`,
                        `➖ ${t('exclude')}: ${!settings.includeMode && settings.numberList.length ? settings.numberList.map((n) => `+${n}`).join(', ') : t('none')}`,
                    ],
                },
                {
                    title: t('cmdsTitle'),
                    lines: [
                        `• .${cmd} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdRandom')}`,
                        `• .${cmd} ${t('cmdSpecific')} ${t('emojiHint')}`,
                        `• .${cmd} ${t('cmdEmojis')}`,
                        `• .${cmd} ${t('cmdCommands')} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdCommands')} ${t('cmdOff')}`,
                        `• .${cmd} channel ${t('cmdOn')}`,
                        `• .${cmd} channel ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdSelf')} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdSelf')} ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdGroups')} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdGroups')} ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdDms')} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdDms')} ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdLockedGroups')} ${t('cmdOn')}`,
                        `• .${cmd} ${t('cmdLockedGroups')} ${t('cmdOff')}`,
                        `• .${cmd} ${t('cmdInclude')} ${t('cmdAdd')} ${t('numsHint')}`,
                        `• .${cmd} ${t('cmdInclude')} ${t('cmdRemove')} ${t('numsHint')}`,
                        `• .${cmd} ${t('cmdExclude')} ${t('cmdAdd')} ${t('numsHint')}`,
                        `• .${cmd} ${t('cmdExclude')} ${t('cmdRemove')} ${t('numsHint')}`,
                        `• .${cmd} ${t('cmdIncludeList')}`,
                        `• .${cmd} ${t('cmdExcludeList')}`,
                        `• .${cmd} ${t('cmdIncludeClear')}`,
                        `• .${cmd} ${t('cmdExcludeClear')}`,
                    ],
                },
            ], langCode);
            return;
        }

        if (action === 'on') {
            if (settings.enabled) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `⚠️ ${t('alreadyEnabledTitle')}`, lines: [t('alreadyEnabledLine'), `💡 .${cmd} ${t('cmdOff')}`] },
                ], langCode);
                return;
            }
            saveAutoReactionState({ ...settings, enabled: true }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: `✅ ${t('enabledTitle')}`,
                    lines: [
                        `⚡ ${t('status')}: ${t('onSign')} ${t('on')}`,
                        `🎲 ${t('mode')}: ${settings.randomMode ? t('randomMode') : t('specificMode')}`,
                        settings.randomMode
                            ? `📦 ${t('emojiPool')}: ${settings.emojiPool.length}+ ${t('availableWord')}`
                            : `🎯 ${t('specificMode')}: ${settings.specificEmoji}`,
                    ],
                },
            ], langCode);
        } else if (action === 'off') {
            if (!settings.enabled) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `⚠️ ${t('alreadyDisabledTitle')}`, lines: [t('alreadyDisabledLine'), `💡 .${cmd} ${t('cmdOn')}`] },
                ], langCode);
                return;
            }
            saveAutoReactionState({ ...settings, enabled: false }, uid);
            await sendStyledCard(sock, chatId, message, [
                { title: `✕ ${t('disabledTitle')}`, lines: [`⚡ ${t('status')}: ${t('offSign')} ${t('off')}`, `💡 .${cmd} ${t('cmdOn')}`] },
            ], langCode);
        } else if (action === 'random') {
            if (settings.randomMode) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `⚠️ ${t('alreadyRandomTitle')}`, lines: [t('alreadyRandomLine'), `💡 .${cmd} ${t('cmdSpecific')} ${t('emojiHint')}`] },
                ], langCode);
                return;
            }
            saveAutoReactionState({ ...settings, randomMode: true }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: `🎲 ${t('randomEnabledTitle')}`,
                    lines: [
                        `📦 ${t('emojiPool')}: ${settings.emojiPool.length}+ ${t('availableWord')}`,
                        `✨ ${t('sampleLabel')}: ${getRandomEmoji()} ${getRandomEmoji()} ${getRandomEmoji()}`,
                        `💡 .${cmd} ${t('cmdEmojis')}`,
                    ],
                },
            ], langCode);
        } else if (action === 'specific') {
            const emoji = rawArgs[1];
            if (!emoji) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `✕ ${t('usageTitle')}`, lines: [`• .${cmd} ${t('cmdSpecific')} ${t('emojiHint')}`, `• .${cmd} ${t('cmdEmojis')}`] },
                ], langCode);
                return;
            }
            const resolved = resolveStatusEmoji(emoji);
            if (settings.specificEmoji === resolved && !settings.randomMode) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `⚠️ ${t('alreadySetTitle')}`, lines: [`🎯 ${t('specificMode')}: ${resolved}`, `💡 .${cmd} ${t('cmdRandom')}`] },
                ], langCode);
                return;
            }
            saveAutoReactionState({ ...settings, randomMode: false, specificEmoji: resolved }, uid);
            await sendStyledCard(sock, chatId, message, [
                { title: `🎯 ${t('specificSetTitle')}`, lines: [`🎯 ${t('specificMode')}: ${resolved}`, `🎲 ${t('mode')}: ${t('specificMode')}`, `💡 .${cmd} ${t('cmdRandom')}`] },
            ], langCode);
        } else if (action === 'emojis') {
            const page = parseInt(rawArgs[1], 10) || 1;
            const perPage = 30;
            const totalPages = Math.max(1, Math.ceil(settings.emojiPool.length / perPage));
            const safePage = Math.min(Math.max(1, page), totalPages);
            const start = (safePage - 1) * perPage;
            const pageEmojis = settings.emojiPool.slice(start, start + perPage);

            await sendStyledCard(sock, chatId, message, [
                {
                    title: `${t('emojisTitle')} (${safePage}/${totalPages})`,
                    lines: [
                        `📊 ${t('totalLabel')}: ${settings.emojiPool.length}`,
                        pageEmojis.join(' '),
                        `💡 .${cmd} ${t('cmdEmojis')} ${t('pageHint')}`,
                        `💡 .${cmd} ${t('cmdSpecific')} ${t('emojiHint')}`,
                    ],
                },
            ], langCode);
        } else if (action === 'include' || action === 'exclude') {
            const isInclude = action === 'include';
            const sub = resolveAutoreactSubcommand(rawArgs[1], langCode);
            const cmdKey = isInclude ? t('cmdInclude') : t('cmdExclude');
            const label = isInclude ? t('includeOnly') : t('exclude');

            if (sub === 'add') {
                const numbers = cleanNumbers(rawArgs.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        { title: `✕ ${t('missingNumTitle')}`, lines: [t('missingNumLine'), `• .${cmd} ${cmdKey} ${t('cmdAdd')} ${t('numsHint')}`] },
                    ], langCode);
                    return;
                }
                const nextList = [...settings.numberList];
                const added = [];
                for (const num of numbers) {
                    if (!nextList.includes(num)) { nextList.push(num); added.push(num); }
                }
                saveAutoReactionState({ ...settings, includeMode: isInclude, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: `✅ ${isInclude ? t('includeAddedTitle') : t('excludeAddedTitle')}`,
                        lines: [
                            `📋 ${t('filter')}: ${label}`,
                            `${isInclude ? '➕' : '➖'} (${added.length}): ${added.length ? added.map((n) => `+${n}`).join(', ') : t('none')}`,
                            `📊 ${t('totalLabel')}: ${nextList.length}`,
                        ],
                    },
                ], langCode);
            } else if (sub === 'remove') {
                const numbers = cleanNumbers(rawArgs.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        { title: `✕ ${t('missingNumTitle')}`, lines: [t('missingNumLine'), `• .${cmd} ${cmdKey} ${t('cmdRemove')} ${t('numsHint')}`] },
                    ], langCode);
                    return;
                }
                const nextList = settings.numberList.filter((n) => !numbers.includes(n));
                const removedCount = settings.numberList.length - nextList.length;
                saveAutoReactionState({ ...settings, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    { title: `✅ ${isInclude ? t('includeRemovedTitle') : t('excludeRemovedTitle')}`, lines: [`➖ ${removedCount}`, `📊 ${t('totalLabel')}: ${nextList.length}`] },
                ], langCode);
            } else {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: label.toUpperCase(),
                        lines: [
                            `📊 ${t('totalLabel')}: ${settings.numberList.length}`,
                            `• .${cmd} ${cmdKey} ${t('cmdAdd')} ${t('numsHint')}`,
                            `• .${cmd} ${cmdKey} ${t('cmdRemove')} ${t('numsHint')}`,
                            `• .${cmd} ${isInclude ? t('cmdIncludeList') : t('cmdExcludeList')}`,
                            `• .${cmd} ${isInclude ? t('cmdIncludeClear') : t('cmdExcludeClear')}`,
                        ],
                    },
                ], langCode);
            }
        } else if (action === 'includelist' || action === 'excludelist') {
            const isInclude = action === 'includelist';
            const page = parseInt(rawArgs[1], 10) || 1;
            const perPage = 20;
            const totalPages = Math.max(1, Math.ceil(settings.numberList.length / perPage));
            const safePage = Math.min(Math.max(1, page), totalPages);
            const start = (safePage - 1) * perPage;
            const pageNums = settings.numberList.slice(start, start + perPage);

            await sendStyledCard(sock, chatId, message, [
                {
                    title: `${isInclude ? t('includeListTitle') : t('excludeListTitle')} (${safePage}/${totalPages})`,
                    lines: [
                        `📊 ${t('totalLabel')}: ${settings.numberList.length}`,
                        pageNums.length > 0 ? pageNums.map((n, i) => `${start + i + 1}. +${n}`).join(', ') : t('none'),
                    ],
                },
            ], langCode);
        } else if (action === 'includeclear' || action === 'excludeclear') {
            const isInclude = action === 'includeclear';
            if (settings.numberList.length === 0) {
                await sendStyledCard(sock, chatId, message, [
                    { title: `⚠️ ${t('alreadyEmptyTitle')}`, lines: [`• .${cmd} ${isInclude ? t('cmdInclude') : t('cmdExclude')} ${t('cmdAdd')} ${t('numsHint')}`] },
                ], langCode);
                return;
            }
            saveAutoReactionState({ ...settings, numberList: [] }, uid);
            await sendStyledCard(sock, chatId, message, [
                { title: `✅ ${isInclude ? t('includeClearedTitle') : t('excludeClearedTitle')}`, lines: [`🗑️ ${isInclude ? t('includeOnly') : t('exclude')} (0)`, `🌐 ${t('filter')}: ${t('allNumbers')}`] },
            ], langCode);
        } else if (['commands', 'channel', 'self', 'groups', 'dms', 'lockedgroups'].includes(action)) {
            const subAction = resolveAutoreactSubcommand(rawArgs[1], langCode);
            const cmdSubMap = {
                commands: t('cmdCommands'),
                channel: 'channel',
                self: t('cmdSelf'),
                groups: t('cmdGroups'),
                dms: t('cmdDms'),
                lockedgroups: t('cmdLockedGroups'),
            };
            const labelMap = {
                commands: t('commands'),
                channel: 'Channel',
                self: t('self'),
                groups: t('groups'),
                dms: t('dms'),
                lockedgroups: t('lockedGroups'),
            };
            const cmdSub = cmdSubMap[action] || action;
            const targetLabel = labelMap[action] || action;

            if (subAction === 'on' || subAction === 'off') {
                const settingMap = {
                    commands: 'reactToCommands',
                    channel: 'reactInChannels',
                    self: 'reactToSelf',
                    groups: 'reactInGroups',
                    dms: 'reactInDMs',
                    lockedgroups: 'reactInLockedGroups',
                };
                const key = settingMap[action];
                const newState = subAction === 'on';

                if (settings[key] === newState) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: `⚠️ ${newState ? t('alreadyEnabledTitle') : t('alreadyDisabledTitle')}`,
                            lines: [
                                `${targetLabel}: ${newState ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                                `💡 .${cmd} ${cmdSub} ${newState ? t('cmdOff') : t('cmdOn')}`,
                            ],
                        },
                    ], langCode);
                    return;
                }
                saveAutoReactionState({ ...settings, [key]: newState }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: `${targetLabel.toUpperCase()} ${newState ? t('on').toUpperCase() : t('off').toUpperCase()}`,
                        lines: [
                            `${targetLabel}: ${newState ? `${t('onSign')} ${t('on')}` : `${t('offSign')} ${t('off')}`}`,
                            `💡 .${cmd} ${cmdSub} ${newState ? t('cmdOff') : t('cmdOn')}`,
                        ],
                    },
                ], langCode);
            } else {
                await sendStyledCard(sock, chatId, message, [
                    { title: `✕ ${t('usageTitle')}`, lines: [`• .${cmd} ${cmdSub} ${t('cmdOn')}`, `• .${cmd} ${cmdSub} ${t('cmdOff')}`] },
                ], langCode);
            }
        } else {
            await sendStyledCard(sock, chatId, message, [
                { title: `✕ ${t('invalidCmdTitle')}`, lines: [t('invalidCmdLine'), `• .${cmd}`, `• .${cmd} ${t('cmdOn')}`, `• .${cmd} ${t('cmdOff')}`] },
            ], langCode);
        }
    } catch (error) { console.error('Error handling areact command:', error); }
}

module.exports = {
    addCommandReaction,
    handleAreactCommand,
    handleAutoreact,
    reactToBotMessage,
    syncAutoReactFromSupabaseIfAvailable,
    syncAutoReactNow,
    ensureAutoReactSync,
};
