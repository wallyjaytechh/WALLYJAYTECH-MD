// WALLYJAYTECH-MD BOT v1.0.0 — © 2025 WALLYJAYTECH-MD (wallyjaytechh)
const log = (...a) => process.stderr.write(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n');
const fs = require('fs');
const path = require('path');

const customTemp = path.join(process.cwd(), 'temp');
if (!fs.existsSync(customTemp)) fs.mkdirSync(customTemp, { recursive: true });
process.env.TMPDIR = process.env.TEMP = process.env.TMP = customTemp;

const DATA_DIR = path.join(__dirname, 'data');
const MESSAGE_COUNT_FILE = path.join(DATA_DIR, 'messageCount.json');
const BANNED_FILE = path.join(DATA_DIR, 'banned.json');

(() => {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    for (const [filePath, content] of [
        [MESSAGE_COUNT_FILE, { isPublic: true, slots: {} }],
        [BANNED_FILE, []],
    ]) {
        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, JSON.stringify(content, null, 2));
            log(`📁 Auto-created: ${path.basename(filePath)}`);
        }
    }
})();

setInterval(() => {
    fs.readdir(customTemp, (err, files) => {
        if (err) return;
        for (const f of files) {
            const fp = path.join(customTemp, f);
            fs.stat(fp, (e, st) => { if (!e && Date.now() - st.mtimeMs > 10800000) fs.unlink(fp, () => {}); });
        }
    });
    log('🧹 Temp folder auto-cleaned');
}, 10800000);

const { trackMessage, trackCommand } = require('./telemetry');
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
const { autoreadCommand, isAutoreadEnabled, handleAutoread, syncAutoreadNow } = require('./commands/autoread');
const { getAutoreadText } = require('./language/autoread_lang');
const langManager = require('./language/manager');

const tryReq = (m) => { try { return require(m); } catch { return null; } };
const autotypingLangMod = tryReq('./language/autotyping_lang');
const autorecordLangMod = tryReq('./language/autorecord_lang');
const autorecordtypeLangMod = tryReq('./language/autorecordtype_lang');
const autostatusLangMod = tryReq('./language/autostatus_lang');
const autoreactLangMod = tryReq('./language/autoreact_lang');
const mentionLangMod = tryReq('./language/mention_lang');

const normTok = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const compactTok = (t) => normTok(t).replace(/[\s_-]+/g, '');

function digitsFromJid(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

const sentBotMsgIds = new Set();

function recordSentBotMessageId(msgId) {
    if (!msgId) return;
    sentBotMsgIds.add(msgId);
    if (sentBotMsgIds.size > 500) {
        const first = sentBotMsgIds.values().next().value;
        sentBotMsgIds.delete(first);
    }
}

function attachOutgoingMessageTelemetry(sock) {
    if (!sock || typeof sock.sendMessage !== 'function' || sock.__telemetryWrapped) return;
    sock.__telemetryWrapped = true;
    const origSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options) => {
        const res = await origSendMessage(jid, content, options);
        recordSentBotMessageId(res?.key?.id);
        if (
            content &&
            typeof content === 'object' &&
            !content.react &&
            !content.delete &&
            !content.edit &&
            !content.protocolMessage
        ) {
            trackMessage(sock?.slotMeta || null);
        }
        return res;
    };
}

async function resolveCanonicalSenderJid(sock, message, chatId) {
    const rawJid = message?.key?.participant || message?.key?.remoteJid || chatId || '';
    const candidates = [
        message?.key?.participantAlt,
        message?.key?.remoteJidAlt,
        message?.participantAlt,
        rawJid,
    ].filter(Boolean);

    for (const c of candidates) {
        const s = String(c);
        if (s.endsWith('@s.whatsapp.net')) {
            const d = digitsFromJid(s);
            if (d.length >= 7) return `${d}@s.whatsapp.net`;
        }
    }

    if (String(rawJid).endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
        try {
            const pn = await sock.signalRepository.lidMapping.getPNForLID(rawJid);
            const d = digitsFromJid(pn);
            if (d.length >= 7) return `${d}@s.whatsapp.net`;
        } catch {}
    }

    try {
        const decoded = sock?.decodeJid?.(rawJid);
        if (decoded && String(decoded).endsWith('@s.whatsapp.net')) return decoded;
    } catch {}

    return rawJid;
}

function resolveActiveLangCode(senderId) {
    const d = digitsFromJid(senderId);
    const raw =
        langManager?.getUserLanguage?.(d) ||
        langManager?.getLastSelectedLanguage?.(d) ||
        settings?.botLanguage ||
        'en';
    const cleaned = String(raw || 'en').toLowerCase().trim();
    const map = { english: 'en', yoruba: 'yo', pidgin: 'pcm', nigerianpidgin: 'pcm' };
    return map[cleaned] || cleaned || 'en';
}

function isAutoreadCommandForActiveLang(rawFirstToken, senderId) {
    const n = normTok(rawFirstToken);
    if (!n) return false;
    const lang = resolveActiveLangCode(senderId);
    const exp = getAutoreadText(lang, 'cmdName');
    return Boolean(exp && normTok(exp) === n) || (n === 'autoread' && (lang === 'en' || lang === 'pcm'));
}

function isLangScopedCmd(rawFirstToken, senderId, baseName, langMod) {
    const n = normTok(rawFirstToken);
    if (!n) return false;
    const lang = resolveActiveLangCode(senderId);
    const exp =
        langMod?.getAutotypingText?.(lang, 'cmdName') ||
        langMod?.getAutorecordText?.(lang, 'cmdName') ||
        langMod?.getAutorecordtypeText?.(lang, 'cmdName') ||
        langMod?.getAutostatusText?.(lang, 'cmdName') ||
        langMod?.getAutoreactText?.(lang, 'cmdName') ||
        langMod?.getMentionText?.(lang, 'cmdName');
    return Boolean(exp && normTok(exp) === n) || (n === baseName && (lang === 'en' || lang === 'pcm'));
}

const isAutotypingCommandForActiveLang = (t, s) => isLangScopedCmd(t, s, 'autotyping', autotypingLangMod);
const isAutorecordCommandForActiveLang = (t, s) => isLangScopedCmd(t, s, 'autorecord', autorecordLangMod);
const isAutorecordtypeCommandForActiveLang = (t, s) => isLangScopedCmd(t, s, 'autorecordtype', autorecordtypeLangMod);
const isAutostatusCommandForActiveLang = (t, s) => isLangScopedCmd(t, s, 'autostatus', autostatusLangMod);
const isAutoreactCommandForActiveLang = (t, s) =>
    isLangScopedCmd(t, s, 'autoreact', autoreactLangMod) ||
    (normTok(t) === 'areact' && ['en', 'pcm'].includes(resolveActiveLangCode(s)));
const isMentionCommandForActiveLang = (t, s) => isLangScopedCmd(t, s, 'mention', mentionLangMod);

function isSetMentionCommandForActiveLang(rawFirstToken, senderId) {
    const n = normTok(rawFirstToken);
    if (!n) return false;
    const lang = resolveActiveLangCode(senderId);
    const exp = mentionLangMod?.getMentionText?.(lang, 'setCmdName');
    return Boolean(exp && normTok(exp) === n) || (n === 'setmention' && ['en', 'pcm'].includes(lang));
}

const { unlimitedChipsCommand, buyChipsCommand, addChipsCommand, checkBalanceCommand, resetChipsCommand, viewTransactionsCommand } = require('./commands/chipsystem');
const { coinflipCommand, coinstatsCommand, coindailyCommand, coinleaderboardCommand, coinhelpCommand } = require('./commands/coinflip');
const { saveStatusCommand } = require('./commands/simplestatus');
const { setBotNameCommand, setBotOwnerCommand, setOwnerNumberCommand, setYTChannelCommand, setPackNameCommand, setAuthorCommand, setTimezoneCommand, configHelpCommand } = require('./commands/wallyjaytech');
const { checkUpdateCommand, updateInfoCommand, autoCheckUpdates } = require('./commands/checkupdate');
const getppCommand = require('./commands/getpp');
const { leaveCommand } = require('./commands/leave');
const blockCommand = require('./commands/block');
const unblockCommand = require('./commands/unblock');
const { pollCommand, voteCommand } = require('./commands/poll');
const { joinCommand } = require('./commands/join');
const { antiforeignCommand, handleAntiforeign } = require('./commands/antiforeign');
const { autorecordtypeCommand, isAutorecordtypeEnabled, handleAutorecordtypeForMessage, handleAutorecordtypeForCommand, showRecordTypeAfterCommand, showAutorecordtypeAfterCommand, syncAutorecordtypeNow } = require('./commands/autorecordtype');
const { autorecordCommand, isAutorecordEnabled, handleAutorecordForMessage, handleAutorecordForCommand, showRecordingAfterCommand, stopAllInfiniteRecordings, syncAutorecordNow } = require('./commands/autorecord');
const { autotypingCommand, isAutotypingEnabled, handleAutotypingForMessage, handleAutotypingForCommand, showTypingAfterCommand, stopAllInfiniteTyping, syncAutotypingNow } = require('./commands/autotyping');
const { autoStatusCommand, handleStatusUpdate, handleBulkStatusUpdate, syncAutostatusNow } = require('./commands/autostatus');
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
const mentionMod = require('./commands/mention');
const { handleMentionDetection, mentionToggleCommand, setMentionCommand } = mentionMod;
const syncMentionNow = mentionMod.syncMentionFromSupabaseIfAvailable || mentionMod.syncMentionNow || null;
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
const tiktokCommand = require('./commands/tiktok');
const songCommand = require('./commands/song');
const geminiCommand = require('./commands/gemini');
const urlCommand = require('./commands/url');
const { handleTranslateCommand } = require('./commands/translate');
const { handleSsCommand } = require('./commands/ss');
const { addCommandReaction, handleAreactCommand, handleAutoreact, syncAutoReactNow } = require('./lib/reactions');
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
const lightweightStore = require('./lib/lightweight_store');

const FULLMENU_ALIASES_BY_LANG = {
    en: ['fullmenu'],
    pcm: ['fullmenu'],
    de: ['vollmenu', 'vollmenü'],
    es: ['menucompleto', 'menúcompleto'],
    ig: ['ndepụtazuruezu', 'ndeputazuruezu'],
    yo: ['àtòjọkíkún', 'atojokikun'],
    ar: ['القائمةالكاملة'],
    zh: ['完整菜单'],
    hi: ['पूरामेनू', 'पूराममेनू'],
    fr: ['menucomplet'],
    ru: ['полноеменю'],
    ur: ['مکملمینو'],
    bn: ['সম্পূর্ণমেনু'],
    pt: ['menucompleto'],
    it: ['menucompleto'],
    id: ['menulengkap'],
    ja: ['フルメニュー'],
    sw: ['menyukamili'],
    tr: ['tammenu', 'tammenü'],
    ko: ['전체메뉴'],
    vi: ['thựcđơnđầyđủ', 'thucdondaydu'],
    ta: ['முழுபட்டியல்'],
};

const MENU_ALIASES_BY_LANG = {
    en: ['menu'],
    pcm: ['menu'],
    de: ['menu', 'menü'],
    es: ['menu', 'menú'],
    ig: ['ndepụta', 'ndeputa'],
    yo: ['àtòjọ', 'atojo'],
    ar: ['القائمة'],
    zh: ['菜单'],
    hi: ['मेनू'],
    fr: ['menu'],
    ru: ['меню'],
    ur: ['مینু'],
    bn: ['মেনু'],
    pt: ['menu'],
    it: ['menu', 'menù'],
    id: ['menu'],
    ja: ['メニュー'],
    sw: ['menu'],
    tr: ['menu', 'menü'],
    ko: ['메뉴'],
    vi: ['thựcđơn', 'thucdon'],
    ta: ['பட்டியல்'],
};

const commandAliases = {
    code: ['code', 'código', 'codice', 'код', 'كود', '代码', '코드', 'コード', 'कोड', 'کوڈ', 'কোড', 'koodu', 'kóòdù', 'kode', 'kod', 'mã', 'குறியீடு'],
    menu: ['menu', 'menü', 'menú', 'ndepụta', 'àtòjọ', 'القائمة', '菜单', 'मेनू', 'menú', 'меню', 'مینু', 'মেনু', 'menu', 'menù', 'menu', 'メニュー', 'menu', 'menü', '메뉴', 'thựcđơn', 'பட்டியல்'],
    fullmenu: [
        'fullmenu',
        'vollmenu',
        'menucompleto',
        'ndepụtazuruezu',
        'àtòjọkíkún',
        'القائمةالكاملة',
        '完整菜单',
        'पूरामेनू',
        'menucomplet',
        'полноеменю',
        'مکملمینو',
        'সম্পূর্ণমেনু',
        'menulengkap',
        'フルメニュー',
        'menyukamili',
        'tammenu',
        '전체메뉴',
        'thựcđơnđầyđủ',
        'முழுபட்டியல்',
    ],
    language: ['language', 'sprache', 'harshe', 'asụsụ', 'èdè', 'langue', 'اللغة', '语言', 'भाषा', 'idioma', 'язык', 'زبان', 'ভাষা', 'langue', 'lingua', 'bahasa', '言語', 'lugha', 'dil', '언어', 'ngônngữ', 'மொழி'],
    autoread: ['autoread', 'karantawa', 'kíkà', 'ọgụgụ', 'lectureauto', 'autolesen', 'قراءة_تلقائية', '自动已读', 'ऑटोरीड', 'autolectura', 'leituraauto', 'авточтение', 'آٹو_ریڈ', 'অটোরিড', 'letturaauto', 'bacaotomatis', '自動既読', 'somootomatiki', 'otooku', '자동읽기', 'tựđộngđọc', 'தானியங்கிவாசி'],
    autotyping: ['autotyping', 'rubutawa', 'kíkọ̀', 'ideihea', 'frappeauto', 'autotippen', 'كتابة_تلقائية', '自动输入', 'ऑटोटाइपिंग', 'autoescritura', 'digitacaoauto', 'автопечать', 'آٹو_ٹائپنگ', 'অটোটাইপিং', 'digitazioneauto', 'mengetikotomatis', '自動入力', 'kuandikaotomatiki', 'otoyazma', '자동입력', 'tựđộnggõ', 'தானியங்கிதட்டச்சு'],
    autorecord: ['autorecord', 'rikodin_murya', 'gbàsílé_ohùn', 'ndekọ_olu', 'enregauto', 'autoaufnahme', 'تسجيل_تلقائي', '自动录音', 'ऑटोरिकॉर्ड', 'autograbacion', 'gravacaoauto', 'автозапись', 'آٹو_ریکارڈ', 'অটোরেকর্ড', 'regauto', 'rekam_otomatis', '自動録音', 'rekodi_otomatiki', 'otokaydet', '자동녹음', 'tựđộngghi', 'தானியங்கிபதிவு'],
    autorecordtype: ['autorecordtype', 'rikodi_rubutu', 'gbọ̀nsọ_kọ̀ọ̀rọ̀', 'ndekọ_ideihea', 'enregfrappeauto', 'autoaufnahmetippen', 'تسجيل_كتابة_تلقائي', '自动录音输入', 'ऑटोरिकॉर्डटाइप', 'autograbarescribir', 'autogravardigitar', 'автозаписьпечать', 'آٹو_ریکارڈ_ٹائپنگ', 'অটোরেকর্ডটাইপ', 'autoregistradigita', 'rekamketikotomatis', '自動録音入力', 'rekodiandikaoto', 'otokayityazma', '자동녹음입력', 'tựđộngghiâmõ', 'தானியங்கிபதிவுதட்டச்சு'],
    autostatus: ['autostatus', 'matakin_kai', 'ìṣàfihàn', 'ọ̀kwa_ọnọdụ', 'statutauto', 'حالة_تلقائية', '自动状态', 'ऑटोस्टेटस', 'estadoauto', 'statusauto', 'автостатус', 'آٹو_اسٹیٹس', 'অটোস্ট্যাটাস', 'statoauto', 'statusotomatis', '自動ステータス', 'haliotomatiki', 'otodurum', '자동상태', 'tựđộngtin', 'தானியங்கிநிலை'],
    autoreact: ['areact', 'autoreact', 'amayar_martani', 'fèsì_àkójọ', 'nzaghachi_akpaaka', 'autoreaction', 'autoreaktion', 'تفاعل_تلقائي', '自动回应', 'ऑटोरिएक्ट', 'autoreaccion', 'autoreacao', 'автореакция', 'آٹو_ری_ایکشن', 'অটোপ্রতিক্রিয়া', 'autoreazione', 'reaksiotomatis', '自動リアクション', 'itikiaoto', 'ototepki', '자동반응', 'tựđộngthảcảm', 'தானியங்கிஎதிர்வினை'],
    mention: ['mention', 'ambato', 'ìdárúkọ', 'nkọwapụta', 'mentionner', 'erwähnung', 'إشارة', '提及', 'उल्लेख', 'mención', 'menção', 'упоминание', 'مینشن', 'মেনশন', 'menzione', 'penyebutan', 'メンション', 'kutaja', 'bahsetme', '멘션', 'nhắcđến', 'குறிப்பிடு'],
    setmention: ['setmention', 'saita_ambato', 'tò_ìdárúkọ', 'tọọ_nkọwapụta', 'تعيين_إشارة', '设置提及', 'सेट_उल्लेख'],
};

function isAliasAllowedForActiveLang(canonicalCommand, n, senderId) {
    const lang = resolveActiveLangCode(senderId);
    const compactN = compactTok(n);

    if (canonicalCommand === 'fullmenu') {
        const allowed = FULLMENU_ALIASES_BY_LANG[lang] || FULLMENU_ALIASES_BY_LANG.en;
        return allowed.some((a) => compactTok(a) === compactN) || (compactN === 'fullmenu' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'menu') {
        const allowed = MENU_ALIASES_BY_LANG[lang] || MENU_ALIASES_BY_LANG.en;
        return allowed.some((a) => compactTok(a) === compactN) || (compactN === 'menu' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autoread') {
        const exp = normTok(getAutoreadText(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'autoread' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autotyping') {
        const exp = normTok(autotypingLangMod?.getAutotypingText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'autotyping' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autorecord') {
        const exp = normTok(autorecordLangMod?.getAutorecordText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'autorecord' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autorecordtype') {
        const exp = normTok(autorecordtypeLangMod?.getAutorecordtypeText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'autorecordtype' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autostatus') {
        const exp = normTok(autostatusLangMod?.getAutostatusText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'autostatus' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'autoreact') {
        const exp = normTok(autoreactLangMod?.getAutoreactText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || ((n === 'autoreact' || n === 'areact') && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'mention') {
        const exp = normTok(mentionLangMod?.getMentionText?.(lang, 'cmdName'));
        return Boolean(exp && n === exp) || (n === 'mention' && (lang === 'en' || lang === 'pcm'));
    }
    if (canonicalCommand === 'setmention') {
        const exp = normTok(mentionLangMod?.getMentionText?.(lang, 'setCmdName'));
        return Boolean(exp && n === exp) || (n === 'setmention' && (lang === 'en' || lang === 'pcm'));
    }
    return true;
}

function resolveCommand(input, senderId = null) {
    const raw = String(input || '').trim();
    if (!raw || raw.startsWith('.')) return '';
    const cmd = normTok(raw);
    const compactCmd = compactTok(cmd);
    for (const [command, aliases] of Object.entries(commandAliases)) {
        if (aliases.some((a) => normTok(a) === cmd || compactTok(a) === compactCmd)) {
            if (senderId && !isAliasAllowedForActiveLang(command, cmd, senderId)) return '';
            return command;
        }
    }
    return cmd;
}

function resolveMultiWordCommand(rawText, senderId = null) {
    const cleaned = String(rawText || '').trim();
    if (!cleaned || cleaned.startsWith('.')) return null;

    const lang = resolveActiveLangCode(senderId);
    const parts = cleaned.split(/\s+/);
    const firstCompact = compactTok(parts[0] || '');
    const firstTwoCompact = compactTok(parts.slice(0, 2).join(''));

    const fullmenuAliases = (FULLMENU_ALIASES_BY_LANG[lang] || FULLMENU_ALIASES_BY_LANG.en || []).map(compactTok);
    if (fullmenuAliases.includes(firstCompact)) {
        return { command: 'fullmenu', args: parts.slice(1).join(' ') };
    }
    if (parts.length >= 2 && fullmenuAliases.includes(firstTwoCompact)) {
        return { command: 'fullmenu', args: parts.slice(2).join(' ') };
    }

    const menuAliases = (MENU_ALIASES_BY_LANG[lang] || MENU_ALIASES_BY_LANG.en || []).map(compactTok);
    if (menuAliases.includes(firstCompact)) {
        return { command: 'menu', args: parts.slice(1).join(' ') };
    }

    return null;
}

async function syncRemoteControlsFromPush(reason = 'WJT_SYNC', sock = null, userId = null) {
    const tag = String(reason || '').replace(/^WJT_SYNC:?/i, '').trim().toLowerCase();
    const tasks = [];

    if (!tag || tag === 'language_change' || tag === 'bot_controls_language') {
        if (typeof langManager?.syncFromRemoteNow === 'function') {
            tasks.push(langManager.syncFromRemoteNow(userId).catch(() => {}));
        }
    }

    const syncAllControls = !tag || tag === 'bot_controls';
    if (syncAllControls || tag === 'bot_controls_autoread') {
        if (typeof syncAutoreadNow === 'function') tasks.push(syncAutoreadNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_autoreact') {
        if (typeof syncAutoReactNow === 'function') tasks.push(syncAutoReactNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_autorecord') {
        if (typeof syncAutorecordNow === 'function') tasks.push(syncAutorecordNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_autorecordtype') {
        if (typeof syncAutorecordtypeNow === 'function') tasks.push(syncAutorecordtypeNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_autostatus') {
        if (typeof syncAutostatusNow === 'function') tasks.push(syncAutostatusNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_autotyping') {
        if (typeof syncAutotypingNow === 'function') tasks.push(syncAutotypingNow(sock).catch(() => {}));
    }
    if (syncAllControls || tag === 'bot_controls_mention') {
        if (typeof syncMentionNow === 'function') tasks.push(syncMentionNow(sock, true).catch(() => {}));
    }

    await Promise.allSettled(tasks);
}

global.packname = settings.packname;
global.author = settings.author;
global.channelLink = 'https://whatsapp.com/channel/0029Vb64CFeHFxP6SQN1VY0I';
global.ytch = settings.ytChannel || 'WALLY JAY TECH';
global.deploymentPlatform = process.env.RENDER ? 'Render' : process.env.CODESPACE_NAME ? 'Codespaces' : process.env.PANEL_APP ? 'Panel' : 'Local Machine';

function formatUptime(seconds) {
    const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60);
    const out = [];
    if (d) out.push(`${d}d`); if (h) out.push(`${h}h`); if (m) out.push(`${m}m`); if (s || !out.length) out.push(`${s}s`);
    return out.join(' ');
}

const channelInfo = {
    contextInfo: {
        forwardingScore: 1,
        isForwarded: true,
        forwardedNewsletterMessageInfo: { newsletterJid: '120363420618370733@newsletter', newsletterName: 'WALLYJAYTECH-MD BOTS', serverMessageId: -1 },
    },
};

function getSlotModeKey(sock) {
    const meta = sock?.slotMeta;
    if (meta?.tier && meta?.slotNumber) {
        return `${String(meta.tier).toLowerCase()}:${Number(meta.slotNumber)}`;
    }
    return 'default';
}

function readPublicFlag(sock = null) {
    try {
        const d = JSON.parse(fs.readFileSync(MESSAGE_COUNT_FILE, 'utf8'));
        const key = getSlotModeKey(sock);
        if (d.slots && typeof d.slots[key] === 'boolean') return d.slots[key];
        return typeof d.isPublic === 'boolean' ? d.isPublic : true;
    } catch {
        return true;
    }
}

function writePublicFlag(sock, nextIsPublic) {
    let d = { isPublic: true, slots: {} };
    try {
        if (fs.existsSync(MESSAGE_COUNT_FILE)) {
            d = JSON.parse(fs.readFileSync(MESSAGE_COUNT_FILE, 'utf8')) || d;
        }
    } catch {}
    if (!d.slots || typeof d.slots !== 'object') d.slots = {};
    const key = getSlotModeKey(sock);
    d.slots[key] = Boolean(nextIsPublic);
    d.isPublic = Boolean(nextIsPublic);
    if (sock) sock.public = Boolean(nextIsPublic);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(MESSAGE_COUNT_FILE, JSON.stringify(d, null, 2));
}

async function handleSingleMessage(sock, message, type, printLog) {
    let chatId = message.key?.remoteJid;
    try {
        if (!message?.message) return;

        attachOutgoingMessageTelemetry(sock);
        const msgId = message.key?.id;
        if (
            (!msgId || !sentBotMsgIds.has(msgId)) &&
            !message.message?.protocolMessage &&
            !message.message?.reactionMessage
        ) {
            trackMessage(sock?.slotMeta || null);
        }

        const isGroup = chatId ? chatId.endsWith('@g.us') : false;
        const isStatus = chatId === 'status@broadcast';

        if (!isGroup && !isStatus && String(chatId || '').endsWith('@lid')) {
            if (message.key.remoteJidAlt && String(message.key.remoteJidAlt).endsWith('@s.whatsapp.net')) {
                chatId = message.key.remoteJidAlt;
            } else if (sock?.signalRepository?.lidMapping?.getPNForLID) {
                try {
                    const pn = await sock.signalRepository.lidMapping.getPNForLID(chatId);
                    const digits = digitsFromJid(pn);
                    if (digits.length >= 7) chatId = `${digits}@s.whatsapp.net`;
                } catch {}
            }
        }

        await handleAutoread(sock, message);
        storeMessage(sock, message);

        if (!isGroup && message.key.remoteJid?.endsWith('@lid')) {
            try {
                const realJid = message.key.participant || message.participant || message.verifiedBizAcc || null;
                if (realJid?.includes('@s.whatsapp.net')) { lightweightStore.contacts[message.key.remoteJid] = { id: realJid }; }
            } catch {}
        }

        await handleAutoreact(sock, message);
        if (!isGroup && !message.key.fromMe && (await handleAntiforeign(sock, chatId, message))) return;

        if (message.message?.protocolMessage) {
            await handleMessageRevocation(sock, message);
            if (message.message?.protocolMessage?.type === 0) return;
        }

        const senderId = await resolveCanonicalSenderJid(sock, message, chatId);
        const senderIsSudo = await isSudo(senderId);
        const senderIsOwnerOrSudo = await isOwnerOrSudo(senderId, sock, chatId);

        const isPublic = readPublicFlag(sock);
        if (sock) sock.public = isPublic;

        const senderDigits = digitsFromJid(senderId);
        const botDigits = digitsFromJid(sock?.user?.id || sock?.slotMeta?.botNumber || '');
        const ownerDigits = digitsFromJid(settings?.ownerNumber || '');

        const isOwnerOrSudoCheck =
            Boolean(message.key.fromMe) ||
            (senderDigits.length >= 7 &&
                (senderDigits === botDigits ||
                    (ownerDigits && senderDigits === ownerDigits) ||
                    Boolean(senderIsSudo) ||
                    Boolean(senderIsOwnerOrSudo)));

        if (message.message?.buttonsResponseMessage) {
            const btn = message.message.buttonsResponseMessage.selectedButtonId;
            if (btn === 'channel') { await sock.sendMessage(chatId, { text: '📢 *Join our Channel:*\nhttps://whatsapp.com/channel/0029Vb64CFeHFxP6SQN1VY0I' }, { quoted: message }); return; }
            if (btn === 'owner') { await ownerCommand(sock, chatId); return; }
            if (btn === 'support') { await sock.sendMessage(chatId, { text: '🔗 *Support*\n\nhttps://chat.whatsapp.com/KWr561NJbHGGrT8YCSRibi?mode=wwt' }, { quoted: message }); return; }
        }

        if (isPublic || isOwnerOrSudoCheck) {
            try { if (await handleMenuNumberReply(sock, message, chatId)) { return; } }
            catch (e) {}
        }

        const rawMessageText = (
            message.message?.conversation?.trim() ||
            message.message?.extendedTextMessage?.text?.trim() ||
            message.message?.imageMessage?.caption?.trim() ||
            message.message?.videoMessage?.caption?.trim() ||
            message.message?.buttonsResponseMessage?.selectedButtonId?.trim() ||
            ''
        );

        const curSettings = settings;
        const currentPrefix = curSettings.prefix || '.';
        const trimmedMessageText = rawMessageText.trim();
        const prefixesToReject = Array.from(
            new Set(['.', currentPrefix].filter((p) => typeof p === 'string' && p.length > 0))
        );
        const startsWithAnyPrefix = (text) => prefixesToReject.some((p) => text.startsWith(p));

        let isCommand = false, commandWithoutPrefix = '';
        if (!currentPrefix && trimmedMessageText) {
            isCommand = true;
            commandWithoutPrefix = trimmedMessageText;
        } else if (currentPrefix && trimmedMessageText.startsWith(currentPrefix)) {
            const afterFirst = trimmedMessageText.slice(currentPrefix.length).trimStart();
            if (afterFirst && !startsWithAnyPrefix(afterFirst)) {
                isCommand = true;
                commandWithoutPrefix = afterFirst;
            }
        } else if (trimmedMessageText.startsWith('.')) {
            const afterDot = trimmedMessageText.slice(1).trimStart();
            if (afterDot && !startsWithAnyPrefix(afterDot)) {
                isCommand = true;
                commandWithoutPrefix = afterDot;
            }
        }

        if (!isCommand) {
            if (chatId !== 'status@broadcast' && !message.key.fromMe) {
                const artActive = await handleAutorecordtypeForMessage(sock, chatId, rawMessageText, message);
                if (!artActive) {
                    await handleAutorecordForMessage(sock, chatId, rawMessageText, message);
                    await handleAutotypingForMessage(sock, chatId, rawMessageText, message);
                }
            }
            if (isGroup) {
                await handleTagDetection(sock, chatId, message, senderId);
            }
            if (chatId !== 'status@broadcast') {
                await handleMentionDetection(sock, chatId, message);
            }
            if (rawMessageText.trim()) {
                if (isGroup) await Antilink(message, sock);
                if (chatId !== 'status@broadcast' && (isPublic || isOwnerOrSudoCheck)) {
                    await handleChatbotResponse(sock, chatId, message, rawMessageText.toLowerCase(), senderId);
                }
            }
            return;
        }

        const rawText = commandWithoutPrefix;
        const multiWordMatch = resolveMultiWordCommand(rawText, senderId);
        const rawFirstToken = normTok(rawText.trim().split(/\s+/)[0] || '');

        const isAutoreadAlias = !multiWordMatch && isAutoreadCommandForActiveLang(rawFirstToken, senderId);
        const isAutotypingAlias = !multiWordMatch && isAutotypingCommandForActiveLang(rawFirstToken, senderId);
        const isAutorecordAlias = !multiWordMatch && isAutorecordCommandForActiveLang(rawFirstToken, senderId);
        const isAutorecordtypeAlias = !multiWordMatch && isAutorecordtypeCommandForActiveLang(rawFirstToken, senderId);
        const isAutostatusAlias = !multiWordMatch && isAutostatusCommandForActiveLang(rawFirstToken, senderId);
        const isAutoreactAlias = !multiWordMatch && isAutoreactCommandForActiveLang(rawFirstToken, senderId);
        const isMentionAlias = !multiWordMatch && isMentionCommandForActiveLang(rawFirstToken, senderId);
        const isSetMentionAlias = !multiWordMatch && isSetMentionCommandForActiveLang(rawFirstToken, senderId);

        const resolvedCommand = multiWordMatch
            ? multiWordMatch.command
            : isAutoreadAlias
                ? 'autoread'
                : isAutotypingAlias
                    ? 'autotyping'
                    : isAutorecordAlias
                        ? 'autorecord'
                        : isAutorecordtypeAlias
                            ? 'autorecordtype'
                            : isAutostatusAlias
                                ? 'autostatus'
                                : isAutoreactAlias
                                    ? 'autoreact'
                                    : isSetMentionAlias
                                        ? 'setmention'
                                        : isMentionAlias
                                            ? 'mention'
                                            : resolveCommand(rawFirstToken, senderId);
        if (!resolvedCommand) return;

        const args = multiWordMatch ? multiWordMatch.args : rawText.replace(/^[^\s]*\s?/, '');
        const userMessage = '.' + resolvedCommand + (args ? ' ' + args : '');

        if (isBanned(senderId) && !userMessage.startsWith('.unban')) {
            if (Math.random() < 0.1) await sock.sendMessage(chatId, { text: '❌ You are banned from using the bot. Contact an admin to get unbanned.', ...channelInfo });
            return;
        }

        if (!message.key.fromMe) incrementMessageCount(chatId, senderId);
        if (isGroup) {
            if (userMessage) await handleBadwordDetection(sock, chatId, message, userMessage, senderId);
            await Antilink(message, sock);
        }

        if (!isGroup && !isOwnerOrSudoCheck) {
            try {
                const pmState = readPmBlockerState();
                if (pmState.enabled) {
                    await sock.sendMessage(chatId, { text: pmState.message || 'Private messages are blocked. Please contact the owner in groups only.' });
                    await new Promise((r) => setTimeout(r, 1500));
                    try { await sock.updateBlockStatus(chatId, 'block'); } catch {}
                    return;
                }
            } catch {}
        }

        // Only block non-owners when THIS bot slot is in Private mode
        if (!isPublic && !isOwnerOrSudoCheck) {
            return;
        }

        const matchesCmd = (list) =>
            list.some((c) => userMessage === c || userMessage.startsWith(c + ' '));

        const adminCommands = [
            '.mute', '.unmute', '.promote', '.demote', '.kick', '.tagall',
            '.tagnotadmin', '.hidetag', '.antilink', '.antitag', '.setgdesc',
            '.setgname', '.setgpp',
        ];
        const isAdminCommand = matchesCmd(adminCommands);

        const ownerCommands = [
            '.mode', '.autostatus', '.autostatusreact', '.ban', '.unban',
            '.antidelete', '.cleartmp', '.tempfile', '.setpp', '.clearsession',
            '.areact', '.autoreact', '.autoreaction', '.autotyping', '.autorecord',
            '.autorecordtype', '.autoread', '.pmblocker', '.mention', '.setmention',
            '.anticall', '.sudo', '.restart', '.update', '.setprefix',
            '.block', '.unblock', '.leave', '.join', '.antiforeign',
            '.unavailable', '.clear', '.setbotname', '.setbotowner',
            '.setownernumber', '.setytchannel', '.setpackname', '.setauthor',
            '.settimezone', '.setpremium', '.rmpremium', '.listpremium',
            '.addchips', '.unlimitedchips', '.resetchips',
        ];
        const isOwnerCommand = isSetMentionAlias || matchesCmd(ownerCommands);

        if (isOwnerCommand && !isOwnerOrSudoCheck) {
            await sendOwnerOnlyNotice(sock, chatId, message, resolvedCommand);
            return;
        }

        let isSenderAdmin = false, isBotAdmin = false;
        if (isGroup && isAdminCommand) {
            ({ isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId));
            if (!isBotAdmin) { await sock.sendMessage(chatId, { text: '*Please make the bot an admin to use admin commands.*', ...channelInfo }, { quoted: message }); return; }
            if (matchesCmd(['.mute', '.unmute', '.ban', '.unban', '.promote', '.demote']) && !isSenderAdmin && !isOwnerOrSudoCheck) {
                await sock.sendMessage(chatId, { text: 'Sorry, only group admins can use this command.', ...channelInfo }, { quoted: message });
                return;
            }
        }

        let commandExecuted = false;
        const quotedCtx = message.message?.extendedTextMessage?.contextInfo;
        const mentionedCtx = quotedCtx?.mentionedJid || [];
        const quotedMsgCtx = quotedCtx?.quotedMessage || null;

        switch (true) {
            case userMessage === '.simage':
                if (quotedMsgCtx?.stickerMessage) await simageCommand(sock, quotedMsgCtx, chatId);
                else await sock.sendMessage(chatId, { text: '*Please reply to a sticker with the .simage command to convert it.*', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            case userMessage.startsWith('.kick'): await kickCommand(sock, chatId, senderId, mentionedCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.mute'): {
                const muteArg = userMessage.trim().split(/\s+/)[1];
                const muteDuration = muteArg !== undefined ? parseInt(muteArg, 10) : undefined;
                if (muteArg !== undefined && (isNaN(muteDuration) || muteDuration <= 0)) await sock.sendMessage(chatId, { text: 'Please provide a valid number of minutes or use .mute with no number to mute immediately.', ...channelInfo }, { quoted: message });
                else await muteCommand(sock, chatId, senderId, message, muteDuration);
                commandExecuted = true; break;
            }
            case userMessage === '.unmute': await unmuteCommand(sock, chatId, senderId); commandExecuted = true; break;
            case userMessage.startsWith('.ban'):
                if (!isGroup && !isOwnerOrSudoCheck) { await sock.sendMessage(chatId, { text: 'Only owner/sudo can use .ban in private chat.' }, { quoted: message }); break; }
                await banCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.unban'):
                if (!isGroup && !isOwnerOrSudoCheck) { await sock.sendMessage(chatId, { text: 'Only owner/sudo can use .unban in private chat.' }, { quoted: message }); break; }
                await unbanCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.help', '.fullmenu', '.bot', '.list'].includes(userMessage): await helpCommand(sock, chatId, message, global.channelLink); commandExecuted = true; break;
            case userMessage === '.menu': await menuCommand(sock, chatId, message, []); commandExecuted = true; break;
            case userMessage === '.sticker' || userMessage === '.s': await stickerCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.warnings'): await warningsCommand(sock, chatId, mentionedCtx); commandExecuted = true; break;
            case userMessage === '.tempfile': await tempfileCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.warn'): await warnCommand(sock, chatId, senderId, mentionedCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.tts'): await ttsCommand(sock, chatId, userMessage.slice(4).trim(), message); commandExecuted = true; break;
            case userMessage.startsWith('.delete') || userMessage.startsWith('.del'): await deleteCommand(sock, chatId, message, senderId); commandExecuted = true; break;
            case userMessage.startsWith('.attp'): await attpCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.settings': await settingsCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.mode' || userMessage.startsWith('.mode '): {
                if (!isOwnerOrSudoCheck) {
                    await sendOwnerOnlyNotice(sock, chatId, message, 'mode');
                    return;
                }
                const currentIsPublic = readPublicFlag(sock);
                const action = userMessage.split(' ')[1]?.toLowerCase();
                if (!action) {
                    const cur = currentIsPublic ? 'public' : 'private';
                    await sock.sendMessage(chatId, { text: `${currentIsPublic ? '🌐' : '🔒'} *BOT ACCESS MODE*\n\n${currentIsPublic ? '🟢' : '🔴'} Current Mode: *${cur.toUpperCase()}*\n\n━━━━━━━━━━━━━━━━━━━━\n📖 *Usage:*\n└ ${curSettings.prefix}mode public\n└ ${curSettings.prefix}mode private\n\n━━━━━━━━━━━━━━━━━━━━\n🔧 *Current Settings:*\n└ Public Mode: ${currentIsPublic ? '✅ Everyone can use' : '❌ Owner only'}\n└ Groups: ${currentIsPublic ? '✅ All commands' : '⚠️ Moderation only'}`, ...channelInfo }, { quoted: message });
                    commandExecuted = true; return;
                }
                if (action !== 'public' && action !== 'private') {
                    await sock.sendMessage(chatId, { text: `⚠️ *Invalid Option*\n\nUsage: ${curSettings.prefix}mode public or ${curSettings.prefix}mode private`, ...channelInfo }, { quoted: message });
                    commandExecuted = true; return;
                }
                if ((action === 'public') === currentIsPublic) {
                    const cm = currentIsPublic ? 'PUBLIC' : 'PRIVATE';
                    await sock.sendMessage(chatId, { text: `⚠️ *ALREADY ${cm}*\n\n━━━━━━━━━━━━━━━━━━━━\n${currentIsPublic ? '🌐' : '🔒'} Bot is already in *${cm} MODE*.`, ...channelInfo }, { quoted: message });
                    commandExecuted = true; return;
                }
                try {
                    writePublicFlag(sock, action === 'public');
                    await sock.sendMessage(chatId, { text: `${action === 'public' ? '🌐 *PUBLIC MODE*' : '🔒 *PRIVATE MODE*'} ACTIVATED\n\n${action === 'public' ? '✅ Everyone can now use bot commands' : '🔐 Only bot owner can use commands now'}`, ...channelInfo }, { quoted: message });
                    commandExecuted = true;
                } catch (e) {
                    await sock.sendMessage(chatId, { text: '❌ Failed to update bot access mode', ...channelInfo }, { quoted: message });
                }
                break;
            }
            case userMessage.startsWith('.anticall'):
                if (!isOwnerOrSudoCheck) { await sock.sendMessage(chatId, { text: 'Only owner/sudo can use anticall.' }, { quoted: message }); break; }
                await anticallCommand(sock, chatId, message, userMessage.split(' ').slice(1).join(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.pmblocker'): await pmblockerCommand(sock, chatId, message, userMessage.split(' ').slice(1).join(' ')); commandExecuted = true; break;
            case userMessage === '.owner': await ownerCommand(sock, chatId); commandExecuted = true; break;
            case userMessage === '.tagall': await tagAllCommand(sock, chatId, senderId, message); commandExecuted = true; break;
            case userMessage === '.tagnotadmin': await tagNotAdminCommand(sock, chatId, senderId, message); commandExecuted = true; break;
            case userMessage.startsWith('.hidetag'): await hideTagCommand(sock, chatId, senderId, rawText.slice(8).trim(), quotedMsgCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.tag'): await tagCommand(sock, chatId, senderId, rawText.slice(4).trim(), quotedMsgCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.antilink'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message }); return; }
                if (!isBotAdmin) { await sock.sendMessage(chatId, { text: '*Please make the bot an admin first.*', ...channelInfo }, { quoted: message }); return; }
                await handleAntilinkCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message); commandExecuted = true; break;
            case userMessage.startsWith('.antitag'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message }); return; }
                if (!isBotAdmin) { await sock.sendMessage(chatId, { text: '*Please make the bot an admin first.*', ...channelInfo }, { quoted: message }); return; }
                await handleAntitagCommand(sock, chatId, userMessage, senderId, isSenderAdmin, message); commandExecuted = true; break;
            case userMessage.startsWith('.antibot'): await antibotCommand(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage === '.meme': await memeCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.joke': await jokeCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.quote': await quoteCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.getjid': await getjidCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.takeout'): await takeoutCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.dice': await diceCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.getjid @'): await getMentionedJids(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.checktruth': await checktruthCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.fact': await factCommand(sock, chatId, message, message); commandExecuted = true; break;
            case userMessage.startsWith('.weather'): {
                const city = userMessage.slice(9).trim();
                if (city) await weatherCommand(sock, chatId, message, city);
                else await sock.sendMessage(chatId, { text: '*🌧️Please specify a city, e.g., .weather Akungba🌧️*', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            }
            case userMessage === '.news': await newsCommand(sock, chatId); commandExecuted = true; break;
            case userMessage.startsWith('.ttt') || userMessage.startsWith('.tictactoe'): await tictactoeCommand(sock, chatId, senderId, userMessage.split(' ').slice(1).join(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.move'): {
                const pos = parseInt(userMessage.split(' ')[1], 10);
                if (isNaN(pos)) await sock.sendMessage(chatId, { text: 'Please provide a valid position number for Tic-Tac-Toe move.', ...channelInfo }, { quoted: message });
                else await handleTicTacToeMove(sock, chatId, senderId, pos);
                commandExecuted = true; break;
            }
            case userMessage === '.topmembers': topMembers(sock, chatId, isGroup); commandExecuted = true; break;
            case userMessage.startsWith('.hangman'): startHangman(sock, chatId); commandExecuted = true; break;
            case userMessage.startsWith('.guess'): {
                const l = userMessage.split(' ')[1];
                if (l) guessLetter(sock, chatId, l);
                else sock.sendMessage(chatId, { text: 'Please guess a letter using .guess <letter>', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.trivia'): startTrivia(sock, chatId); commandExecuted = true; break;
            case userMessage.startsWith('.answer'): {
                const ans = userMessage.split(' ').slice(1).join(' ');
                if (ans) answerTrivia(sock, chatId, ans);
                else sock.sendMessage(chatId, { text: 'Please provide an answer using .answer <answer>', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.compliment'): await complimentCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.insult'): await insultCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.8ball'): await eightBallCommand(sock, chatId, userMessage.split(' ').slice(1).join(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.lyrics'): await lyricsCommand(sock, chatId, userMessage.split(' ').slice(1).join(' '), message); commandExecuted = true; break;
            case userMessage.startsWith('.simp'): await simpCommand(sock, chatId, quotedMsgCtx, mentionedCtx, senderId); commandExecuted = true; break;
            case userMessage.startsWith('.save'): await saveStatusCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.unlimitedchips'): await unlimitedChipsCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.addchips'): await addChipsCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.checkbalance'): await checkBalanceCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.resetchips'): await resetChipsCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.transactions'): await viewTransactionsCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage === '.buychips': await buyChipsCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.stupid') || userMessage.startsWith('.itssostupid') || userMessage.startsWith('.iss'):
                await stupidCommand(sock, chatId, quotedMsgCtx, mentionedCtx, senderId, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage === '.dare': await dareCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.truth': await truthCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.clear': await clearCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.coinflip'): await coinflipCommand(sock, chatId, message, rawText.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage === '.coinstats': await coinstatsCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.coindaily': await coindailyCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.coinleaderboard' || userMessage === '.cointop': await coinleaderboardCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.coinhelp': await coinhelpCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.promote'): await promoteCommand(sock, chatId, mentionedCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.demote'): await demoteCommand(sock, chatId, mentionedCtx, message); commandExecuted = true; break;
            case userMessage.startsWith('.setbotname'): await setBotNameCommand(sock, chatId, message, rawText.slice(11).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.setbotowner'): await setBotOwnerCommand(sock, chatId, message, rawText.slice(12).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.setownernumber'): await setOwnerNumberCommand(sock, chatId, message, rawText.slice(15).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.setytchannel'): await setYTChannelCommand(sock, chatId, message, rawText.slice(13).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.setpackname'): await setPackNameCommand(sock, chatId, message, rawText.slice(12).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.setauthor'): await setAuthorCommand(sock, chatId, message, rawText.slice(10).trim().split(' ')); commandExecuted = true; break;
            case userMessage.startsWith('.settimezone'): await setTimezoneCommand(sock, chatId, message, rawText.slice(12).trim().split(' ')); commandExecuted = true; break;
            case userMessage === '.confighelp': await configHelpCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.ping': await pingCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.alive': await aliveCommand(sock, chatId, message); commandExecuted = true; break;
            case isMentionAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await mentionToggleCommand(sock, chatId, message, split, isOwnerOrSudoCheck);
                commandExecuted = true; break;
            }
            case userMessage === '.mention' || userMessage.startsWith('.mention '): {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await mentionToggleCommand(sock, chatId, message, split, isOwnerOrSudoCheck);
                commandExecuted = true; break;
            }
            case isSetMentionAlias:
            case userMessage === '.setmention' || userMessage.startsWith('.setmention '):
                await setMentionCommand(sock, chatId, message, isOwnerOrSudoCheck);
                commandExecuted = true; break;
            case userMessage.startsWith('.blur'): await blurCommand(sock, chatId, message, quotedMsgCtx); commandExecuted = true; break;
            case userMessage.startsWith('.welcome'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message }); break; }
                if (!isSenderAdmin) ({ isSenderAdmin } = await isAdmin(sock, chatId, senderId));
                if (isSenderAdmin || isOwnerOrSudoCheck) await welcomeCommand(sock, chatId, message);
                else await sock.sendMessage(chatId, { text: 'Sorry, only group admins can use this command.', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            case userMessage === '.setprefix' || userMessage.startsWith('.setprefix '):
                await require('./commands/setprefix').execute(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.goodbye'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message }); break; }
                if (!isSenderAdmin) ({ isSenderAdmin } = await isAdmin(sock, chatId, senderId));
                if (isSenderAdmin || isOwnerOrSudoCheck) await goodbyeCommand(sock, chatId, message);
                else await sock.sendMessage(chatId, { text: '*Sorry, only group admins can use this command.*', ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            case userMessage === '.restart':
                await require('./commands/restart').execute(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case ['.checkupdate', '.cu', '.updatecheck'].includes(userMessage): await checkUpdateCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.updateinfo', '.upinfo'].includes(userMessage): await updateInfoCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.botinfo', '.binfo'].includes(userMessage): {
                const uptime = formatUptime(process.uptime());
                const mem = process.memoryUsage();
                const memUsage = Math.round(mem.heapUsed / 1048576), totalMem = Math.round(mem.heapTotal / 1048576);
                const updateStatus = require('./commands/checkupdate').getUpdateStatus();
                const s = settings;
                let commandCount = 150;
                try { commandCount = new Set([...fs.readFileSync(__filename, 'utf8').matchAll(/case\s+userMessage\s*(===|\.startsWith\()\s*['"`]\.([^'"`]+)['"`]/g)].map((m) => m[2])).size; } catch {}
                const botMode = readPublicFlag(sock) ? 'Public' : 'Private';
                let lastCheckTime = 'Never';
                if (updateStatus.lastCheck) {
                    if (s.timezone) {
                        try { const mt = require('moment-timezone'); lastCheckTime = mt.tz.zone(s.timezone) ? mt(updateStatus.lastCheck).tz(s.timezone).format('YYYY-MM-DD HH:mm:ss') : updateStatus.lastCheck.toISOString(); }
                        catch { lastCheckTime = updateStatus.lastCheck.toLocaleString('en-US', { timeZone: s.timezone }) || updateStatus.lastCheck.toISOString(); }
                    } else lastCheckTime = `${updateStatus.lastCheck.toISOString()} (UTC - No timezone set)`;
                }
                const info = `🤖 *BOT INFORMATION*\n\n*Name:* ${s.botName || 'WALLYJAYTECH-MD'}\n*Version:* v${s.version}\n*Platform:* ${global.deploymentPlatform}\n*Node.js:* ${process.version}\n*Uptime:* ${uptime}\n*Memory:* ${memUsage}MB / ${totalMem}MB\n*Prefix:* ${s.prefix}\n*Owner:* ${s.botOwner}\n*Mode:* ${botMode}\n${s.timezone ? `*Timezone:* ${s.timezone}\n\n` : '*Timezone:* Not set\n\n'}📊 *Statistics:*\n• Commands: ${commandCount}+\n• Last Update Check: ${lastCheckTime}\n• Update Available: ${updateStatus.updateAvailable ? 'Yes 🟢' : 'No ✅'}\n\n🔗 *Links:*\n• GitHub: https://github.com/wallyjaytechh/WALLYJAYTECH-MD\n• YouTube: https://youtube.com/@wallyjaytechy\n• Channel: ${global.channelLink}\n\n📌 *Update Commands:*\n• .checkupdate - Check for updates\n• .updateinfo - Update details\n• .update - Update bot\n• .botinfo - This menu`;
                await sock.sendMessage(chatId, { text: info, ...channelInfo }, { quoted: message });
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.getpp'): await getppCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.block'): await blockCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.leave': await leaveCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.unblock'): await unblockCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.script': await githubCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.poll'): await pollCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.vote'): await voteCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.join'): await joinCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.antiforeign'): await antiforeignCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.menufont'): await menuFontCommand(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.menustyle'): await menuStyleCommand(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.antibadword'):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups.*', ...channelInfo }, { quoted: message }); return; }
                ({ isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId));
                if (!isBotAdmin) { await sock.sendMessage(chatId, { text: '*Bot must be admin to use this feature*', ...channelInfo }, { quoted: message }); return; }
                await antibadwordCommand(sock, chatId, message, senderId, isSenderAdmin); commandExecuted = true; break;
            case userMessage.startsWith('.unavailable'): await require('./commands/unavailable').execute(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.chatbot'): await chatbotCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.take') || userMessage.startsWith('.steal'): {
                const sliceLen = userMessage.startsWith('.steal') ? 6 : 5;
                await takeCommand(sock, chatId, message, rawText.slice(sliceLen).trim().split(' ')); commandExecuted = true; break;
            }
            case userMessage === '.flirt': await flirtCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.character'): await characterCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.waste'): await wastedCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.ship':
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message }); return; }
                await shipCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.groupinfo', '.infogp', '.infogrupo'].includes(userMessage):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message }); return; }
                await groupInfoCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.resetlink', '.revoke', '.anularlink'].includes(userMessage):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*❌ This command can only be used in groups!*', ...channelInfo }, { quoted: message }); return; }
                await resetlinkCommand(sock, chatId, senderId, message); commandExecuted = true; break;
            case ['.staff', '.admins', '.listadmin'].includes(userMessage):
                if (!isGroup) { await sock.sendMessage(chatId, { text: '*This command can only be used in groups!*', ...channelInfo }, { quoted: message }); return; }
                await staffCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.tourl') || userMessage.startsWith('.url'): await urlCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.emojimix') || userMessage.startsWith('.emix'): await emojimixCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.tg', '.stickertelegram', '.tgsticker', '.telesticker'].some((p) => userMessage.startsWith(p)): await stickerTelegramCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.vv' || userMessage.startsWith('.vv '):
                await viewOnceCommand(sock, chatId, message);
                commandExecuted = true;
                break;
            case userMessage === '.clearsession' || userMessage === '.clearsesi': await clearSessionCommand(sock, chatId, message); commandExecuted = true; break;
            case isAutostatusAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await autoStatusCommand(sock, chatId, message, split);
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.autostatus'): await autoStatusCommand(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case ['metallic', 'ice', 'snow', 'impressive', 'matrix', 'light', 'neon', 'devil', 'purple', 'thunder', 'leaves', '1917', 'arena', 'hacker', 'sand', 'blackpink', 'glitch', 'fire'].some((t) => userMessage.startsWith('.' + t)):
                await textmakerCommand(sock, chatId, message, userMessage, userMessage.slice(1).split(/\s+/)[0]); commandExecuted = true; break;
            case userMessage.startsWith('.antidelete'): {
                const antideleteArgs = userMessage.slice(11).trim().split(' ');
                try { await handleAntideleteCommand(sock, chatId, message, antideleteArgs); }
                catch (e) {}
                commandExecuted = true; break;
            }
            case userMessage === '.surrender': await handleTicTacToeMove(sock, chatId, senderId, 'surrender'); commandExecuted = true; break;
            case userMessage === '.cleartmp': await clearTmpCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.setpp': await setProfilePicture(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.setgdesc'): await setGroupDescription(sock, chatId, senderId, rawText.slice(9).trim(), message); commandExecuted = true; break;
            case userMessage.startsWith('.setgname'): await setGroupName(sock, chatId, senderId, rawText.slice(9).trim(), message); commandExecuted = true; break;
            case userMessage.startsWith('.setgpp'): await setGroupPhoto(sock, chatId, senderId, message); commandExecuted = true; break;
            case ['.instagram', '.insta'].some((p) => userMessage.startsWith(p)) || userMessage === '.ig' || userMessage.startsWith('.ig '): await instagramCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.igsc'): await igsCommand(sock, chatId, message, true); commandExecuted = true; break;
            case userMessage.startsWith('.igs'): await igsCommand(sock, chatId, message, false); commandExecuted = true; break;
            case userMessage.startsWith('.fb') || userMessage.startsWith('.facebook'): await facebookCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.music'): await songCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.spotify'): await spotifyCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.play', '.mp3', '.ytmp3', '.song'].some((p) => userMessage.startsWith(p)): await songCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.video') || userMessage.startsWith('.ytmp4'): await videoCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.tiktok') || userMessage.startsWith('.tt'): await tiktokCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.gemini'): await geminiCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.translate') || userMessage.startsWith('.trt'):
                await handleTranslateCommand(sock, chatId, message, userMessage.slice(userMessage.startsWith('.translate') ? 10 : 4));
                trackCommand('translate', sock?.slotMeta || null);
                return;
            case ['.ss', '.ssweb', '.screenshot'].some((p) => userMessage.startsWith(p)): {
                const len = userMessage.startsWith('.screenshot') ? 11 : userMessage.startsWith('.ssweb') ? 6 : 3;
                await handleSsCommand(sock, chatId, message, userMessage.slice(len).trim()); commandExecuted = true; break;
            }
            case isAutoreactAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await handleAreactCommand(sock, chatId, message, isOwnerOrSudoCheck, split);
                commandExecuted = true; break;
            }
            case ['.areact', '.autoreact', '.autoreaction'].some((p) => userMessage.startsWith(p)):
                await handleAreactCommand(sock, chatId, message, isOwnerOrSudoCheck, userMessage.split(' ').slice(1));
                commandExecuted = true; break;
            case userMessage.startsWith('.sudo'): await sudoCommand(sock, chatId, message); commandExecuted = true; break;
            case ['.goodnight', '.lovenight', '.gn'].includes(userMessage): await goodnightCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.poet' || userMessage === '.poetry': await poetCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.roseday': await rosedayCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.generate'): await generateCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.jid': await groupJidCommand(sock, chatId, message); commandExecuted = true; break;
            case isAutotypingAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await autotypingCommand(sock, chatId, message, split, split);
                commandExecuted = true; break;
            }
            case isAutoreadAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await autoreadCommand(sock, chatId, message, split, split);
                commandExecuted = true; break;
            }
            case isAutorecordAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await autorecordCommand(sock, chatId, message, split, split);
                commandExecuted = true; break;
            }
            case isAutorecordtypeAlias: {
                const split = rawText.replace(/^[^\s]+\s*/i, '').trim().split(/\s+/).filter(Boolean);
                await autorecordtypeCommand(sock, chatId, message, split, split);
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.heart'): await handleHeart(sock, chatId, message); commandExecuted = true; break;
            case ['.horny', '.circle', '.lgbt', '.lolice', '.simpcard', '.tonikawa', '.its-so-stupid', '.namecard', '.tweet', '.comrade', '.gay', '.glass', '.jail', '.passed', '.triggered'].some((p) => userMessage.startsWith(p)): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, [parts[0].slice(1), ...parts.slice(1)]); commandExecuted = true; break;
            }
            case userMessage.startsWith('.oogway2') || userMessage.startsWith('.oogway'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, [userMessage.startsWith('.oogway2') ? 'oogway2' : 'oogway', ...parts.slice(1)]); commandExecuted = true; break;
            }
            case userMessage.startsWith('.ytcomment'): {
                const parts = userMessage.trim().split(/\s+/);
                await miscCommand(sock, chatId, message, ['youtube-comment', ...parts.slice(1)]); commandExecuted = true; break;
            }
            case userMessage.startsWith('.animu'): await animeCommand(sock, chatId, message, userMessage.trim().split(/\s+/).slice(1)); commandExecuted = true; break;
            case ['.nom', '.poke', '.cry', '.kiss', '.pat', '.hug', '.wink', '.facepalm', '.face-palm', '.animuquote', '.quote', '.loli'].some((p) => userMessage.startsWith(p)): {
                let sub = userMessage.trim().split(/\s+/)[0].slice(1);
                if (sub === 'facepalm') sub = 'face-palm';
                if (sub === 'quote' || sub === 'animuquote') sub = 'quote';
                await animeCommand(sock, chatId, message, [sub]); commandExecuted = true; break;
            }
            case userMessage === '.crop': await stickercropCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.pies'): await piesCommand(sock, chatId, message, rawText.trim().split(/\s+/).slice(1)); commandExecuted = true; break;
            case ['.china', '.indonesia', '.japan', '.korea', '.hijab'].includes(userMessage): await piesAlias(sock, chatId, message, userMessage.slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.update'): {
                const parts = rawText.trim().split(/\s+/);
                await updateCommand(sock, chatId, message, parts[1]?.startsWith('http') ? parts[1] : '');
                commandExecuted = true; break;
            }
            case userMessage.startsWith('.removebg'): await removebgCommand.exec(sock, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.remini') || userMessage.startsWith('.enhance') || userMessage.startsWith('.upscale'): await reminiCommand(sock, chatId, message, userMessage.split(' ').slice(1)); commandExecuted = true; break;
            case userMessage.startsWith('.totalusers'): await totalUsersCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.userinfo'): await userInfoCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.gpt'): await gptCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.aivideo'): await aivideoCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.code'): await codeCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.summarise'): await summariseCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.subscribe': await subscribeCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.setpremium'): await setpremiumCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.rmpremium'): await rmpremiumCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.listpremium': await listpremiumCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage === '.language' || userMessage.startsWith('.language '): await languageCommand(sock, chatId, message); commandExecuted = true; break;
            case userMessage.startsWith('.checkplan'): await checkplanCommand(sock, chatId, message); commandExecuted = true; break;
            default:
                if (userMessage && chatId !== 'status@broadcast') await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
                if (isGroup) { await handleTagDetection(sock, chatId, message, senderId); }
                if (chatId !== 'status@broadcast') { await handleMentionDetection(sock, chatId, message); }
                commandExecuted = false; break;
        }

        if (commandExecuted && resolvedCommand) {
            trackCommand(resolvedCommand, sock?.slotMeta || null);
        }

        const rtPostFn = typeof showRecordTypeAfterCommand === 'function'
            ? showRecordTypeAfterCommand
            : typeof showAutorecordtypeAfterCommand === 'function'
                ? showAutorecordtypeAfterCommand
                : handleAutorecordtypeForCommand;
        const artPostActive = await rtPostFn(sock, chatId, message);
        if (!artPostActive) {
            await showTypingAfterCommand(sock, chatId, message);
            await showRecordingAfterCommand(sock, chatId, message);
        }
        if (userMessage.startsWith('.')) await addCommandReaction(sock, message);
    } catch (error) {
        log('*❌ Error in message handler:*', error.message);
        if (chatId) await sock.sendMessage(chatId, { text: '*❌ Failed to process command!*', ...channelInfo });
    }
}

async function handleMessages(sock, messageUpdate, printLog) {
    try {
        const { messages, type } = messageUpdate;
        if (type !== 'notify' || !Array.isArray(messages) || !messages.length) return;

        for (const message of messages) {
            if (!message?.message) continue;
            await handleSingleMessage(sock, message, type, printLog);
        }
    } catch (error) {
        log('*❌ Error in message batch handler:*', error.message);
    }
}

async function groupJidCommand(sock, chatId, message) {
    const groupJid = message.key.remoteJid;
    if (!groupJid.endsWith('@g.us')) return sock.sendMessage(chatId, { text: '*❌ This command can only be used in a group.*' });
    return sock.sendMessage(chatId, { text: `*✅ Group JID: ${groupJid}*` }, { quoted: message });
}

async function handleGroupParticipantUpdate(sock, update) {
    try {
        const { id, participants, action, author } = update;
        if (!id.endsWith('@g.us')) return;
        const isPublic = readPublicFlag(sock);
        if (action === 'promote') { if (isPublic) await handlePromotionEvent(sock, id, participants, author); return; }
        if (action === 'demote') { if (isPublic) await handleDemotionEvent(sock, id, participants, author); return; }
        if (action === 'add') await handleJoinEvent(sock, id, participants);
        if (action === 'remove') await handleLeaveEvent(sock, id, participants);
    } catch (e) { log('Error in handleGroupParticipantUpdate:', e); }
}

module.exports = {
    handleMessages,
    handleGroupParticipantUpdate,
    handleStatus: (sock, status) => handleStatusUpdate(sock, status),
    syncRemoteControlsFromPush,
};
