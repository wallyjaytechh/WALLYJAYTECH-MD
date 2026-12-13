//════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════//
//                                                                                                                                                                                        //
//                                                             𝐖𝐀𝐋𝐋𝐘𝐉𝐀𝐘𝐓𝐄𝐂𝐇-𝐌𝐃 𝐁𝐎𝐓                                                                                                     //
//                                                                                                                                                                                        //
//                                                                  𝐕 : 1.0.0                                                                                                             //
//                                                                                                                                                                                        //
//                                                                                                                                                                                        //
//                ██╗    ██╗ █████╗ ██╗     ██╗  ██╗   ██╗   ██╗ █████╗ ██╗   ██╗████████╗███████╗ ██████╗██╗  ██╗      ███╗   ███╗██████╗                                 //
//                ██║    ██║██╔══██╗██║     ██║  ╚██╗ ██╔╝   ██║██╔══██╗╚██╗ ██╔╝╚══██╔══╝██╔════╝██╔════╝██║  ██║      ████╗ ████║██╔══██╗                              //
//                ██║ █╗ ██║███████║██║     ██║   ╚████╔╝    ██║███████║ ╚████╔╝    ██║   █████╗  ██║     ███████║█████╗██╔████╔██║██║  ██║                               //
//                ██║███╗██║██╔══██║██║     ██║    ╚██╔╝██   ██║██╔══██║  ╚██╔╝     ██║   ██╔══╝  ██║     ██╔══██║╚════╝██║╚██╔╝██║██║  ██║                               //
//                ╚███╔███╔╝██║  ██║███████╗███████╗██║ ╚█████╔╝██║  ██║   ██║      ██║   ███████╗╚██████╗██║  ██║      ╚═╝ ╚═╝ ██║██████╔╝                              //
//                 ╚══╝╚══╝ ╚═╝  ╚═╝╚══════╝╚══════╝╚═╝  ╚════╝ ╚═╝  ╚═╝   ╚═╝      ╚═╝   ╚══════╝ ╚═════╝╚═╝  ╚═╝      ╚═╝     ╚═╝╚═════╝                                 //
//                                                                                                                                                                                        //
//                                                                 𝐂𝐎𝐏𝐘𝐑𝐈𝐆𝐇𝐓 2025                                                                                                        //
//                                                                                                                                                                                        //
//                                                                                                                                                                                        //
//════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════//
//* 
//  * project_name : WALLYJAYTECH-MD
//  * author : wallyjaytech
//  * youtube : https://www.youtube.com/wallyjaytechy
//  * description : WALLYJAYTECH-MD ,A Multi-Device whatsapp user bot. 
//*
//*
//re-upload? recode? copy code? give credit to wallyjaytech 2025:)
//Instagram: wallyjaytech
//Telegram: t.me/wallyjaytech
//GitHub: wallyjaytechh
//WhatsApp: +2348144317152
//want more free bot scripts? subscribe to my youtube channel: https://youtube.com/@wallyjaytechy
//   * Created By Github: wallyjaytechh.
//   * Credit To ally jay tech
//   * © 2025 WALLYJAYTECH-MD.
// ⛥┌┤
// */
// 🧹 Fix for ENOSPC / temp overflow in hosted panels
const log = (...args) => process.stderr.write(args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ') + '\n');

const fs = require('fs');
const path = require('path');


// Redirect temp storage away from system /tmp
const customTemp = path.join(process.cwd(), 'temp');
if (!fs.existsSync(customTemp)) fs.mkdirSync(customTemp, { recursive: true });
process.env.TMPDIR = customTemp;
process.env.TEMP = customTemp;
process.env.TMP = customTemp;
// Auto-create missing data files
(function() {
    const dataDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    
    const defaultFiles = {
        'messageCount.json': { isPublic: true },
        'banned.json': []
    };
    
    for (const [file, content] of Object.entries(defaultFiles)) {
        const filePath = path.join(dataDir, file);
        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, JSON.stringify(content, null, 2));
            log(`📁 Auto-created: ${file}`);
        }
    }
})();
// Auto-cleaner every 3 hours
setInterval(() => {
  fs.readdir(customTemp, (err, files) => {
    if (err) return;
    for (const file of files) {
      const filePath = path.join(customTemp, file);
      fs.stat(filePath, (err, stats) => {
        if (!err && Date.now() - stats.mtimeMs > 3 * 60 * 60 * 1000) {
          fs.unlink(filePath, () => {});
        }
      });
    }
  });
  log('🧹 Temp folder auto-cleaned');
}, 3 * 60 * 60 * 1000);

// At the top
const diceCommand = require('./commands/dice');
const takeoutCommand = require('./commands/takeout');

const settings = require('./settings');
require('./config.js');
const { isBanned } = require('./lib/isBanned');
const checktruthCommand = require('./commands/checktruth');
const yts = require('yt-search');
const { fetchBuffer } = require('./lib/myfunc');
const fetch = require('node-fetch');
const ytdl = require('ytdl-core');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const { isSudo } = require('./lib/index');
const isOwnerOrSudo = require('./lib/isOwner');
const { sendOwnerOnlyNotice } = require('./lib/ownerAccessNotice');
const { autoreadCommand, isAutoreadEnabled, handleAutoread } = require('./commands/autoread');
const { getAutoreadText } = require('./language/autoread_lang');
const langManager = require('./language/manager');

let autotypingLangMod = null;
try {
    autotypingLangMod = require('./language/autotyping_lang');
} catch (e) {}

let autorecordLangMod = null;
try {
    autorecordLangMod = require('./language/autorecord_lang');
} catch (e) {}

function normalizeCommandToken(token) {
    return String(token || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function resolveActiveLangCode(senderId) {
    const digits = String(senderId || '').split('@')[0].split(':')[0];
    return String(
        (typeof langManager?.getLastSelectedLanguage === 'function' &&
            langManager.getLastSelectedLanguage(digits)) ||
        (typeof langManager?.getUserLanguage === 'function' &&
            langManager.getUserLanguage(digits)) ||
        settings?.botLanguage ||
        'en'
    ).toLowerCase();
}

function isAutoreadCommandForActiveLang(rawFirstToken, senderId) {
    const activeLang = resolveActiveLangCode(senderId);
    const expectedCmd = getAutoreadText(activeLang, 'cmdName');
    return normalizeCommandToken(rawFirstToken) === normalizeCommandToken(expectedCmd);
}

function isAutotypingCommandForActiveLang(rawFirstToken, senderId) {
    const normalized = normalizeCommandToken(rawFirstToken);
    if (!normalized) return false;
    const activeLang = resolveActiveLangCode(senderId);
    if (typeof autotypingLangMod?.getAutotypingText === 'function') {
        const expectedCmd = autotypingLangMod.getAutotypingText(activeLang, 'cmdName');
        if (expectedCmd && normalizeCommandToken(expectedCmd) === normalized) {
            return true;
        }
    }
    if (normalized === 'autotyping' && (activeLang === 'en' || activeLang === 'pcm')) {
        return true;
    }
    return false;
}

function isAutorecordCommandForActiveLang(rawFirstToken, senderId) {
    const normalized = normalizeCommandToken(rawFirstToken);
    if (!normalized) return false;
    const activeLang = resolveActiveLangCode(senderId);
    if (typeof autorecordLangMod?.getAutorecordText === 'function') {
        const expectedCmd = autorecordLangMod.getAutorecordText(activeLang, 'cmdName');
        if (expectedCmd && normalizeCommandToken(expectedCmd) === normalized) {
            return true;
        }
    }
    if (normalized === 'autorecord' && (activeLang === 'en' || activeLang === 'pcm')) {
        return true;
    }
    return false;
}

// Command imports
const {
    unlimitedChipsCommand,
    buyChipsCommand,
    addChipsCommand,
    checkBalanceCommand,
    resetChipsCommand,
    viewTransactionsCommand
} = require('./commands/chipsystem');
const { 
    coinflipCommand, 
    coinstatsCommand, 
    coindailyCommand, 
    coinleaderboardCommand,
    coinhelpCommand 
} = require('./commands/coinflip');
const { saveStatusCommand } = require('./commands/simplestatus');
const { setBotNameCommand, setBotOwnerCommand, setOwnerNumberCommand,setYTChannelCommand,setPackNameCommand,setAuthorCommand, setTimezoneCommand,configHelpCommand } = require('./commands/wallyjaytech');
const { checkUpdateCommand, updateInfoCommand, autoCheckUpdates } = require('./commands/checkupdate');
const getppCommand = require('./commands/getpp');
const { leaveCommand } = require('./commands/leave');
const blockCommand = require('./commands/block');
const unblockCommand = require('./commands/unblock');
const { pollCommand, voteCommand } = require('./commands/poll');
const { joinCommand } = require('./commands/join');
const { antiforeignCommand, handleAntiforeign } = require('./commands/antiforeign');
const { autorecordtypeCommand, isAutorecordtypeEnabled, handleAutorecordtypeForMessage, handleAutorecordtypeForCommand, showRecordTypeAfterCommand } = require('./commands/autorecordtype');
const { 
    autorecordCommand, 
    isAutorecordEnabled, 
    handleAutorecordForMessage, 
    handleAutorecordForCommand, 
    showRecordingAfterCommand,
    stopAllInfiniteRecordings 
} = require('./commands/autorecord');
const { 
    autotypingCommand, 
    isAutotypingEnabled, 
    handleAutotypingForMessage, 
    handleAutotypingForCommand, 
    showTypingAfterCommand,
    stopAllInfiniteTyping 
} = require('./commands/autotyping');
const { autoStatusCommand, handleStatusUpdate, handleBulkStatusUpdate } = require('./commands/autostatus');
const { execute: antibotCommand, handleMessage: handleAntibotDetection } = require('./commands/antibot');
const tagAllCommand = require('./commands/tagall');
const helpCommand = require('./commands/help');
const menuCommand = require('./commands/menu');
const { handleMenuNumberReply } = require('./commands/menu');
const banCommand = require('./commands/ban');
const { promoteCommand } = require('./commands/promote');
const { demoteCommand } = require('./commands/demote');
const muteCommand = require('./commands/mute');
const unmuteCommand = require('./commands/unmute');
const { getjidCommand, getMentionedJids } = require('./commands/getjid');
const stickerCommand = require('./commands/sticker');
const isAdmin = require('./lib/isAdmin');
const warnCommand = require('./commands/warn');
const warningsCommand = require('./commands/warnings');
const ttsCommand = require('./commands/tts');
const { tictactoeCommand, handleTicTacToeMove } = require('./commands/tictactoe');
const { incrementMessageCount, topMembers } = require('./commands/topmembers');
const ownerCommand = require('./commands/owner');
const deleteCommand = require('./commands/delete');
const { handleAntilinkCommand, handleLinkDetection } = require('./commands/antilink');
const { handleAntitagCommand, handleTagDetection } = require('./commands/antitag');
const { Antilink } = require('./lib/antilink');
const { handleMentionDetection, mentionToggleCommand, setMentionCommand } = require('./commands/mention');
const memeCommand = require('./commands/meme');
const tagCommand = require('./commands/tag');
const tagNotAdminCommand = require('./commands/tagnotadmin');
const hideTagCommand = require('./commands/hidetag');
const jokeCommand = require('./commands/joke');
const quoteCommand = require('./commands/quote');
const factCommand = require('./commands/fact');
const weatherCommand = require('./commands/weather');
const newsCommand = require('./commands/news');
const kickCommand = require('./commands/kick');
const simageCommand = require('./commands/simage');
const attpCommand = require('./commands/attp');
const { startHangman, guessLetter } = require('./commands/hangman');
const { startTrivia, answerTrivia } = require('./commands/trivia');
const { complimentCommand } = require('./commands/compliment');
const { insultCommand } = require('./commands/insult');
const { eightBallCommand } = require('./commands/eightball');
const { lyricsCommand } = require('./commands/lyrics');
const { dareCommand } = require('./commands/dare');
const { truthCommand } = require('./commands/truth');
const clearCommand = require('./commands/clear');
const pingCommand = require('./commands/ping');
const aliveCommand = require('./commands/alive');
const blurCommand = require('./commands/img-blur');
const { welcomeCommand, handleJoinEvent } = require('./commands/welcome');
const { goodbyeCommand, handleLeaveEvent } = require('./commands/goodbye');
const githubCommand = require('./commands/github');
const { handleAntiBadwordCommand, handleBadwordDetection } = require('./lib/antibadword');
const antibadwordCommand = require('./commands/antibadword');
const { chatbotCommand, handleChatbotResponse } = require('./commands/chatbot');
const takeCommand = require('./commands/take');
const flirtCommand = require('./commands/flirt');
const characterCommand = require('./commands/character');
const wastedCommand = require('./commands/wasted');
const shipCommand = require('./commands/ship');
const groupInfoCommand = require('./commands/groupinfo');
const resetlinkCommand = require('./commands/resetlink');
const staffCommand = require('./commands/staff');
const unbanCommand = require('./commands/unban');
const emojimixCommand = require('./commands/emojimix');
const { handlePromotionEvent } = require('./commands/promote');
const { handleDemotionEvent } = require('./commands/demote');
const viewOnceCommand = require('./commands/viewonce');
const clearSessionCommand = require('./commands/clearsession');

const { simpCommand } = require('./commands/simp');
const { stupidCommand } = require('./commands/stupid');
const stickerTelegramCommand = require('./commands/stickertelegram');
const textmakerCommand = require('./commands/textmaker');
const { handleAntideleteCommand, handleMessageRevocation, storeMessage } = require('./commands/antidelete');
const clearTmpCommand = require('./commands/cleartmp');
const tempfileCommand = require('./commands/tempfile');
const setProfilePicture = require('./commands/setpp');
const { setGroupDescription, setGroupName, setGroupPhoto } = require('./commands/groupmanage');
const instagramCommand = require('./commands/instagram');
const facebookCommand = require('./commands/facebook');
const spotifyCommand = require('./commands/spotify');
const playCommand = require('./commands/play');
const tiktokCommand = require('./commands/tiktok');
const songCommand = require('./commands/song');
const geminiCommand = require('./commands/gemini');
const urlCommand = require('./commands/url');
const { handleTranslateCommand } = require('./commands/translate');
const { handleSsCommand } = require('./commands/ss');
const { addCommandReaction, handleAreactCommand, handleAutoreact } = require('./lib/reactions');
const goodnightCommand = require('./commands/goodnight');
const poetCommand = require('./commands/poet');
const rosedayCommand = require('./commands/roseday');
const generateCommand = require('./commands/generate');
const videoCommand = require('./commands/video');
const sudoCommand = require('./commands/sudo');
const { miscCommand, handleHeart } = require('./commands/misc');
const { animeCommand } = require('./commands/anime');
const { piesCommand, piesAlias } = require('./commands/pies');
const stickercropCommand = require('./commands/stickercrop');
const updateCommand = require('./commands/update');
const removebgCommand = require('./commands/removebg');
const { reminiCommand } = require('./commands/remini');
const { igsCommand } = require('./commands/igs');
const { anticallCommand, readState: readAnticallState } = require('./commands/anticall');
const { pmblockerCommand, readState: readPmBlockerState } = require('./commands/pmblocker');
const settingsCommand = require('./commands/settings');
const aivideoCommand = require('./commands/aivideo');
const { menuStyleCommand } = require('./commands/menustyle');
const { menuFontCommand } = require('./commands/menufont');
const totalUsersCommand = require('./commands/totaluser');
const userInfoCommand = require('./commands/userinfo');
const gptCommand = require('./commands/gpt');
const codeCommand = require('./commands/code');
const summariseCommand = require('./commands/summarise');
const subscribeCommand = require('./commands/subscribe');
const { setpremiumCommand, rmpremiumCommand, listpremiumCommand, checkplanCommand } = require('./commands/premium');
const languageCommand = require('./commands/language');


// ---- COMMAND ALIASES ----
const commandAliases = {
    'code': ['code', 'código', 'codice', 'код', 'كود', '代码', '코드', 'コード', 'कोड', 'کوڈ', 'কোড', 'koodu', 'kóòdù', 'kode', 'kod', 'mã', 'குறியீடு'],
    'menu': ['menu', 'menü', 'menú', 'ndepụta', 'àtòjọ', 'القائمة', '菜单', 'मेनू', 'menú', 'меню', 'مینو', 'মেনু', 'menu', 'menù', 'menu', 'メニュー', 'menu', 'menü', '메뉴', 'thựcđơn', 'பட்டியல்'],
    'language': ['language', 'sprache', 'harshe', 'asụsụ', 'èdè', 'langue', 'اللغة', '语言', 'भाषा', 'idioma', 'язык', 'زبان', 'ভাষা', 'langue', 'lingua', 'bahasa', '言語', 'lugha', 'dil', '언어', 'ngônngữ', 'மொழி'],
    'autorecord': [
        'autorecord',
        'rikodin_murya',
        'gbàsílé_ohùn',
        'ndekọ_olu',
        'enregauto',
        'autoaufnahme',
        'تسجيل_تلقائي',
        '自动录音',
        'ऑटोरिकॉर्ड',
        'autograbacion',
        'gravacaoauto',
        'автозапись',
        'آٹو_ریکارڈ',
        'অটোরেকর্ড',
        'regauto',
        'rekam_otomatis',
        '自動録音',
        'rekodi_otomatiki',
        'otokaydet',
        '자동녹음',
        'tựđộngghi',
        'தானியங்கிபதிவு',
    ],
};

function isAliasAllowedForActiveLang(canonicalCommand, normalizedToken, senderId) {
    const activeLang = resolveActiveLangCode(senderId);

    if (canonicalCommand === 'autoread') {
        const expected = normalizeCommandToken(getAutoreadText(activeLang, 'cmdName'));
        return normalizedToken === expected || (normalizedToken === 'autoread' && (activeLang === 'en' || activeLang === 'pcm'));
    }

    if (canonicalCommand === 'autotyping') {
        const expected = normalizeCommandToken(
            autotypingLangMod?.getAutotypingText?.(activeLang, 'cmdName') || 'autotyping'
        );
        return normalizedToken === expected || (normalizedToken === 'autotyping' && (activeLang === 'en' || activeLang === 'pcm'));
    }

    if (canonicalCommand === 'autorecord') {
        const expected = normalizeCommandToken(
            autorecordLangMod?.getAutorecordText?.(activeLang, 'cmdName') || 'autorecord'
        );
        return normalizedToken === expected || (normalizedToken === 'autorecord' && (activeLang === 'en' || activeLang === 'pcm'));
    }

    return true;
}

function resolveCommand(input, senderId = null) {
    const cmd = normalizeCommandToken(String(input || '').replace(/^\./, ''));
    for (const [command, aliases] of Object.entries(commandAliases)) {
        if (aliases.some((a) => normalizeCommandToken(a) === cmd)) {
            if (senderId && !isAliasAllowedForActiveLang(command, cmd, senderId)) {
                return '';
            }
            return command;
        }
    }
    return cmd;
}


// Global settings
global.packname = settings.packname;
global.author = settings.author;
global.channelLink = "https://whatsapp.com/channel/0029Vb64CFeHFxP6SQN1VY0I";
global.ytch = settings.ytChannel || "WALLY JAY TECH";

// ADD PLATFORM DETECTION HERE
function getDeploymentPlatform() {
    if (process.env.RENDER) {
        return 'Render';
    } else if (process.env.CODESPACE_NAME) {
        return 'Codespaces';
    } else if (process.env.PANEL_APP) {
        return 'Panel';
    } else {
        return 'Local Machine';
    }
}

global.deploymentPlatform = getDeploymentPlatform();
function formatUptime(seconds) {
    const days = Math.floor(seconds / (24 * 60 * 60));
    const hours = Math.floor((seconds % (24 * 60 * 60)) / (60 * 60));
    const minutes = Math.floor((seconds % (60 * 60)) / 60);
    const secs = Math.floor(seconds % 60);
    
    const parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
    
    return parts.join(' ');
}
// Add this near the top of main.js with other global configurations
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

async function handleMessages(sock, messageUpdate, printLog) {
    try {
        const { messages, type } = messageUpdate;
        if (type !== 'notify') return;

        const message = messages[0];
        if (!message?.message) return;
        
        let chatId = message.key.remoteJid;
        const isGroup = chatId ? chatId.endsWith('@g.us') : false;
        const isStatus = chatId === 'status@broadcast';

        // LID FIX: resolve private LID chats to real sendable JID
        if (!isGroup && !isStatus && String(chatId || '').endsWith('@lid')) {
            if (message.key.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) {
                chatId = message.key.remoteJidAlt;
            } else if (sock?.signalRepository?.lidMapping?.getPNForLID) {
                try {
                    const pn = await sock.signalRepository.lidMapping.getPNForLID(chatId);
                    const digits = String(pn || '').split('@')[0].split(':')[0].replace(/\D/g, '');
                    if (digits.length >= 7) chatId = `${digits}@s.whatsapp.net`;
                } catch (e) {}
            }
        }
        
        // Handle autoread functionality
        await handleAutoread(sock, message);
        

        // Store message for antidelete feature
        if (message.message) {
            storeMessage(sock, message);
        }

        // Cache LID → real phone mapping for antiforeign
        if (!isGroup && message.key.remoteJid?.endsWith('@lid')) {
            log('🔍 LID KEY:', JSON.stringify(message.key));
            try {
                const store = require('./lib/lightweight_store');
                const realJid = message.key.participant || 
                                message.participant ||
                                message.verifiedBizAcc ||
                                null;
                if (realJid?.includes('@s.whatsapp.net')) {
                    store.contacts[message.key.remoteJid] = { id: realJid };
                    log(`📌 Cached LID: ${message.key.remoteJid} → ${realJid}`);
                }
            } catch (e) {}
        }

        // Handle autoreact for ALL messages
        await handleAutoreact(sock, message);

        // Handle antiforeign blocking on ALL private messages
        if (!isGroup && !message.key.fromMe) {
            const wasBlocked = await handleAntiforeign(sock, chatId, message);
            if (wasBlocked) return;
        } 
        
        // Handle message/status revocation
        if (message.message?.protocolMessage) {
            await handleMessageRevocation(sock, message);
            if (message.message?.protocolMessage?.type === 0) return;
        }

        const rawJid = message.key.participant || message.key.remoteJid;
        let senderId = rawJid.endsWith('@lid') 
            ? (message.key.remoteJidAlt || sock.decodeJid(rawJid) || rawJid)
            : rawJid;

   
        const senderIsSudo = await isSudo(senderId);
        const senderIsOwnerOrSudo = await isOwnerOrSudo(senderId, sock, chatId);

        // 🔥 AGGRESSIVE DEBUG
        log('═══════════════════════════════════════');
        log('📨 MESSAGE DEBUG');
        log('├ chatId:', chatId);
        log('├ isGroup:', isGroup);
        log('├ fromMe:', message.key.fromMe);
        log('├ senderId:', senderId);
        log('├ isSudo:', senderIsSudo);
        log('├ isOwnerOrSudo:', senderIsOwnerOrSudo);
        log('═══════════════════════════════════════');

        // Handle button responses
        if (message.message?.buttonsResponseMessage) {
            const buttonId = message.message.buttonsResponseMessage.selectedButtonId;
  
            if (buttonId === 'channel') {
                await sock.sendMessage(chatId, { 
                    text: '📢 *Join our Channel:*\nhttps://whatsapp.com/channel/0029Vb64CFeHFxP6SQN1VY0I' 
                }, { quoted: message });
                return;
            } else if (buttonId === 'owner') {
                const ownerCommand = require('./commands/owner');
                await ownerCommand(sock, chatId);
                return;
            } else if (buttonId === 'support') {
                await sock.sendMessage(chatId, { 
                    text: `🔗 *Support*\n\nhttps://chat.whatsapp.com/KWr561NJbHGGrT8YCSRibi?mode=wwt` 
                }, { quoted: message });
                return;
            }
        }
// ================================================================
// MENU NUMBER REPLY INTERCEPTOR
// If user quote-replied a bot menu message with a number 1–15,
// handle it here and skip the rest of the command pipeline.
// ================================================================
try {
    const handled = await handleMenuNumberReply(sock, message, chatId);
    if (handled) {
        log('✅ Menu number reply handled');
        return;
    }
} catch (e) {
    log('⚠️ Menu number reply error:', e.message);
}
// ================================================================


        const rawMessageText = (
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            message.message?.buttonsResponseMessage?.selectedButtonId?.trim() ||
            ''
        );

        // Get current prefix
        delete require.cache[require.resolve('./settings')];
        const settings = require('./settings');
        const currentPrefix = settings.prefix || '.';

        // Check if message is a command
        let isCommand = false;
        let commandWithoutPrefix = '';

        if (currentPrefix === '' && rawMessageText.trim()) {
            isCommand = true;
            commandWithoutPrefix = rawMessageText.trim();
        } else if (currentPrefix && rawMessageText.startsWith(currentPrefix)) {
            isCommand = true;
            commandWithoutPrefix = rawMessageText.slice(currentPrefix.length).trim();
        } else if (rawMessageText.startsWith('.')) {
            isCommand = true;
            commandWithoutPrefix = rawMessageText.slice(1).trim();
        }

// IMPORTANT: Handle non-command messages FIRST
if (!isCommand) {
    if (chatId !== 'status@broadcast' && !message.key.fromMe) {
        await handleAutorecordForMessage(sock, chatId, rawMessageText, message);
        await handleAutotypingForMessage(sock, chatId, rawMessageText, message);
    }

    if (rawMessageText.trim()) {
        if (isGroup) await Antilink(message, sock);
        if (chatId !== 'status@broadcast') {
            await handleChatbotResponse(sock, chatId, message, rawMessageText.toLowerCase(), senderId);
        }
    }
    return;
}

  // If we get here, it's a command
const rawText = commandWithoutPrefix;
const rawFirstToken = normalizeCommandToken(rawText.trim().split(/\s+/)[0] || '');
const isAutoreadAlias = isAutoreadCommandForActiveLang(rawFirstToken, senderId);
const isAutotypingAlias = isAutotypingCommandForActiveLang(rawFirstToken, senderId);
const isAutorecordAlias = isAutorecordCommandForActiveLang(rawFirstToken, senderId);

const isForeignLocalizedAlias =
    !isAutoreadAlias &&
    !isAutotypingAlias &&
    !isAutorecordAlias &&
    Object.entries(commandAliases).some(([canonical, aliases]) => {
        if (!['autoread', 'autotyping', 'autorecord'].includes(canonical)) return false;
        return aliases.some((a) => normalizeCommandToken(a) === rawFirstToken);
    });

if (isForeignLocalizedAlias) {
    return;
}

const resolvedCommand = isAutoreadAlias
    ? 'autoread'
    : isAutotypingAlias
        ? 'autotyping'
        : isAutorecordAlias
            ? 'autorecord'
            : resolveCommand(rawFirstToken, senderId);
const args = rawText.replace(/^[^\s]*\s?/, '');
const userMessage = '.' + resolvedCommand + (args ? ' ' + args : '');

// 🔥 COMMAND DEBUG
log('═══════════════════════════════════════');
log('🔧 COMMAND PARSED');
log('├ userMessage:', userMessage);
log('├ rawText:', rawText);
log('├ resolvedCommand:', resolvedCommand);
log('├ args:', args);
log('├ chatId (for reply):', chatId);
log('═══════════════════════════════════════');

log(`📝 Command used in ${isGroup ? 'group' : 'private'}: ${resolvedCommand} (prefix: ${currentPrefix || 'none'})`);

// Read bot mode once
        let isPublic = true;
        try {
            const data = JSON.parse(fs.readFileSync('./data/messageCount.json'));
            if (typeof data.isPublic === 'boolean') isPublic = data.isPublic;
        } catch (error) {
            log('Error checking access mode:', error);
        }
        
        const isOwnerOrSudoCheck = message.key.fromMe || senderIsOwnerOrSudo;
        
        // 🔥 ACCESS CHECK DEBUG
        log('═══════════════════════════════════════');
        log('🔒 ACCESS CHECK');
        log('├ isPublic:', isPublic);
        log('├ isOwnerOrSudoCheck:', isOwnerOrSudoCheck);
        log('├ willExecute:', isPublic || isOwnerOrSudoCheck);
        log('═══════════════════════════════════════');

        // Check if user is banned
        if (isBanned(senderId) && !userMessage.startsWith('.unban')) {
            if (Math.random() < 0.1) {
                await sock.sendMessage(chatId, {
                    text: '❌ You are banned from using the bot. Contact an admin to get unbanned.',
                    ...channelInfo
                });
            }
            return;
        }

        if (!message.key.fromMe) incrementMessageCount(chatId, senderId);

        if (isGroup) {
            if (userMessage) {
                await handleBadwordDetection(sock, chatId, message, userMessage, senderId);
            }
            await Antilink(message, sock);
        }

        // PM blocker
        if (!isGroup && !message.key.fromMe && !senderIsSudo) {
            try {
                const pmState = readPmBlockerState();
                if (pmState.enabled) {
                    await sock.sendMessage(chatId, { text: pmState.message || 'Private messages are blocked. Please contact the owner in groups only.' });
                    await new Promise(r => setTimeout(r, 1500));
                    try { await sock.updateBlockStatus(chatId, 'block'); } catch (e) { }
                    return;
                }
            } catch (e) { }
        }

        // In private mode, only owner/sudo can run commands
        if (!isPublic && !isOwnerOrSudoCheck) {
            log('⛔ BLOCKED: Private mode + not owner/sudo');
            return;
        }

        // List of admin commands
        const adminCommands = ['.mute', '.unmute', '.promote', '.demote', '.kick', '.tagall', '.tagnotadmin', '.hidetag', '.antilink', '.antitag', '.setgdesc', '.setgname', '.setgpp'];
        const isAdminCommand = adminCommands.some(cmd => userMessage.startsWith(cmd));

        // List of owner commands
        const ownerCommands = ['.mode', '.autostatus', '.autostatusreact', '.ban', '.unban', '.antidelete', '.cleartmp', '.tempfile', '.setpp', '.clearsession', '.areact', '.autoreact', '.autotyping', '.autorecord', '.autoread', '.pmblocker'];
        const isOwnerCommand = ownerCommands.some(cmd => userMessage.startsWith(cmd));

        let isSenderAdmin = false;
        let isBotAdmin = false;

        if (isGroup && isAdminCommand) {
            const adminStatus = await isAdmin(sock, chatId, senderId);
            isSenderAdmin = adminStatus.isSenderAdmin;
            isBotAdmin = adminStatus.isBotAdmin;

            if (!isBotAdmin) {
                await sock.sendMessage(chatId, { text: '*Please make the bot an admin to use admin commands.*', ...channelInfo }, { quoted: message });
                return;
            }

            if (
                userMessage.startsWith('.mute') ||
                userMessage === '.unmute' ||
                userMessage.startsWith('.ban') ||
                userMessage.startsWith('.unban') ||
                userMessage.startsWith('.promote') ||
                userMessage.startsWith('.demote')
            ) {
                if (!isSenderAdmin && !message.key.fromMe) {
                    await sock.sendMessage(chatId, {
                        text: 'Sorry, only group admins can use this command.',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
            }
        }

        if (isOwnerCommand) {
    if (!message.key.fromMe && !senderIsOwnerOrSudo) {
        await sendOwnerOnlyNotice(sock, chatId, message, resolvedCommand);
        return;
    }
}

let commandExecuted = false;

switch (true) {
            case userMessage === '.simage': {
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                if (quotedMessage?.stickerMessage) {
                    await simageCommand(sock, quotedMessage, chatId);
                } else {
                    await sock.sendMessage(chatId, { text: '*Please reply to a sticker with the .simage command to convert it.*', ...channelInfo }, { quoted: message });
                }
                commandExecuted = true;
                break;
            }
            case userMessage.startsWith('.kick'):
                const mentionedJidListKick = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await kickCommand(sock, chatId, senderId, mentionedJidListKick, message);
                break;
            case userMessage.startsWith('.mute'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const muteArg = parts[1];
                    const muteDuration = muteArg !== undefined ? parseInt(muteArg, 10) : undefined;
                    if (muteArg !== undefined && (isNaN(muteDuration) || muteDuration <= 0)) {
                        await sock.sendMessage(chatId, { text: 'Please provide a valid number of minutes or use .mute with no number to mute immediately.', ...channelInfo }, { quoted: message });
                    } else {
                        await muteCommand(sock, chatId, senderId, message, muteDuration);
                    }
                }
                break;
            case userMessage === '.unmute':
                await unmuteCommand(sock, chatId, senderId);
                break;
            case userMessage.startsWith('.ban'):
                if (!isGroup) {
                    if (!message.key.fromMe && !senderIsSudo) {
                        await sock.sendMessage(chatId, { text: 'Only owner/sudo can use .ban in private chat.' }, { quoted: message });
                        break;
                    }
                }
                await banCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.unban'):
                if (!isGroup) {
                    if (!message.key.fromMe && !senderIsSudo) {
                        await sock.sendMessage(chatId, { text: 'Only owner/sudo can use .unban in private chat.' }, { quoted: message });
                        break;
                    }
                }
                await unbanCommand(sock, chatId, message);
                break;
            case userMessage === '.help' || userMessage === '.fullmenu' || userMessage === '.bot' || userMessage === '.list':
                await helpCommand(sock, chatId, message, global.channelLink);
                commandExecuted = true;
                break;
        case userMessage === '.menu':
    await menuCommand(sock, chatId, message, []);
    commandExecuted = true;
    break;
            case userMessage === '.sticker' || userMessage === '.s':
                await stickerCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.warnings'):
                const mentionedJidListWarnings = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warningsCommand(sock, chatId, mentionedJidListWarnings);
                break;
            case userMessage === '.tempfile':
               await tempfileCommand(sock, chatId, message);
                 commandExecuted = true;
                break;
            case userMessage.startsWith('.warn'):
                const mentionedJidListWarn = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await warnCommand(sock, chatId, senderId, mentionedJidListWarn, message);
                break;
            case userMessage.startsWith('.tts'):
                const text = userMessage.slice(4).trim();
                await ttsCommand(sock, chatId, text, message);
                break;
            case userMessage.startsWith('.delete') || userMessage.startsWith('.del'):
                await deleteCommand(sock, chatId, message, senderId);
                break;
            case userMessage.startsWith('.attp'):
                await attpCommand(sock, chatId, message);
                break;

            case userMessage === '.settings':
                await settingsCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.mode'):
    if (!message.key.fromMe && !senderIsOwnerOrSudo) {
        await sock.sendMessage(chatId, { text: '❌ Only bot owner can use this command!' }, { quoted: message });
        return;
    }
    let data;
try {
    if (!fs.existsSync('./data/messageCount.json')) {
        data = { isPublic: true };
        const dir = './data';
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync('./data/messageCount.json', JSON.stringify(data, null, 2));
    } else {
        data = JSON.parse(fs.readFileSync('./data/messageCount.json'));
    }
} catch (error) {
    log('Error reading access mode:', error);
    data = { isPublic: true };
    try { fs.writeFileSync('./data/messageCount.json', JSON.stringify(data, null, 2)); } catch (e) {}
}

    const action = userMessage.split(' ')[1]?.toLowerCase();

    if (!action) {
        const currentMode = data.isPublic ? 'public' : 'private';
        const modeEmoji = data.isPublic ? '🌐' : '🔒';
        const modeColor = data.isPublic ? '🟢' : '🔴';
        
        const modeMessage = {
            text: `${modeEmoji} *BOT ACCESS MODE*\n\n` +
                  `${modeColor} Current Mode: *${currentMode.toUpperCase()}*\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `📖 *Usage:*\n` +
                  `└ ${settings.prefix}mode public\n` +
                  `└ ${settings.prefix}mode private\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `✨ *Examples:*\n` +
                  `└ ${settings.prefix}mode public\n` +
                  `   → Everyone can use bot\n` +
                  `└ ${settings.prefix}mode private\n` +
                  `   → Owner only access\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `🔧 *Current Settings:*\n` +
                  `└ Public Mode: ${data.isPublic ? '✅ Everyone can use' : '❌ Owner only'}\n` +
                  `└ Groups: ${data.isPublic ? '✅ All commands' : '⚠️ Moderation only'}\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `💡 *Tip:* Private mode still allows group moderation features`,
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
        
        await sock.sendMessage(chatId, modeMessage, { quoted: message });
        return;
    }

    if (action !== 'public' && action !== 'private') {
        await sock.sendMessage(chatId, {
            text: `⚠️ *Invalid Option*\n\n` +
                  `Usage: ${settings.prefix}mode public or ${settings.prefix}mode private\n\n` +
                  `Example:\n` +
                  `• ${settings.prefix}mode public - Allow everyone\n` +
                  `• ${settings.prefix}mode private - Owner only`,
            contextInfo: {
                forwardingScore: 1,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '120363420618370733@newsletter',
                    newsletterName: 'WALLYJAYTECH-MD BOTS',
                    serverMessageId: -1
                }
            }
        }, { quoted: message });
        return;
    }

    if ((action === 'public' && data.isPublic) || (action === 'private' && !data.isPublic)) {
        const currentMode = data.isPublic ? 'PUBLIC' : 'PRIVATE';
        const emoji = data.isPublic ? '🌐' : '🔒';
        await sock.sendMessage(chatId, {
            text: `⚠️ *ALREADY ${currentMode}*\n\n━━━━━━━━━━━━━━━━━━━━\n${emoji} Bot is already in *${currentMode} MODE*.\n\n💡 No changes needed.`,
            contextInfo: {
                forwardingScore: 1,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '120363420618370733@newsletter',
                    newsletterName: 'WALLYJAYTECH-MD BOTS',
                    serverMessageId: -1
                }
            }
        }, { quoted: message });
        return;
    }

    try {
        data.isPublic = action === 'public';
        fs.writeFileSync('./data/messageCount.json', JSON.stringify(data, null, 2));

        const successEmoji = action === 'public' ? '🌐' : '🔒';
        const successText = action === 'public' ? 'PUBLIC MODE' : 'PRIVATE MODE';
        const description = action === 'public' 
            ? '✅ Everyone can now use bot commands' 
            : '🔐 Only bot owner can use commands now';
        
        await sock.sendMessage(chatId, {
            text: `${successEmoji} *${successText} ACTIVATED*\n\n` +
                  `${description}\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `🔄 *Changes Applied:*\n` +
                  `└ Access: ${action === 'public' ? 'Public (Everyone)' : 'Private (Owner Only)'}\n` +
                  `└ Groups: ${action === 'public' ? 'Full access' : 'Moderation only'}\n\n` +
                  `━━━━━━━━━━━━━━━━━━━━\n` +
                  `📌 Use ${settings.prefix}mode to check current status`,
            contextInfo: {
                forwardingScore: 1,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '120363420618370733@newsletter',
                    newsletterName: 'WALLYJAYTECH-MD BOTS',
                    serverMessageId: -1
                }
            }
        }, { quoted: message });
    } catch (error) {
        log('Error updating access mode:', error);
        await sock.sendMessage(chatId, {
            text: '❌ Failed to update bot access mode',
            contextInfo: {
                forwardingScore: 1,
                isForwarded: true,
                forwardedNewsletterMessageInfo: {
                    newsletterJid: '120363420618370733@newsletter',
                    newsletterName: 'WALLYJAYTECH-MD BOTS',
                    serverMessageId: -1
                }
            }
        }, { quoted: message });
    }
    break;
            case userMessage.startsWith('.anticall'):
                if (!message.key.fromMe && !senderIsOwnerOrSudo) {
                    await sock.sendMessage(chatId, { text: 'Only owner/sudo can use anticall.' }, { quoted: message });
                    break;
                }
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    await anticallCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.pmblocker'):
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    await pmblockerCommand(sock, chatId, message, args);
                }
                commandExecuted = true;
                break;
            case userMessage === '.owner':
                await ownerCommand(sock, chatId);
                break;
             case userMessage === '.tagall':
                await tagAllCommand(sock, chatId, senderId, message);
                break;
            case userMessage === '.tagnotadmin':
                await tagNotAdminCommand(sock, chatId, senderId, message);
                break;
            case userMessage.startsWith('.hidetag'):
                {
                    const messageText = rawText.slice(8).trim();
                    const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                    await hideTagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                }
                break;
            case userMessage.startsWith('.tag'):
                const messageText = rawText.slice(4).trim();
                const replyMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
                await tagCommand(sock, chatId, senderId, messageText, replyMessage, message);
                break;
            case userMessage.startsWith('.antilink'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: '*This command can only be used in groups.*',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: '*Please make the bot an admin first.*',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await handleAntilinkCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
            case userMessage.startsWith('.antitag'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, {
                        text: '*This command can only be used in groups.*',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, {
                        text: '*Please make the bot an admin first.*',
                        ...channelInfo
                    }, { quoted: message });
                    return;
                }
                await handleAntitagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message);
                break;
          case userMessage.startsWith('.antibot'):
    await antibotCommand(sock, chatId, message, userMessage.split(' ').slice(1));
    break;
            case userMessage === '.meme':
                await memeCommand(sock, chatId, message);
                break;
            case userMessage === '.joke':
                await jokeCommand(sock, chatId, message);
                break;
            
                      case userMessage === '.quote':
                await quoteCommand(sock, chatId, message);
                break;
            case userMessage === '.getjid':
    await getjidCommand(sock, chatId, message);
    break;
     case userMessage.startsWith('.takeout'):
    await takeoutCommand(sock, chatId, message);
    break;     
case userMessage === '.dice':
    await diceCommand(sock, chatId, message);
    break;
case userMessage.startsWith('.getjid @'):
    await getMentionedJids(sock, chatId, message);
    break;
          case userMessage === '.checktruth':
    await checktruthCommand(sock, chatId, message);
    break;
            case userMessage === '.fact':
                await factCommand(sock, chatId, message, message);
                break;
            case userMessage.startsWith('.weather'):
                const city = userMessage.slice(9).trim();
                if (city) {
                    await weatherCommand(sock, chatId, message, city);
                } else {
                    await sock.sendMessage(chatId, { text: '*🌧️Please specify a city, e.g., .weather Akungba🌧️*', ...channelInfo }, { quoted: message });
                }
                break;
            case userMessage === '.news':
                await newsCommand(sock, chatId);
                break;
            case userMessage.startsWith('.ttt') || userMessage.startsWith('.tictactoe'):
                const tttText = userMessage.split(' ').slice(1).join(' ');
                await tictactoeCommand(sock, chatId, senderId, tttText);
                break;
            case userMessage.startsWith('.move'):
                const position = parseInt(userMessage.split(' ')[1]);
                if (isNaN(position)) {
                    await sock.sendMessage(chatId, { text: 'Please provide a valid position number for Tic-Tac-Toe move.', ...channelInfo }, { quoted: message });
                } else {
                    tictactoeMove(sock, chatId, senderId, position);
                }
                break;
            case userMessage === '.topmembers':
                topMembers(sock, chatId, isGroup);
                break;
            case userMessage.startsWith('.hangman'):
                startHangman(sock, chatId);
                break;
            case userMessage.startsWith('.guess'):
                const guessedLetter = userMessage.split(' ')[1];
                if (guessedLetter) {
                    guessLetter(sock, chatId, guessedLetter);
                } else {
                    sock.sendMessage(chatId, { text: 'Please guess a letter using .guess <letter>', ...channelInfo }, { quoted: message });
                }
                break;

            case userMessage.startsWith('.trivia'):
                startTrivia(sock, chatId);
                break;
            case userMessage.startsWith('.answer'):
                const answer = userMessage.split(' ').slice(1).join(' ');
                if (answer) {
                    answerTrivia(sock, chatId, answer);
                } else {
                    sock.sendMessage(chatId, { text: 'Please provide an answer using .answer <answer>', ...channelInfo }, { quoted: message });
                }
                break;
            case userMessage.startsWith('.compliment'):
                await complimentCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.insult'):
                await insultCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.8ball'):
                const question = userMessage.split(' ').slice(1).join(' ');
                await eightBallCommand(sock, chatId, question);
                break;
            case userMessage.startsWith('.lyrics'):
                const songTitle = userMessage.split(' ').slice(1).join(' ');
                await lyricsCommand(sock, chatId, songTitle, message);
                break;
            case userMessage.startsWith('.simp'):
                const quotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const mentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await simpCommand(sock, chatId, quotedMsg, mentionedJid, senderId);
                break;
         
case userMessage.startsWith('.save'):
    const saveArgs = rawText.split(' ').slice(1);
    await saveStatusCommand(sock, chatId, message, saveArgs);
    commandExecuted = true;
    break;

case userMessage.startsWith('.unlimitedchips'):
    const unlimitedArgs = rawText.split(' ').slice(1);
    await unlimitedChipsCommand(sock, chatId, message, unlimitedArgs);
    commandExecuted = true;
    break;
    
case userMessage.startsWith('.addchips'):
    const addArgs = rawText.split(' ').slice(1);
    await addChipsCommand(sock, chatId, message, addArgs);
    commandExecuted = true;
    break;
    
case userMessage.startsWith('.checkbalance'):
    const checkArgs = rawText.split(' ').slice(1);
    await checkBalanceCommand(sock, chatId, message, checkArgs);
    commandExecuted = true;
    break;
    
case userMessage.startsWith('.resetchips'):
    const resetArgs = rawText.split(' ').slice(1);
    await resetChipsCommand(sock, chatId, message, resetArgs);
    commandExecuted = true;
    break;
    
case userMessage.startsWith('.transactions'):
    const transArgs = rawText.split(' ').slice(1);
    await viewTransactionsCommand(sock, chatId, message, transArgs);
    commandExecuted = true;
    break;


case userMessage === '.buychips':
    await buyChipsCommand(sock, chatId, message);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.stupid') || userMessage.startsWith('.itssostupid') || userMessage.startsWith('.iss'):
                const stupidQuotedMsg = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const stupidMentionedJid = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
                const stupidArgs = userMessage.split(' ').slice(1);
                await stupidCommand(sock, chatId, stupidQuotedMsg, stupidMentionedJid, senderId, stupidArgs);
                break;
            case userMessage === '.dare':
                await dareCommand(sock, chatId, message);
                break;
            case userMessage === '.truth':
                await truthCommand(sock, chatId, message);
                break;
            case userMessage === '.clear':
                await clearCommand(sock, chatId, message);
                break;
case userMessage.startsWith('.coinflip'):
    const coinArgs = rawText.split(' ').slice(1);
    await coinflipCommand(sock, chatId, message, coinArgs);
    commandExecuted = true;
    break;
    
case userMessage === '.coinstats':
    await coinstatsCommand(sock, chatId, message);
    commandExecuted = true;
    break;
    
case userMessage === '.coindaily':
    await coindailyCommand(sock, chatId, message);
    commandExecuted = true;
    break;
    
case userMessage === '.coinleaderboard':
case userMessage === '.cointop':
    await coinleaderboardCommand(sock, chatId, message);
    commandExecuted = true;
    break;
    
case userMessage === '.coinhelp':
    await coinhelpCommand(sock, chatId, message);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.promote'):
                const mentionedJidListPromote = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await promoteCommand(sock, chatId, mentionedJidListPromote, message);
                break;
            case userMessage.startsWith('.demote'):
                const mentionedJidListDemote = message.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
                await demoteCommand(sock, chatId, mentionedJidListDemote, message);
                break;
case userMessage.startsWith('.setbotname'):
    const botNameArgs = rawText.slice(11).trim().split(' ');
    await setBotNameCommand(sock, chatId, message, botNameArgs);
    break;
    
case userMessage.startsWith('.setbotowner'):
    const botOwnerArgs = rawText.slice(12).trim().split(' ');
    await setBotOwnerCommand(sock, chatId, message, botOwnerArgs);
    break;
    
case userMessage.startsWith('.setownernumber'):
    const ownerNumArgs = rawText.slice(15).trim().split(' ');
    await setOwnerNumberCommand(sock, chatId, message, ownerNumArgs);
    break;
    
case userMessage.startsWith('.setytchannel'):
    const ytArgs = rawText.slice(13).trim().split(' ');
    await setYTChannelCommand(sock, chatId, message, ytArgs);
    break;
    
case userMessage.startsWith('.setpackname'):
    const packArgs = rawText.slice(12).trim().split(' ');
    await setPackNameCommand(sock, chatId, message, packArgs);
    break;
    
case userMessage.startsWith('.setauthor'):
    const authorArgs = rawText.slice(10).trim().split(' ');
    await setAuthorCommand(sock, chatId, message, authorArgs);
    break;
    
case userMessage.startsWith('.settimezone'):
    const timezoneArgs = rawText.slice(12).trim().split(' ');
    await setTimezoneCommand(sock, chatId, message, timezoneArgs);
    break;
    
case userMessage === '.confighelp':
    await configHelpCommand(sock, chatId, message);
    break;
            case userMessage === '.ping':
                await pingCommand(sock, chatId, message);
                break;
            case userMessage === '.alive':
                await aliveCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.mention '):
                {
                    const args = userMessage.split(' ').slice(1).join(' ');
                    const isOwner = message.key.fromMe || senderIsSudo;
                    await mentionToggleCommand(sock, chatId, message, args, isOwner);
                }
                break;
            case userMessage === '.setmention':
                {
                    const isOwner = message.key.fromMe || senderIsSudo;
                    await setMentionCommand(sock, chatId, message, isOwner);
                }
                break;
            case userMessage.startsWith('.blur'):
                const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                await blurCommand(sock, chatId, message, quotedMessage);
                break;
            case userMessage.startsWith('.welcome'):
                if (isGroup) {
                    if (!isSenderAdmin) {
                        const adminStatus = await isAdmin(sock, chatId, senderId);
                        isSenderAdmin = adminStatus.isSenderAdmin;
                    }

                    if (isSenderAdmin || message.key.fromMe) {
                        await welcomeCommand(sock, chatId, message);
                    } else {
                        await sock.sendMessage(chatId, { text: 'Sorry, only group admins can use this command.', ...channelInfo }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message });
                }
                break;
          case userMessage === '.setprefix':
            case userMessage.startsWith('.setprefix '):
                {
                    const setprefixCmd = require('./commands/setprefix');
                    const prefixArgs = userMessage.split(' ').slice(1);
                    await setprefixCmd.execute(sock, chatId, message, prefixArgs);
                    commandExecuted = true;
                }
                break;
            case userMessage.startsWith('.goodbye'):
                if (isGroup) {
                    if (!isSenderAdmin) {
                        const adminStatus = await isAdmin(sock, chatId, senderId);
                        isSenderAdmin = adminStatus.isSenderAdmin;
                    }

                    if (isSenderAdmin || message.key.fromMe) {
                        await goodbyeCommand(sock, chatId, message);
                    } else {
                        await sock.sendMessage(chatId, { text: '*Sorry, only group admins can use this command.*', ...channelInfo }, { quoted: message });
                    }
                } else {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message });
                }
                break;
          case userMessage === '.restart':
                {
                    const restartCmd = require('./commands/restart');
                    await restartCmd.execute(sock, chatId, message, userMessage.split(' ').slice(1));
                    commandExecuted = true;
                }
                break;
 case userMessage === '.checkupdate' || userMessage === '.cu':
            case userMessage === '.updatecheck':
                await checkUpdateCommand(sock, chatId, message);
                commandExecuted = true;
                break;

            case userMessage === '.updateinfo' || userMessage === '.upinfo':
                await updateInfoCommand(sock, chatId, message);
                commandExecuted = true;
                break;
          case userMessage === '.botinfo' || userMessage === '.binfo':
                {
                    const uptime = formatUptime(process.uptime());
                    const memory = process.memoryUsage();
                    const memUsage = Math.round(memory.heapUsed / 1024 / 1024);
                    const totalMem = Math.round(memory.heapTotal / 1024 / 1024);
                    const updateStatus = require('./commands/checkupdate').getUpdateStatus();
                    const settings = require('./settings');
                    
                    let commandCount = 0;
                    try {
                        const fs = require('fs');
                        const content = fs.readFileSync(__filename, 'utf8');
                        const commandPattern = /case\s+userMessage\s*(===|\.startsWith\()\s*['"`]\.([^'"`]+)['"`]/g;
                        const matches = [...content.matchAll(commandPattern)];
                        commandCount = new Set(matches.map(m => m[2])).size;
                    } catch (e) {
                        commandCount = 150;
                    }
                    
                    let botMode = 'Public (default)';
                    try {
                        const fs = require('fs');
                        if (fs.existsSync('./data/messageCount.json')) {
                            const data = JSON.parse(fs.readFileSync('./data/messageCount.json', 'utf8'));
                            const isPublic = data.isPublic !== false;
                            botMode = isPublic ? 'Public' : 'Private';
                        }
                    } catch (error) {
                        log('Error reading bot mode:', error);
                        botMode = 'Public (error reading)';
                    }
                    
                    let lastCheckTime = 'Never';
                    if (updateStatus.lastCheck) {
                        if (settings.timezone) {
                            try {
                                const moment = require('moment-timezone');
                                if (moment.tz.zone(settings.timezone)) {
                                    lastCheckTime = moment(updateStatus.lastCheck)
                                        .tz(settings.timezone)
                                        .format('YYYY-MM-DD HH:mm:ss');
                                } else {
                                    lastCheckTime = updateStatus.lastCheck.toISOString() + ` (Invalid timezone: ${settings.timezone})`;
                                }
                            } catch (error) {
                                lastCheckTime = updateStatus.lastCheck.toLocaleString('en-US', {
                                    timeZone: settings.timezone
                                }) || updateStatus.lastCheck.toISOString();
                            }
                        } else {
                            lastCheckTime = updateStatus.lastCheck.toISOString() + ' (UTC - No timezone set)';
                        }
                    }
                    
                    let botInfoText = `🤖 *BOT INFORMATION*\n\n` +
                                    `*Name:* ${settings.botName || 'WALLYJAYTECH-MD'}\n` +
                                    `*Version:* v${settings.version}\n` +
                                    `*Platform:* ${global.deploymentPlatform}\n` +
                                    `*Node.js:* ${process.version}\n` +
                                    `*Uptime:* ${uptime}\n` +
                                    `*Memory:* ${memUsage}MB / ${totalMem}MB\n` +
                                    `*Prefix:* ${settings.prefix}\n` +
                                    `*Owner:* ${settings.botOwner}\n` +
                                    `*Mode:* ${botMode}\n`;
                    
                    if (settings.timezone) {
                        botInfoText += `*Timezone:* ${settings.timezone}\n\n`;
                    } else {
                        botInfoText += `*Timezone:* Not set\n\n`;
                    }
                    
                    botInfoText += `📊 *Statistics:*\n` +
                                 `• Commands: ${commandCount}+\n` +
                                 `• Last Update Check: ${lastCheckTime}\n` +
                                 `• Update Available: ${updateStatus.updateAvailable ? 'Yes 🟢' : 'No ✅'}\n\n` +
                                 `🔗 *Links:*\n` +
                                 `• GitHub: https://github.com/wallyjaytechh/WALLYJAYTECH-MD\n` +
                                 `• YouTube: https://youtube.com/@wallyjaytechy\n` +
                                 `• Channel: ${global.channelLink}\n\n` +
                                 `📌 *Update Commands:*\n` +
                                 `• .checkupdate - Check for updates\n` +
                                 `• .updateinfo - Update details\n` +
                                 `• .update - Update bot\n` +
                                 `• .botinfo - This menu`;
                    
                    await sock.sendMessage(chatId, {
                        text: botInfoText,
                        ...channelInfo
                    }, { quoted: message });
                    commandExecuted = true;
                }
                break;
          case userMessage.startsWith('.getpp'):
    await getppCommand(sock, chatId, message);
    break;
          case userMessage.startsWith('.block'):
    await blockCommand(sock, chatId, message);
    commandExecuted = true;
    break;
         case userMessage === '.leave':
    await leaveCommand(sock, chatId, message);
    commandExecuted = true;
    break; 
case userMessage.startsWith('.unblock'):
    await unblockCommand(sock, chatId, message);
    commandExecuted = true;
    break;
            case userMessage === '.script':
    await githubCommand(sock, chatId, message);
    break;
          case userMessage.startsWith('.poll'):
    await pollCommand(sock, chatId, message);
    commandExecuted = true;
    break;
case userMessage.startsWith('.vote'):
    await voteCommand(sock, chatId, message);
    commandExecuted = true;
    break;
case userMessage.startsWith('.join'):
    await joinCommand(sock, chatId, message);
    commandExecuted = true;
    break;
          case userMessage.startsWith('.antiforeign'):
    await antiforeignCommand(sock, chatId, message);
    commandExecuted = true;
    break;
          case userMessage.startsWith('.autorecordtype'):
    await autorecordtypeCommand(sock, chatId, message);
    commandExecuted = true;
    break;
case userMessage.startsWith('.autorecord'):
    await autorecordCommand(sock, chatId, message);
    break;     
            case userMessage.startsWith('.menufont'):
    const menuFontArgs = userMessage.split(' ').slice(1);
    await menuFontCommand(sock, chatId, message, menuFontArgs);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.menustyle'):
    const menuStyleArgs = userMessage.split(' ').slice(1);
    await menuStyleCommand(sock, chatId, message, menuStyleArgs);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.antibadword'):
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message });
                    return;
                }

                const adminStatus = await isAdmin(sock, chatId, senderId);
                isSenderAdmin = adminStatus.isSenderAdmin;
                isBotAdmin = adminStatus.isBotAdmin;

                if (!isBotAdmin) {
                    await sock.sendMessage(chatId, { text: '*Bot must be admin to use this feature*', ...channelInfo }, { quoted: message });
                    return;
                }

                await antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin);
                break;
          case userMessage.startsWith('.unavailable'):
    const unavailableCmd = require('./commands/unavailable');
    await unavailableCmd.execute(sock, chatId, message, userMessage.split(' ').slice(1));
    break;
            case userMessage.startsWith('.chatbot'):
    await chatbotCommand(sock, chatId, message);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.take') || userMessage.startsWith('.steal'):
                {
                    const isSteal = userMessage.startsWith('.steal');
                    const sliceLen = isSteal ? 6 : 5;
                    const takeArgs = rawText.slice(sliceLen).trim().split(' ');
                    await takeCommand(sock, chatId, message, takeArgs);
                }
                break;
            case userMessage === '.flirt':
                await flirtCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.character'):
                await characterCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.waste'):
                await wastedCommand(sock, chatId, message);
                break;
            case userMessage === '.ship':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message });
                    return;
                }
                await shipCommand(sock, chatId, message);
                break;
            case userMessage === '.groupinfo' || userMessage === '.infogp' || userMessage === '.infogrupo':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message });
                    return;
                }
                await groupInfoCommand(sock, chatId, message);
                break;
            case userMessage === '.resetlink' || userMessage === '.revoke' || userMessage === '.anularlink':
    if (!isGroup) {
        await sock.sendMessage(chatId, { text: '*❌ This command can only be used in groups!*', ...channelInfo }, { quoted: message });
        return;
    }
    await resetlinkCommand(sock, chatId, senderId, message);
    break;
            case userMessage === '.staff' || userMessage === '.admins' || userMessage === '.listadmin':
                if (!isGroup) {
                    await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message });
                    return;
                }
                await staffCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.tourl') || userMessage.startsWith('.url'):
                await urlCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.emojimix') || userMessage.startsWith('.emix'):
                await emojimixCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.tg') || userMessage.startsWith('.stickertelegram') || userMessage.startsWith('.tgsticker') || userMessage.startsWith('.telesticker'):
                await stickerTelegramCommand(sock, chatId, message);
                break;

            case '.vv':
    await viewOnceCommand(sock, chatId, message);
    break;
            case userMessage === '.clearsession' || userMessage === '.clearsesi':
                await clearSessionCommand(sock, chatId, message);
                break;
          
            case userMessage.startsWith('.autostatus'):
                const autoStatusArgs = userMessage.split(' ').slice(1);
                await autoStatusCommand(sock, chatId, message, autoStatusArgs);
                break;
            case userMessage.startsWith('.simp'):
                await simpCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.metallic'):
                await textmakerCommand(sock, chatId, message, userMessage, 'metallic');
                break;
            case userMessage.startsWith('.ice'):
                await textmakerCommand(sock, chatId, message, userMessage, 'ice');
                break;
            case userMessage.startsWith('.snow'):
                await textmakerCommand(sock, chatId, message, userMessage, 'snow');
                break;
            case userMessage.startsWith('.impressive'):
                await textmakerCommand(sock, chatId, message, userMessage, 'impressive');
                break;
            case userMessage.startsWith('.matrix'):
                await textmakerCommand(sock, chatId, message, userMessage, 'matrix');
                break;
            case userMessage.startsWith('.light'):
                await textmakerCommand(sock, chatId, message, userMessage, 'light');
                break;
            case userMessage.startsWith('.neon'):
                await textmakerCommand(sock, chatId, message, userMessage, 'neon');
                break;
            case userMessage.startsWith('.devil'):
                await textmakerCommand(sock, chatId, message, userMessage, 'devil');
                break;
            case userMessage.startsWith('.purple'):
                await textmakerCommand(sock, chatId, message, userMessage, 'purple');
                break;
            case userMessage.startsWith('.thunder'):
                await textmakerCommand(sock, chatId, message, userMessage, 'thunder');
                break;
            case userMessage.startsWith('.leaves'):
                await textmakerCommand(sock, chatId, message, userMessage, 'leaves');
                break;
            case userMessage.startsWith('.1917'):
                await textmakerCommand(sock, chatId, message, userMessage, '1917');
                break;
            case userMessage.startsWith('.arena'):
                await textmakerCommand(sock, chatId, message, userMessage, 'arena');
                break;
            case userMessage.startsWith('.hacker'):
                await textmakerCommand(sock, chatId, message, userMessage, 'hacker');
                break;
            case userMessage.startsWith('.sand'):
                await textmakerCommand(sock, chatId, message, userMessage, 'sand');
                break;
            case userMessage.startsWith('.blackpink'):
                await textmakerCommand(sock, chatId, message, userMessage, 'blackpink');
                break;
            case userMessage.startsWith('.glitch'):
                await textmakerCommand(sock, chatId, message, userMessage, 'glitch');
                break;
            case userMessage.startsWith('.fire'):
                await textmakerCommand(sock, chatId, message, userMessage, 'fire');
                break;
            case userMessage.startsWith('.antidelete'):
    log('🔍 Antidelete command detected');
    const antideleteArgs = userMessage.slice(11).trim().split(' ');
    log('📦 Args:', antideleteArgs);
    try {
        await handleAntideleteCommand(sock, chatId, message, antideleteArgs);
        log('✅ Antidelete command executed');
    } catch (error) {
        log('❌ Antidelete error:', error);
    }
    commandExecuted = true;
    break;
            case userMessage === '.surrender':
                await handleTicTacToeMove(sock, chatId, senderId, 'surrender');
                break;
            case userMessage === '.cleartmp':
                await clearTmpCommand(sock, chatId, message);
                break;
            case userMessage === '.setpp':
                await setProfilePicture(sock, chatId, message);
                break;
            case userMessage.startsWith('.setgdesc'):
                {
                    const text = rawText.slice(9).trim();
                    await setGroupDescription(sock, chatId, senderId, text, message);
                }
                break;
            case userMessage.startsWith('.setgname'):
                {
                    const text = rawText.slice(9).trim();
                    await setGroupName(sock, chatId, senderId, text, message);
                }
                break;
            case userMessage.startsWith('.setgpp'):
                await setGroupPhoto(sock, chatId, senderId, message);
                break;
            case userMessage.startsWith('.instagram') || userMessage.startsWith('.insta') || (userMessage === '.ig' || userMessage.startsWith('.ig ')):
                await instagramCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.igsc'):
                await igsCommand(sock, chatId, message, true);
                break;
            case userMessage.startsWith('.igs'):
                await igsCommand(sock, chatId, message, false);
                break;
            case userMessage.startsWith('.fb') || userMessage.startsWith('.facebook'):
                await facebookCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.music'):
                await playCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.spotify'):
                await spotifyCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.play') || userMessage.startsWith('.mp3') || userMessage.startsWith('.ytmp3') || userMessage.startsWith('.song'):
                await songCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.video') || userMessage.startsWith('.ytmp4'):
                await videoCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.tiktok') || userMessage.startsWith('.tt'):
                await tiktokCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.gemini'):
                await geminiCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.translate') || userMessage.startsWith('.trt'):
                const commandLength = userMessage.startsWith('.translate') ? 10 : 4;
                await handleTranslateCommand(sock, chatId, message, userMessage.slice(commandLength));
                return;
            case userMessage.startsWith('.ss') || userMessage.startsWith('.ssweb') || userMessage.startsWith('.screenshot'):
                const ssCommandLength = userMessage.startsWith('.screenshot') ? 11 : (userMessage.startsWith('.ssweb') ? 6 : 3);
                await handleSsCommand(sock, chatId, message, userMessage.slice(ssCommandLength).trim());
                break;
            case userMessage.startsWith('.areact') || userMessage.startsWith('.autoreact') || userMessage.startsWith('.autoreaction'):
                await handleAreactCommand(sock, chatId, message, isOwnerOrSudoCheck);
                break;
            case userMessage.startsWith('.sudo'):
                await sudoCommand(sock, chatId, message);
                break;
            case userMessage === '.goodnight' || userMessage === '.lovenight' || userMessage === '.gn':
                await goodnightCommand(sock, chatId, message);
                break;
            case userMessage === '.poet' || userMessage === '.poetry':
                await poetCommand(sock, chatId, message);
                break;
            case userMessage === '.roseday':
                await rosedayCommand(sock, chatId, message);
                break;
            case userMessage.startsWith('.generate'): await generateCommand(sock, chatId, message);
                break;
            case userMessage === '.jid': await groupJidCommand(sock, chatId, message);
                break;
            case isAutotypingAlias:
                {
                    const autotypingRawArgs = rawText.replace(/^[^\s]+\s*/i, '').trim();
                    const autotypingSplit = autotypingRawArgs ? autotypingRawArgs.split(/\s+/) : [];
                    await autotypingCommand(sock, chatId, message, autotypingSplit, autotypingSplit);
                }
                commandExecuted = true;
                break;
            case isAutorecordAlias:
                {
                    const autorecordRawArgs = rawText.replace(/^[^\s]+\s*/i, '').trim();
                    const autorecordSplit = autorecordRawArgs ? autorecordRawArgs.split(/\s+/) : [];
                    await autorecordCommand(sock, chatId, message, autorecordSplit, autorecordSplit);
                }
                commandExecuted = true;
                break;
            case userMessage.startsWith('.heart'):
                await handleHeart(sock, chatId, message);
                break;
            case userMessage.startsWith('.horny'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['horny', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.circle'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['circle', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.lgbt'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['lgbt', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.lolice'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['lolice', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.simpcard'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['simpcard', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.tonikawa'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['tonikawa', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.its-so-stupid'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['its-so-stupid', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.namecard'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['namecard', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;

            case userMessage.startsWith('.oogway2'):
            case userMessage.startsWith('.oogway'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const sub = userMessage.startsWith('.oogway2') ? 'oogway2' : 'oogway';
                    const args = [sub, ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.tweet'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['tweet', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.ytcomment'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = ['youtube-comment', ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.comrade'):
            case userMessage.startsWith('.gay'):
            case userMessage.startsWith('.glass'):
            case userMessage.startsWith('.jail'):
            case userMessage.startsWith('.passed'):
            case userMessage.startsWith('.triggered'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const sub = userMessage.slice(1).split(/\s+/)[0];
                    const args = [sub, ...parts.slice(1)];
                    await miscCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.animu'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    const args = parts.slice(1);
                    await animeCommand(sock, chatId, message, args);
                }
                break;
            case userMessage.startsWith('.nom'):
            case userMessage.startsWith('.poke'):
            case userMessage.startsWith('.cry'):
            case userMessage.startsWith('.kiss'):
            case userMessage.startsWith('.pat'):
            case userMessage.startsWith('.hug'):
            case userMessage.startsWith('.wink'):
            case userMessage.startsWith('.facepalm'):
            case userMessage.startsWith('.face-palm'):
            case userMessage.startsWith('.animuquote'):
            case userMessage.startsWith('.quote'):
            case userMessage.startsWith('.loli'):
                {
                    const parts = userMessage.trim().split(/\s+/);
                    let sub = parts[0].slice(1);
                    if (sub === 'facepalm') sub = 'face-palm';
                    if (sub === 'quote' || sub === 'animuquote') sub = 'quote';
                    await animeCommand(sock, chatId, message, [sub]);
                }
                break;
            case userMessage === '.crop':
                await stickercropCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage.startsWith('.pies'):
                {
                    const parts = rawText.trim().split(/\s+/);
                    const args = parts.slice(1);
                    await piesCommand(sock, chatId, message, args);
                    commandExecuted = true;
                }
                break;
            case userMessage === '.china':
                await piesAlias(sock, chatId, message, 'china');
                commandExecuted = true;
                break;
            case userMessage === '.indonesia':
                await piesAlias(sock, chatId, message, 'indonesia');
                commandExecuted = true;
                break;
            case userMessage === '.japan':
                await piesAlias(sock, chatId, message, 'japan');
                commandExecuted = true;
                break;
            case userMessage === '.korea':
                await piesAlias(sock, chatId, message, 'korea');
                commandExecuted = true;
                break;
            case userMessage === '.hijab':
                await piesAlias(sock, chatId, message, 'hijab');
                commandExecuted = true;
                break;
            case userMessage.startsWith('.update'):
                {
                    const parts = rawText.trim().split(/\s+/);
                    const zipArg = parts[1] && parts[1].startsWith('http') ? parts[1] : '';
                    await updateCommand(sock, chatId, message, zipArg);
                }
                commandExecuted = true;
                break;
            case userMessage.startsWith('.removebg'):
    await removebgCommand.exec(sock, message, userMessage.split(' ').slice(1));
    commandExecuted = true;
    break;
            case userMessage.startsWith('.remini') || userMessage.startsWith('.enhance') || userMessage.startsWith('.upscale'):
                await reminiCommand(sock, chatId, message, userMessage.split(' ').slice(1));
                break;
            case userMessage.startsWith('.totalusers'):
    await totalUsersCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage.startsWith('.userinfo'):
    await userInfoCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage.startsWith('.gpt'):
    await gptCommand(sock, chatId, message);
    commandExecuted = true;
    break;
            case userMessage.startsWith('.aivideo'):
    await aivideoCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage.startsWith('.code'):
    await codeCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage.startsWith('.summarise'):
    await summariseCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage === '.subscribe':
    await subscribeCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage.startsWith('.setpremium'):
    await setpremiumCommand(sock, chatId, message);
    commandExecuted = true;
    break;
case userMessage.startsWith('.rmpremium'):
    await rmpremiumCommand(sock, chatId, message);
    commandExecuted = true;
    break;
case userMessage === '.listpremium':
    await listpremiumCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        case userMessage === '.language':
case userMessage.startsWith('.language '):
    await languageCommand(sock, chatId, message);
    break;
case userMessage.startsWith('.checkplan'):
    await checkplanCommand(sock, chatId, message);
    commandExecuted = true;
    break;
        
                default:
    if (userMessage && chatId !== 'status@broadcast') {
        await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
    }
    if (isGroup) {
        await handleTagDetection(sock, chatId, message, senderId);
        await handleMentionDetection(sock, chatId, message);
    }
    commandExecuted = false;
    break;
}

        log('📤 SWITCH END. commandExecuted:', commandExecuted);

        if (commandExecuted !== false) {
            log('✅ Command executed, showing typing/recording indicator');
            await showTypingAfterCommand(sock, chatId, message);
            await showRecordingAfterCommand(sock, chatId, message);
        }

        if (userMessage.startsWith('.')) {
            await addCommandReaction(sock, message);
        }
    } catch (error) {
        log('*❌ Error in message handler:*', error.message);
        if (chatId) {
            await sock.sendMessage(chatId, {
                text: '*❌ Failed to process command!*',
                ...channelInfo
            });
        }
    }
}

async function groupJidCommand(sock, chatId, message) {
    const groupJid = message.key.remoteJid;

    if (!groupJid.endsWith('@g.us')) {
        return await sock.sendMessage(chatId, {
            text: "*❌ This command can only be used in a group.*"
        });
    }

    await sock.sendMessage(chatId, {
        text: `*✅ Group JID: ${groupJid}*`
    }, {
        quoted: message
    });
}

async function handleGroupParticipantUpdate(sock, update) {
    try {
        const { id, participants, action, author } = update;

        if (!id.endsWith('@g.us')) return;

        let isPublic = true;
        try {
            const modeData = JSON.parse(fs.readFileSync('./data/messageCount.json'));
            if (typeof modeData.isPublic === 'boolean') isPublic = modeData.isPublic;
        } catch (e) {}

        if (action === 'promote') {
            if (!isPublic) return;
            await handlePromotionEvent(sock, id, participants, author);
            return;
        }

        if (action === 'demote') {
            if (!isPublic) return;
            await handleDemotionEvent(sock, id, participants, author);
            return;
        }

        if (action === 'add') {
            await handleJoinEvent(sock, id, participants);
        }

        if (action === 'remove') {
            await handleLeaveEvent(sock, id, participants);
        }
    } catch (error) {
        log('Error in handleGroupParticipantUpdate:', error);
    }
}

module.exports = {
    handleMessages,
    handleGroupParticipantUpdate,
    handleStatus: async (sock, status) => {
        await handleStatusUpdate(sock, status);
    }
};
