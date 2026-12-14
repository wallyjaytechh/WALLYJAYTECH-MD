/**
 * WALLYJAYTECH-MD - A WhatsApp Bot
 * Auto-React Command - Professional reaction system
 * Features: Include/Exclude numbers | Bulk add | Full emoji keyboard | LID support | Supabase sync
 */

const fs = require('fs');
const path = require('path');
const {
    DEFAULT_STATUS_EMOJI,
    resolveStatusEmoji,
} = require('./autostatusEmojis');

let getCurrentStyle = () => 2;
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

function buildStyledMessage(sections, styleOverride = null, fontOverride = null) {
    const styleId = Number(styleOverride || getCurrentStyle() || 2);
    let fullMessage = '';

    for (const section of sections) {
        const safeLines = (section.lines || []).map((line) => String(line || '').trim());
        if (styleId === 1) {
            fullMessage += `╭──◆「 *${section.title}* 」◆\n├\n`;
            for (const line of safeLines) fullMessage += `├◇ ${line}\n`;
            fullMessage += `├\n╰─┬─★─☆─♪♪─◆\n\n`;
        } else if (styleId === 2) {
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
            fullMessage += `◈──────────────────────◈\n\n`;
        } else if (styleId === 3) {
            fullMessage += `╔══════════════════╗\n║ *${section.title}*\n║ ══════════════════\n`;
            for (const line of safeLines) fullMessage += `║ ${line}\n`;
            fullMessage += `╚══════════════════╝\n\n`;
        } else if (styleId === 4) {
            fullMessage += `╭──〔 *${section.title}* 〕─┈𓊉꧂\n║     ╭──────────────┈❀\n`;
            for (const line of safeLines) fullMessage += `║☠║ ${line}\n`;
            fullMessage += `║     ╰──────────────┈❀\n╰───────────────────┈𓊉꧂\n\n`;
        } else if (styleId === 5) {
            fullMessage += `  🌀◈── *${section.title}* ──◈❃🌸❃\n\n╭──────────●●➤\n`;
            for (const line of safeLines) fullMessage += `┊ ${line}\n`;
            fullMessage += `╰──────·••─────•────●○\n\n`;
        } else if (styleId === 6) {
            fullMessage += `╭──〈 *${section.title}* 〉──💕⃝🕊️\n`;
            for (const line of safeLines) fullMessage += `⚚  ${line}\n`;
            fullMessage += `╰────────────────✌︎㋡\n\n`;
        } else if (styleId === 7) {
            fullMessage += `╔══════════════════❥❥❥\n✧  *${section.title}*\n╚══════════════════❥❥❥\n`;
            for (const line of safeLines) fullMessage += `✧  ${line}\n`;
            fullMessage += `\n`;
        } else {
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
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

const channelInfo = {
    contextInfo: {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: '120363420618370733@newsletter',
            newsletterName: 'WALLYJAYTECH-MD BOTS',
            serverMessageId: -1
        }
    }
};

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
    reactToCommands: true,
    reactToOthers: true,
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
let bgSyncTimer = null;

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

function normalizeAutoReactSettings(raw = {}, fallbackEnabled = false) {
    const enabled =
        typeof raw.enabled === 'boolean'
            ? raw.enabled
            : Boolean(fallbackEnabled);

    return {
        enabled,
        reactToCommands: raw.reactToCommands !== false,
        reactToOthers: raw.reactToOthers !== false,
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

// ═══════════════════════════════════════
// STATE MANAGEMENT (Local + Supabase Sync)
// ═══════════════════════════════════════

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

async function pushAutoReactToSupabase(normalized, userIdOverride = null) {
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
    } catch (e) {
        process.stderr.write(`autoreact push error: ${e.message}\n`);
    }
}

function saveAutoReactionState(nextSettings, userIdOverride = null) {
    const normalized = normalizeAutoReactSettings(nextSettings, nextSettings?.enabled);
    settings = normalized;
    writeLocalAutoReactionState(normalized);
    pushAutoReactToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

let settings = loadAutoReactionState();

async function syncAutoReactFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock) activeSockRef = sock;
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;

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
        const remoteCfg = remoteControls?.autoreactConfig;

        if (remoteCfg && typeof remoteCfg === 'object') {
            const normalizedRemote = normalizeAutoReactSettings(
                remoteCfg,
                typeof remoteCfg.enabled === 'boolean' ? remoteCfg.enabled : Boolean(remoteControls?.autoreact)
            );
            const { emojiPool: _a, ...curComparable } = settings;
            const { emojiPool: _b, ...remComparable } = normalizedRemote;
            if (force || JSON.stringify(curComparable) !== JSON.stringify(remComparable)) {
                settings = normalizedRemote;
                writeLocalAutoReactionState(normalizedRemote);
            }
        }
    } catch (e) {
        process.stderr.write(`autoreact sync error: ${e.message}\n`);
    }
    return settings;
}

function ensureAutoReactSync(sock) {
    if (sock) activeSockRef = sock;
    if (bgSyncTimer) return;
    bgSyncTimer = setInterval(() => {
        if (activeSockRef) {
            syncAutoReactFromSupabaseIfAvailable(activeSockRef, false).catch(() => {});
        }
    }, 2500);
}

function sendStyledCard(sock, chatId, message, sections) {
    const text = buildStyledMessage(sections);
    return sock.sendMessage(chatId, { text, ...channelInfo }, message ? { quoted: message } : {});
}

// ═══════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════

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

    const found = settings.numberList.some(num => {
        return phone === num || phone.endsWith(num) || num.endsWith(phone);
    });

    return settings.includeMode ? found : !found;
}

async function isGroupLocked(sock, chatId) {
    try {
        if (!chatId.endsWith('@g.us')) return false;
        const metadata = await sock.groupMetadata(chatId);
        return metadata.announce !== false;
    } catch (error) { return false; }
}

function hasAnyContent(message) {
    if (!message || !message.message) return false;
    const msg = message.message;
    return !!(msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage || msg.videoMessage ||
              msg.audioMessage || msg.stickerMessage || msg.documentMessage || msg.contactMessage ||
              msg.locationMessage || msg.buttonsResponseMessage || msg.listResponseMessage || msg.reactionMessage);
}

async function shouldReactToMessage(sock, message) {
    ensureAutoReactSync(sock);
    if (!settings.enabled) return false;

    const chatId = message.key.remoteJid;
    const senderId = message.key.participant || message.key.remoteJid;
    const isGroup = chatId.endsWith('@g.us');
    const isSelf = message.key.fromMe;
    const isCommand = message.message?.conversation?.startsWith('.') || message.message?.extendedTextMessage?.text?.startsWith('.');

    if (!hasAnyContent(message)) return false;
    if (isGroup && !settings.reactInGroups) return false;
    if (!isGroup && !settings.reactInDMs) return false;
    if (isGroup) { if (await isGroupLocked(sock, chatId) && !settings.reactInLockedGroups) return false; }

    const listResult = isNumberInList(senderId, message);
    if (settings.numberList.length > 0) {
        const participant = message.key.participant || message.key.remoteJid;
        console.log(`🔍 AREACT | group: ${isGroup} | participant: ${participant} | participantAlt: ${message.key.participantAlt} | result: ${listResult}`);
    }
    if (listResult !== null && !listResult) return false;

    if (isCommand && !settings.reactToCommands) return false;
    if (!isCommand && !isSelf && !settings.reactToOthers) return false;
    if (isSelf && !settings.reactToSelf) return false;
    if (message.message?.protocolMessage) return false;

    return true;
}

// ═══════════════════════════════════════
// REACTION HANDLERS
// ═══════════════════════════════════════

async function handleAutoreact(sock, message) {
    try {
        if (!await shouldReactToMessage(sock, message)) return;
        await sock.sendMessage(message.key.remoteJid, { react: { text: getReactionEmoji(), key: message.key } });
    } catch (error) { console.error('Error in handleAutoreact:', error); }
}

async function addCommandReaction(sock, message) {
    try {
        if (!await shouldReactToMessage(sock, message) || !message?.key?.id) return;
        await sock.sendMessage(message.key.remoteJid, { react: { text: getReactionEmoji(), key: message.key } });
    } catch (error) { console.error('Error adding command reaction:', error); }
}

// ═══════════════════════════════════════
// COMMAND HANDLER
// ═══════════════════════════════════════

async function handleAreactCommand(sock, chatId, message, isOwner) {
    try {
        ensureAutoReactSync(sock);
        if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
        const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
        await syncAutoReactFromSupabaseIfAvailable(sock, true);

        if (!isOwner) {
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '❌ ACCESS DENIED',
                    lines: ['This command is only available for the owner.'],
                },
            ]);
            return;
        }

        const userMessage = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const args = userMessage.split(' ').slice(1);
        const action = args[0]?.toLowerCase();

        if (!action) {
            const status = settings.enabled ? '✓ ENABLED' : '✕ DISABLED';
            const mode = settings.randomMode ? '🎲 Random' : `🎯 Specific (${settings.specificEmoji})`;
            const filterMode = settings.numberList.length > 0
                ? (settings.includeMode ? '✓ Include Only' : '✕ Exclude')
                : '🌐 All Numbers';

            await sendStyledCard(sock, chatId, message, [
                {
                    title: 'AUTO-REACT SETTINGS',
                    lines: [
                        `⚡ Status: ${status}`,
                        `🎲 Mode: ${mode}`,
                        `📦 Emoji Pool: ${settings.emojiPool.length}+ available`,
                        `📋 Filter: ${filterMode} (${settings.numberList.length} numbers)`,
                        `💬 Commands: ${settings.reactToCommands ? '✓' : '✕'}`,
                        `👥 Others: ${settings.reactToOthers ? '✓' : '✕'}`,
                        `👤 Self: ${settings.reactToSelf ? '✓' : '✕'}`,
                        `🏘️ Groups: ${settings.reactInGroups ? '✓' : '✕'}`,
                        `📩 DMs: ${settings.reactInDMs ? '✓' : '✕'}`,
                        `🔒 Locked: ${settings.reactInLockedGroups ? '✓' : '✕'}`,
                    ],
                },
                {
                    title: 'AUTO-REACT CMDS',
                    lines: [
                        '• .areact on',
                        '• .areact off',
                        '• .areact random',
                        '• .areact specific <emoji>',
                        '• .areact emojis <page>',
                        '• .areact commands/others/self on|off',
                        '• .areact groups/dms/lockedgroups on|off',
                        '• .areact include add|remove <numbers>',
                        '• .areact exclude add|remove <numbers>',
                        '• .areact includelist | excludelist',
                        '• .areact includeclear | excludeclear',
                    ],
                },
            ]);
            return;
        }

        if (action === 'on') {
            if (settings.enabled) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY ENABLED',
                        lines: [
                            'Auto-React is already *ON*.',
                            `🎲 Mode: ${settings.randomMode ? 'Random' : `Specific (${settings.specificEmoji})`}`,
                            '💡 Use .areact off to disable.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, enabled: true }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '✅ AUTO-REACT ENABLED',
                    lines: [
                        '⚡ Status: ✓ Enabled',
                        `🎲 Mode: ${settings.randomMode ? 'Random' : 'Specific'}`,
                        settings.randomMode
                            ? `📦 Emoji Pool: ${settings.emojiPool.length}+ available`
                            : `🎯 Emoji: ${settings.specificEmoji}`,
                    ],
                },
            ]);
        }
        else if (action === 'off') {
            if (!settings.enabled) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY DISABLED',
                        lines: [
                            'Auto-React is already *OFF*.',
                            '💡 Use .areact on to enable.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, enabled: false }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '✕ AUTO-REACT DISABLED',
                    lines: [
                        '⚡ Status: ✕ Disabled',
                        '💡 Use .areact on to enable.',
                    ],
                },
            ]);
        }
        else if (action === 'random') {
            if (settings.randomMode) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY RANDOM',
                        lines: [
                            '🎲 Random mode is already *ON*.',
                            '💡 Use .areact specific <emoji> to switch to fixed emoji.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, randomMode: true }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '🎲 RANDOM MODE ENABLED',
                    lines: [
                        `📦 Emoji Pool: ${settings.emojiPool.length}+ available`,
                        `✨ Sample: ${getRandomEmoji()} ${getRandomEmoji()} ${getRandomEmoji()}`,
                        '💡 Use .areact emojis to view allowed emojis.',
                    ],
                },
            ]);
        }
        else if (action === 'specific') {
            const emoji = args[1];
            if (!emoji) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✕ USAGE',
                        lines: [
                            'Provide an emoji to set as reaction.',
                            '• .areact specific <emoji>',
                            '• .areact emojis',
                        ],
                    },
                ]);
                return;
            }
            const resolved = resolveStatusEmoji(emoji);
            if (settings.specificEmoji === resolved && !settings.randomMode) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY SET',
                        lines: [
                            `🎯 Specific emoji: ${resolved}`,
                            '💡 Use .areact random to switch to random mode.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, randomMode: false, specificEmoji: resolved }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '🎯 SPECIFIC REACTION SET',
                    lines: [
                        `🎯 Emoji: ${resolved}`,
                        '🎲 Mode: Specific',
                        '💡 Use .areact random to switch to random mode.',
                    ],
                },
            ]);
        }
        else if (action === 'emojis') {
            const page = parseInt(args[1], 10) || 1;
            const perPage = 30;
            const totalPages = Math.max(1, Math.ceil(settings.emojiPool.length / perPage));
            const safePage = Math.min(Math.max(1, page), totalPages);
            const start = (safePage - 1) * perPage;
            const pageEmojis = settings.emojiPool.slice(start, start + perPage);

            await sendStyledCard(sock, chatId, message, [
                {
                    title: `AVAILABLE EMOJIS (${safePage}/${totalPages})`,
                    lines: [
                        `📊 Total: ${settings.emojiPool.length} emojis`,
                        pageEmojis.join(' '),
                        '💡 Use .areact emojis <page> or .areact specific <emoji>',
                    ],
                },
            ]);
        }
        else if (action === 'include') {
            const sub = args[1]?.toLowerCase();
            if (sub === 'add') {
                const numbers = cleanNumbers(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: '✕ MISSING NUMBER',
                            lines: [
                                'Provide at least 1 number with country code.',
                                '• .areact include add <numbers>',
                            ],
                        },
                    ]);
                    return;
                }
                const nextList = [...settings.numberList];
                const added = [];
                for (const num of numbers) {
                    if (!nextList.includes(num)) {
                        nextList.push(num);
                        added.push(num);
                    }
                }
                saveAutoReactionState({ ...settings, includeMode: true, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✅ INCLUDE ADDED',
                        lines: [
                            '📋 Filter: Include',
                            `➕ Added (${added.length}): ${added.length ? added.map(n => `+${n}`).join(', ') : 'None'}`,
                            `📊 Total: ${nextList.length}`,
                        ],
                    },
                ]);
            }
            else if (sub === 'remove') {
                const numbers = cleanNumbers(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: '✕ MISSING NUMBER',
                            lines: [
                                'Provide at least 1 number to remove.',
                                '• .areact include remove <numbers>',
                            ],
                        },
                    ]);
                    return;
                }
                const nextList = settings.numberList.filter(n => !numbers.includes(n));
                const removedCount = settings.numberList.length - nextList.length;
                saveAutoReactionState({ ...settings, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✅ INCLUDE REMOVED',
                        lines: [
                            `➖ Removed: ${removedCount}`,
                            `📊 Remaining: ${nextList.length}`,
                        ],
                    },
                ]);
            }
            else {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: 'INCLUDE MODE',
                        lines: [
                            `📊 Numbers: ${settings.numberList.length}`,
                            '• .areact include add <numbers>',
                            '• .areact include remove <numbers>',
                            '• .areact includelist',
                            '• .areact includeclear',
                        ],
                    },
                ]);
            }
        }
        else if (action === 'exclude') {
            const sub = args[1]?.toLowerCase();
            if (sub === 'add') {
                const numbers = cleanNumbers(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: '✕ MISSING NUMBER',
                            lines: [
                                'Provide at least 1 number with country code.',
                                '• .areact exclude add <numbers>',
                            ],
                        },
                    ]);
                    return;
                }
                const nextList = [...settings.numberList];
                const added = [];
                for (const num of numbers) {
                    if (!nextList.includes(num)) {
                        nextList.push(num);
                        added.push(num);
                    }
                }
                saveAutoReactionState({ ...settings, includeMode: false, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✅ EXCLUDE ADDED',
                        lines: [
                            '📋 Filter: Exclude',
                            `➖ Added (${added.length}): ${added.length ? added.map(n => `+${n}`).join(', ') : 'None'}`,
                            `📊 Total: ${nextList.length}`,
                        ],
                    },
                ]);
            }
            else if (sub === 'remove') {
                const numbers = cleanNumbers(args.slice(2).join(' ').split(/[, ]+/));
                if (numbers.length === 0) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: '✕ MISSING NUMBER',
                            lines: [
                                'Provide at least 1 number to remove.',
                                '• .areact exclude remove <numbers>',
                            ],
                        },
                    ]);
                    return;
                }
                const nextList = settings.numberList.filter(n => !numbers.includes(n));
                const removedCount = settings.numberList.length - nextList.length;
                saveAutoReactionState({ ...settings, numberList: nextList }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✅ EXCLUDE REMOVED',
                        lines: [
                            `➖ Removed: ${removedCount}`,
                            `📊 Remaining: ${nextList.length}`,
                        ],
                    },
                ]);
            }
            else {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: 'EXCLUDE MODE',
                        lines: [
                            `📊 Numbers: ${settings.numberList.length}`,
                            '• .areact exclude add <numbers>',
                            '• .areact exclude remove <numbers>',
                            '• .areact excludelist',
                            '• .areact excludeclear',
                        ],
                    },
                ]);
            }
        }
        else if (action === 'includelist') {
            const page = parseInt(args[1], 10) || 1;
            const perPage = 20;
            const totalPages = Math.max(1, Math.ceil(settings.numberList.length / perPage));
            const start = (page - 1) * perPage;
            const pageNums = settings.numberList.slice(start, start + perPage);

            await sendStyledCard(sock, chatId, message, [
                {
                    title: `INCLUDE LIST (${page}/${totalPages})`,
                    lines: [
                        `📊 Total: ${settings.numberList.length}`,
                        pageNums.length > 0
                            ? pageNums.map((n, i) => `${start + i + 1}. +${n}`).join(', ')
                            : 'None',
                    ],
                },
            ]);
        }
        else if (action === 'excludelist') {
            const page = parseInt(args[1], 10) || 1;
            const perPage = 20;
            const totalPages = Math.max(1, Math.ceil(settings.numberList.length / perPage));
            const start = (page - 1) * perPage;
            const pageNums = settings.numberList.slice(start, start + perPage);

            await sendStyledCard(sock, chatId, message, [
                {
                    title: `EXCLUDE LIST (${page}/${totalPages})`,
                    lines: [
                        `📊 Total: ${settings.numberList.length}`,
                        pageNums.length > 0
                            ? pageNums.map((n, i) => `${start + i + 1}. +${n}`).join(', ')
                            : 'None',
                    ],
                },
            ]);
        }
        else if (action === 'includeclear') {
            if (settings.numberList.length === 0) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY EMPTY',
                        lines: [
                            'Include list is already empty.',
                            '💡 Use .areact include add <numbers> to add.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, numberList: [] }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '✅ INCLUDE LIST CLEARED',
                    lines: [
                        '🗑️ Include (0)',
                        '🌐 Filter: All Numbers',
                    ],
                },
            ]);
        }
        else if (action === 'excludeclear') {
            if (settings.numberList.length === 0) {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '⚠️ ALREADY EMPTY',
                        lines: [
                            'Exclude list is already empty.',
                            '💡 Use .areact exclude add <numbers> to add.',
                        ],
                    },
                ]);
                return;
            }
            saveAutoReactionState({ ...settings, numberList: [] }, uid);
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '✅ EXCLUDE LIST CLEARED',
                    lines: [
                        '🗑️ Exclude (0)',
                        '🌐 Filter: All Numbers',
                    ],
                },
            ]);
        }
        else if (['commands', 'others', 'self', 'groups', 'dms', 'lockedgroups'].includes(action)) {
            const subAction = args[1]?.toLowerCase();
            if (subAction === 'on' || subAction === 'off') {
                const settingMap = {
                    commands: 'reactToCommands',
                    others: 'reactToOthers',
                    self: 'reactToSelf',
                    groups: 'reactInGroups',
                    dms: 'reactInDMs',
                    lockedgroups: 'reactInLockedGroups'
                };
                const key = settingMap[action];
                const newState = subAction === 'on';

                if (settings[key] === newState) {
                    await sendStyledCard(sock, chatId, message, [
                        {
                            title: `⚠️ ALREADY ${newState ? 'ENABLED' : 'DISABLED'}`,
                            lines: [
                                `${action}: ${newState ? '✓ On' : '✕ Off'}`,
                                `💡 Use .areact ${action} ${newState ? 'off' : 'on'} to toggle.`,
                            ],
                        },
                    ]);
                    return;
                }
                saveAutoReactionState({ ...settings, [key]: newState }, uid);
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: `${action.toUpperCase()} ${newState ? 'ENABLED' : 'DISABLED'}`,
                        lines: [
                            `${action}: ${newState ? '✓ On' : '✕ Off'}`,
                            `💡 Use .areact ${action} ${newState ? 'off' : 'on'} to toggle.`,
                        ],
                    },
                ]);
            } else {
                await sendStyledCard(sock, chatId, message, [
                    {
                        title: '✕ USAGE',
                        lines: [
                            `Specify on or off for ${action}.`,
                            `• .areact ${action} on|off`,
                        ],
                    },
                ]);
            }
        }
        else {
            await sendStyledCard(sock, chatId, message, [
                {
                    title: '✕ INVALID COMMAND',
                    lines: [
                        'Unrecognized subcommand.',
                        '• .areact',
                        '• .areact on|off',
                        '• .areact random | specific <emoji>',
                    ],
                },
            ]);
        }
    } catch (error) { console.error('Error handling areact command:', error); }
}

module.exports = {
    addCommandReaction,
    handleAreactCommand,
    handleAutoreact,
    syncAutoReactFromSupabaseIfAvailable,
    ensureAutoReactSync,
};
