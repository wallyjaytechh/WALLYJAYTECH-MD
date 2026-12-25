const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const {
    downloadContentFromMessage,
    generateWAMessageFromContent,
    prepareWAMessageMedia,
    proto,
} = require('@whiskeysockets/baileys');

const execFileAsync = promisify(execFile);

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

let langManager = null;
try {
    langManager = require('../language/manager');
} catch (e) {}

let botSettings = {};
try {
    botSettings = require('../settings');
} catch (e) {}

const FALLBACK_TEXT = {
    cmdName: 'mention', setCmdName: 'setmention', cmdOn: 'on', cmdOff: 'off', cmdStatus: 'status', cmdReset: 'reset',
    cmdRandom: 'random', cmdStickerRandom: 'sticker-random', cmdType: 'type', cmdCaption: 'caption',
    cmdPictureCaption: 'picture-caption', cmdVideoCaption: 'video-caption',
    cmdTrim: 'trim', cmdMute: 'mute', cmdPack: 'pack', cmdAuthor: 'author',
    cmdScope: 'scope', cmdDm: 'dm', cmdGcMe: 'gc-me', cmdGcAll: 'gc-all',
    nameHint: '<name>', textHint: '<text>',
    typeText: 'text', typePicture: 'picture', typeSticker: 'sticker', typeAudio: 'audio', typeVoiceNote: 'voice_note', typeVideo: 'video',
    randomPoolValue: 'RANDOM POOL', randomStickerValue: 'RANDOM STICKERS', customTextValue: 'Custom text',
    settingsTitle: 'MENTION SETTINGS', cmdsTitle: 'MENTION CMDS', updatedTitle: 'MENTION UPDATED',
    status: 'Status', scope: 'Scope', dmScope: 'DMs', gcDirectScope: 'GC @Me', gcAllScope: 'GC All',
    randomPool: 'Random', stickerRandom: 'Sticker Random', type: 'Type', media: 'Media',
    caption: 'Caption', pictureCaption: 'Picture Caption', videoCaption: 'Video Caption',
    trim: 'Trim', audio: 'Audio', muted: 'Muted', noneConfigured: 'None',
    on: 'On', off: 'Off', onSign: '✓', offSign: '✕',
    ownerOnlyTitle: 'ACCESS DENIED', ownerOnlyLine: 'Owner only.',
    alreadyEnabledTitle: 'ALREADY ON', alreadyEnabledLine: 'Mention is already *On*.',
    alreadyDisabledTitle: 'ALREADY OFF', alreadyDisabledLine: 'Mention is already *Off*.',
    alreadySetTitle: 'ALREADY SET',
    resetLine: 'Mention reset to defaults.',
    usageTitle: 'USAGE', usageLine: 'Use a command below.',
    noQuotedLine: 'Reply to text or media.',
    unsupportedLine: 'Unsupported media type.',
    emptyTextLine: 'Quoted text is empty.',
    downloadFailLine: 'Media download failed.',
    tooLargeLine: 'Max size is 30 MB.',
    saveFailLine: 'Failed to save media.',
    mediaUpdatedLine: 'Mention media updated.',
    captionMediaOnlyLine: 'Captions are for picture or video only.',
};

let SUPPORTED_LANGUAGES = { en: 'English' };
let isRtlLang = () => false;
let getMentionText = (lang, key) => FALLBACK_TEXT[key] || key;
let resolveMentionSubcommand = (token) => normalizeToken(token);

try {
    const mentionLang = require('../language/mention_lang');
    if (mentionLang.SUPPORTED_LANGUAGES) SUPPORTED_LANGUAGES = mentionLang.SUPPORTED_LANGUAGES;
    if (typeof mentionLang.isRtlLang === 'function') isRtlLang = mentionLang.isRtlLang;
    if (typeof mentionLang.getMentionText === 'function') getMentionText = mentionLang.getMentionText;
    if (typeof mentionLang.resolveMentionSubcommand === 'function') {
        resolveMentionSubcommand = mentionLang.resolveMentionSubcommand;
    }
} catch (e) {}

const DATA_PATH = path.join(__dirname, '..', 'data', 'mention.json');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');
const MAX_MEDIA_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_TRIM_SECONDS = 10;
const REMOTE_SYNC_TTL_MS = 5000;
const RLM = '\u200F';
const RLI = '\u2067';
const PDI = '\u2069';

const VALID_MEDIA_TYPES = new Set([
    'text',
    'picture',
    'sticker',
    'audio',
    'voice_note',
    'video',
]);

const DEFAULT_CONFIG = {
    enabled: false,
    dmEnabled: true,
    groupDirectEnabled: true,
    groupAllEnabled: true,
    random: false,
    stickerRandom: false,
    fromWhatsApp: false,
    assetPath: '',
    type: 'text',
    mediaType: 'text',
    mediaByType: {},
    source: 'custom',
    presetStickerId: '',
    mediaUrl: '',
    audioUrl: '',
    hasAudio: false,
    mediaPath: '',
    text: '',
    pictureCaption: '',
    videoCaption: '',
    videoTrimStart: 0,
    videoTrimEnd: 0,
    videoMuted: false,
    mimetype: '',
    ptt: false,
    gifPlayback: false,
    fileName: '',
    packname: '',
    author: '',
    updatedAt: 0,
};

let activeUserId = process.env.USER_ID || null;
let lastRemoteSyncAt = 0;

function normalizeToken(val) {
    return String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function normalizeSource(val) {
    if (val === 'own') return 'own';
    if (val === 'preset') return 'preset';
    return 'custom';
}

function isVideoMedia(url = '', mimeType = '') {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('video/')) return true;
    const clean = String(url || '').split('?')[0].toLowerCase();
    return /\.(mp4|webm|mov|m4v|3gp)$/.test(clean);
}

function isWebpBuffer(buf) {
    return Boolean(
        Buffer.isBuffer(buf) &&
            buf.length >= 12 &&
            buf.toString('ascii', 0, 4) === 'RIFF' &&
            buf.toString('ascii', 8, 12) === 'WEBP'
    );
}

function isOggBuffer(buf) {
    return Boolean(
        Buffer.isBuffer(buf) &&
            buf.length >= 4 &&
            buf.toString('ascii', 0, 4) === 'OggS'
    );
}

function isCompatibleAudioUrl(url = '', mimeType = '') {
    const mime = String(mimeType || '').toLowerCase();
    if (
        mime.includes('ogg') ||
        mime.includes('opus') ||
        mime.includes('webm') ||
        mime.includes('mp4') ||
        mime.includes('m4a') ||
        mime.includes('mpeg') ||
        mime.includes('mp3')
    ) {
        return true;
    }
    const clean = String(url || '').split('?')[0].toLowerCase();
    return /\.(ogg|opus|webm|m4a|mp4|mp3)$/.test(clean);
}

function resolveAudioMime(url = '', mimeType = '') {
    const m = String(mimeType || '').toLowerCase();
    const clean = String(url || '').split('?')[0].toLowerCase();
    if (m.includes('mp3') || m.includes('mpeg') || clean.endsWith('.mp3')) {
        return 'audio/mpeg';
    }
    if (m.includes('mp4') || m.includes('m4a') || clean.endsWith('.m4a')) {
        return 'audio/mp4';
    }
    return 'audio/ogg; codecs=opus';
}

function getLocalizedMediaTypeLabel(mediaType, langCode = 'en') {
    if (mediaType === 'picture') return getMentionText(langCode, 'typePicture').toUpperCase();
    if (mediaType === 'sticker') return getMentionText(langCode, 'typeSticker').toUpperCase();
    if (mediaType === 'audio') return getMentionText(langCode, 'typeAudio').toUpperCase();
    if (mediaType === 'voice_note') return getMentionText(langCode, 'typeVoiceNote').toUpperCase();
    if (mediaType === 'video') return getMentionText(langCode, 'typeVideo').toUpperCase();
    return getMentionText(langCode, 'typeText').toUpperCase();
}

async function addStickerExif(webpBuf, packname = 'WALLYJAYTECH-MD', author = 'Wally Jay') {
    try {
        const webp = require('node-webpmux');
        const img = new webp.Image();
        await img.load(webpBuf);

        const json = {
            'sticker-pack-id': 'com.wallyjaytech.md.stickers',
            'sticker-pack-name': String(packname || 'WALLYJAYTECH-MD').trim(),
            'sticker-pack-publisher': String(author || 'Wally Jay').trim(),
            emojis: ['✨'],
        };
        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
        ]);
        const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8');
        const exif = Buffer.concat([exifAttr, jsonBuff]);
        exif.writeUIntLE(jsonBuff.length, 14, 4);

        img.exif = exif;
        return await img.save(null);
    } catch (err) {
        console.warn('[mention] addStickerExif skipped:', err?.message || err);
        return webpBuf;
    }
}

async function convertVideoBufferToWebpSticker(
    videoBuf,
    cacheKey = '',
    packname = 'WALLYJAYTECH-MD',
    author = 'Wally Jay'
) {
    const hash = crypto
        .createHash('sha1')
        .update(`${cacheKey || ''}|${packname}|${author}` || videoBuf.subarray(0, 4096))
        .digest('hex')
        .slice(0, 16);
    const cacheDir = path.join(os.tmpdir(), 'wjt-mention-stickers');
    fs.mkdirSync(cacheDir, { recursive: true });
    const outPath = path.join(cacheDir, `${hash}_exif.webp`);

    if (fs.existsSync(outPath)) {
        const cached = fs.readFileSync(outPath);
        if (cached.length > 0) return cached;
    }

    const inPath = path.join(cacheDir, `${hash}_in.webm`);
    fs.writeFileSync(inPath, videoBuf);
    try {
        await execFileAsync('ffmpeg', [
            '-y',
            '-i', inPath,
            '-t', '10',
            '-vf', 'fps=12,scale=512:512:force_original_aspect_ratio=increase,crop=512:512',
            '-loop', '0',
            '-an',
            '-vcodec', 'libwebp',
            '-lossless', '0',
            '-q:v', '60',
            '-preset', 'default',
            outPath,
        ]);
        const rawWebp = fs.readFileSync(outPath);
        if (!rawWebp.length) return null;
        const withExif = await addStickerExif(rawWebp, packname, author);
        fs.writeFileSync(outPath, withExif);
        return withExif;
    } catch (err) {
        console.error('[mention] ffmpeg video->webp failed:', err?.message || err);
        return null;
    } finally {
        try { fs.unlinkSync(inPath); } catch {}
    }
}

async function convertAudioBufferToOpusOgg(audioBuf, cacheKey = '') {
    const hash = crypto
        .createHash('sha1')
        .update(cacheKey || audioBuf.subarray(0, 4096))
        .digest('hex')
        .slice(0, 16);
    const cacheDir = path.join(os.tmpdir(), 'wjt-mention-stickers');
    fs.mkdirSync(cacheDir, { recursive: true });
    const outPath = path.join(cacheDir, `${hash}_v2.ogg`);

    if (fs.existsSync(outPath)) {
        const cached = fs.readFileSync(outPath);
        if (cached.length > 512) return cached;
    }

    const inPath = path.join(cacheDir, `${hash}_in_audio`);
    fs.writeFileSync(inPath, audioBuf);
    try {
        await execFileAsync('ffmpeg', [
            '-y',
            '-i', inPath,
            '-vn',
            '-c:a', 'libopus',
            '-b:a', '64k',
            '-ac', '1',
            '-ar', '48000',
            '-application', 'voip',
            '-avoid_negative_ts', 'make_zero',
            '-f', 'ogg',
            outPath,
        ]);
        const oggBuf = fs.readFileSync(outPath);
        return oggBuf.length > 512 ? oggBuf : null;
    } catch (err) {
        console.error('[mention] ffmpeg audio->ogg failed:', err?.message || err);
        return null;
    } finally {
        try { fs.unlinkSync(inPath); } catch {}
    }
}

async function processPictureMentionBuffer(
    imgBuf,
    { cacheKey = '', packname = 'WALLYJAYTECH-MD', author = 'Wally Jay' } = {}
) {
    const hash = crypto
        .createHash('sha1')
        .update(`pic|${cacheKey}|${packname}|${author}`)
        .digest('hex')
        .slice(0, 16);

    const cacheDir = path.join(os.tmpdir(), 'wjt-mention-pics');
    fs.mkdirSync(cacheDir, { recursive: true });
    const outPath = path.join(cacheDir, `${hash}.jpg`);

    if (fs.existsSync(outPath)) {
        const cached = fs.readFileSync(outPath);
        if (cached.length > 0) return cached;
    }

    const inPath = path.join(cacheDir, `${hash}_in`);
    fs.writeFileSync(inPath, imgBuf);

    const safePack = String(packname || 'WALLYJAYTECH-MD').replace(/[:'\\]/g, '');
    const safeAuthor = String(author || 'Wally Jay').replace(/[:'\\]/g, '');
    const wmFilter =
        `drawtext=text='${safePack}':fontcolor=0xFFD700:fontsize=20:box=1:boxcolor=black@0.62:boxborderw=8:x=w-tw-16:y=h-th-34,` +
        `drawtext=text='${safeAuthor}':fontcolor=white@0.92:fontsize=16:box=1:boxcolor=black@0.62:boxborderw=6:x=w-tw-16:y=h-th-12`;

    try {
        await execFileAsync('ffmpeg', [
            '-y',
            '-i', inPath,
            '-vf', wmFilter,
            '-q:v', '3',
            outPath,
        ]);
        const outBuf = fs.readFileSync(outPath);
        return outBuf.length > 0 ? outBuf : imgBuf;
    } catch (err) {
        console.warn('[mention] ffmpeg picture watermark skipped:', err?.message || err);
        return imgBuf;
    } finally {
        try { fs.unlinkSync(inPath); } catch {}
    }
}

async function processVideoMentionBuffer(
    videoBuf,
    {
        cacheKey = '',
        start = 0,
        end = 0,
        muted = false,
        packname = 'WALLYJAYTECH-MD',
        author = 'Wally Jay',
    } = {}
) {
    const trimStart = Math.max(0, Number(start) || 0);
    const rawEnd = Math.max(0, Number(end) || 0);
    const duration =
        rawEnd > trimStart
            ? Math.min(MAX_VIDEO_TRIM_SECONDS, rawEnd - trimStart)
            : MAX_VIDEO_TRIM_SECONDS;
    const isMuted = Boolean(muted);

    const hash = crypto
        .createHash('sha1')
        .update(`${cacheKey}|${trimStart}|${duration}|${isMuted}|${packname}|${author}`)
        .digest('hex')
        .slice(0, 16);

    const cacheDir = path.join(os.tmpdir(), 'wjt-mention-videos');
    fs.mkdirSync(cacheDir, { recursive: true });
    const outPath = path.join(cacheDir, `${hash}.mp4`);

    if (fs.existsSync(outPath)) {
        const cached = fs.readFileSync(outPath);
        if (cached.length > 0) return cached;
    }

    const inPath = path.join(cacheDir, `${hash}_in.mp4`);
    fs.writeFileSync(inPath, videoBuf);

    const safePack = String(packname || 'WALLYJAYTECH-MD').replace(/[:'\\]/g, '');
    const safeAuthor = String(author || 'Wally Jay').replace(/[:'\\]/g, '');
    const wmFilter =
        `drawtext=text='${safePack}':fontcolor=0xFFD700:fontsize=20:box=1:boxcolor=black@0.62:boxborderw=8:x=w-tw-16:y=h-th-34,` +
        `drawtext=text='${safeAuthor}':fontcolor=white@0.92:fontsize=16:box=1:boxcolor=black@0.62:boxborderw=6:x=w-tw-16:y=h-th-12`;

    const audioArgs = isMuted ? ['-an'] : ['-c:a', 'aac', '-b:a', '128k'];

    try {
        await execFileAsync('ffmpeg', [
            '-y',
            '-ss', String(trimStart),
            '-i', inPath,
            '-t', String(duration),
            '-vf', wmFilter,
            '-c:v', 'libx264',
            '-preset', 'veryfast',
            '-crf', '26',
            ...audioArgs,
            '-movflags', '+faststart',
            outPath,
        ]);
        const outBuf = fs.readFileSync(outPath);
        return outBuf.length > 0 ? outBuf : videoBuf;
    } catch (err) {
        console.warn('[mention] ffmpeg drawtext video failed, retrying without drawtext:', err?.message || err);
        try {
            await execFileAsync('ffmpeg', [
                '-y',
                '-ss', String(trimStart),
                '-i', inPath,
                '-t', String(duration),
                '-c:v', 'copy',
                ...(isMuted ? ['-an'] : ['-c:a', 'copy']),
                '-movflags', '+faststart',
                outPath,
            ]);
            const outBuf = fs.readFileSync(outPath);
            return outBuf.length > 0 ? outBuf : videoBuf;
        } catch {
            return videoBuf;
        }
    } finally {
        try { fs.unlinkSync(inPath); } catch {}
    }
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
        sock?.slotMeta?.language ||
            botSettings?.botLanguage ||
            process.env.BOT_LANGUAGE ||
            'en'
    ).toLowerCase();
    return SUPPORTED_LANGUAGES[fallback] ? fallback : 'en';
}

function isCommandAllowedForLang(message, langCode) {
    const rawText = String(
        message?.message?.conversation ||
            message?.message?.extendedTextMessage?.text ||
            message?.message?.imageMessage?.caption ||
            message?.message?.videoMessage?.caption ||
            ''
    ).trim();
    const firstPart = rawText.split(/\s+/)[0] || '';
    const withoutPrefix = firstPart.replace(/^[./!#]+/, '');
    if (!withoutPrefix) return true;

    const n = normalizeToken(withoutPrefix);
    const active = String(langCode || 'en').toLowerCase();
    const expectedCmd = getMentionText(active, 'cmdName');
    const expectedSetCmd = getMentionText(active, 'setCmdName');
    return (
        Boolean(expectedCmd && n === normalizeToken(expectedCmd)) ||
        Boolean(expectedSetCmd && n === normalizeToken(expectedSetCmd)) ||
        ((n === 'mention' || n === 'setmention') && (active === 'en' || active === 'pcm'))
    );
}

function getSupabaseCredentials() {
    const url = (
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        ''
    ).trim();
    const key = (
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        ''
    ).trim();
    return { url, key };
}

function toBotType(mediaType, ptt = false) {
    if (mediaType === 'picture' || mediaType === 'image') return 'image';
    if (mediaType === 'voice_note') return 'audio';
    if (
        mediaType === 'sticker' ||
        mediaType === 'video' ||
        mediaType === 'audio' ||
        mediaType === 'document' ||
        mediaType === 'text'
    ) {
        return mediaType;
    }
    return ptt ? 'audio' : 'text';
}

function toDashboardMediaType(type, ptt = false) {
    if (type === 'image' || type === 'picture') return 'picture';
    if (type === 'audio' && ptt) return 'voice_note';
    if (
        type === 'sticker' ||
        type === 'audio' ||
        type === 'voice_note' ||
        type === 'video' ||
        type === 'text'
    ) {
        return type;
    }
    return 'text';
}

function sanitizeMediaSlot(slot = {}) {
    const source = normalizeSource(slot?.source);
    const rawUrl = typeof slot?.mediaUrl === 'string' ? slot.mediaUrl.trim() : '';
    const mediaUrl = rawUrl.startsWith('blob:') ? '' : rawUrl;
    const rawAudioUrl = typeof slot?.audioUrl === 'string' ? slot.audioUrl.trim() : '';
    const audioUrl = rawAudioUrl.startsWith('blob:') ? '' : rawAudioUrl;
    return {
        source,
        presetStickerId: source === 'preset' ? String(slot?.presetStickerId || '') : '',
        mediaUrl,
        audioUrl,
        hasAudio: Boolean(slot?.hasAudio || audioUrl),
        mediaPath: typeof slot?.mediaPath === 'string' ? slot.mediaPath : '',
        mimeType: typeof slot?.mimeType === 'string' ? slot.mimeType : '',
        fileName: typeof slot?.fileName === 'string' ? slot.fileName : '',
        trimStart: Math.max(0, Number(slot?.trimStart) || 0),
        trimEnd: Math.max(0, Number(slot?.trimEnd) || 0),
        muted: Boolean(slot?.muted),
        fromWhatsApp: Boolean(slot?.fromWhatsApp),
    };
}

function normalizeMediaByType(rawMap) {
    if (!rawMap || typeof rawMap !== 'object') return {};
    const out = {};
    for (const key of VALID_MEDIA_TYPES) {
        if (rawMap[key] && typeof rawMap[key] === 'object') {
            out[key] = sanitizeMediaSlot(rawMap[key]);
        }
    }
    return out;
}

function deriveStickerAudioUrl(mediaUrl = '', presetStickerId = '') {
    if (typeof mediaUrl === 'string' && /\.webp(\?.*)?$/i.test(mediaUrl.trim())) {
        return mediaUrl.trim().replace(/\.webp(\?.*)?$/i, '.ogg$1');
    }
    const { url: supabaseUrl } = getSupabaseCredentials();
    const cleanId = String(presetStickerId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (supabaseUrl && cleanId) {
        const base = cleanId.startsWith('wjt_') ? cleanId : `wjt_${cleanId}`;
        return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/stickers/${base}.ogg`;
    }
    return '';
}

function normalizeMentionConfig(raw = {}) {
    let assetPath = typeof raw.assetPath === 'string' ? raw.assetPath : '';
    let type = typeof raw.type === 'string' ? raw.type : 'text';
    const ptt = Boolean(raw.ptt) || raw.mediaType === 'voice_note';
    const mediaType = toDashboardMediaType(raw.mediaType || type, ptt);
    const source = normalizeSource(raw.source);

    if (assetPath.endsWith('assets/mention_default.webp')) {
        assetPath = '';
        type = 'text';
    }

    const mediaUrlRaw = typeof raw.mediaUrl === 'string' ? raw.mediaUrl.trim() : '';
    const mediaUrl = mediaUrlRaw.startsWith('blob:') ? '' : mediaUrlRaw;
    const audioUrlRaw = typeof raw.audioUrl === 'string' ? raw.audioUrl.trim() : '';
    const audioUrl = audioUrlRaw.startsWith('blob:') ? '' : audioUrlRaw;
    const mediaByType = normalizeMediaByType(raw.mediaByType);

    return {
        enabled: Boolean(raw.enabled),
        dmEnabled: raw.dmEnabled !== undefined ? Boolean(raw.dmEnabled) : true,
        groupDirectEnabled: raw.groupDirectEnabled !== undefined ? Boolean(raw.groupDirectEnabled) : true,
        groupAllEnabled: raw.groupAllEnabled !== undefined ? Boolean(raw.groupAllEnabled) : true,
        random: Boolean(raw.random),
        stickerRandom: Boolean(raw.stickerRandom),
        fromWhatsApp: Boolean(raw.fromWhatsApp),
        assetPath,
        type: toBotType(mediaType, ptt),
        mediaType,
        mediaByType,
        source,
        presetStickerId: source === 'preset' ? String(raw.presetStickerId || '') : '',
        mediaUrl,
        audioUrl,
        hasAudio: Boolean(raw.hasAudio || audioUrl),
        mediaPath: typeof raw.mediaPath === 'string' ? raw.mediaPath : '',
        text: typeof raw.text === 'string' ? raw.text : '',
        pictureCaption: typeof raw.pictureCaption === 'string' ? raw.pictureCaption : '',
        videoCaption: typeof raw.videoCaption === 'string' ? raw.videoCaption : '',
        videoTrimStart: Math.max(0, Number(raw.videoTrimStart ?? mediaByType.video?.trimStart) || 0),
        videoTrimEnd: Math.max(0, Number(raw.videoTrimEnd ?? mediaByType.video?.trimEnd) || 0),
        videoMuted: Boolean(raw.videoMuted ?? mediaByType.video?.muted),
        mimetype: typeof raw.mimetype === 'string' ? raw.mimetype : '',
        ptt,
        gifPlayback: Boolean(raw.gifPlayback),
        fileName: typeof raw.fileName === 'string' ? raw.fileName : '',
        packname: typeof raw.packname === 'string' ? raw.packname : '',
        author: typeof raw.author === 'string' ? raw.author : '',
        updatedAt: Number(raw.updatedAt) || 0,
    };
}

function loadState() {
    try {
        if (fs.existsSync(DATA_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
            return normalizeMentionConfig(parsed);
        }
    } catch (e) {}
    return { ...DEFAULT_CONFIG };
}

function writeConfigDiskOnly(normalized) {
    try {
        fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
        fs.writeFileSync(DATA_PATH, JSON.stringify(normalized, null, 2));
    } catch (e) {}
}

async function resolveTargetUserId(userIdOverride = null) {
    if (userIdOverride) {
        activeUserId = userIdOverride;
        return userIdOverride;
    }
    if (process.env.USER_ID) {
        activeUserId = process.env.USER_ID;
        return process.env.USER_ID;
    }
    if (activeUserId) return activeUserId;
    if (langManager && typeof langManager.resolveTargetUserId === 'function') {
        const found = await langManager.resolveTargetUserId().catch(() => null);
        if (found) {
            activeUserId = found;
            return found;
        }
    }
    return null;
}

async function deleteSupabaseStorageObject(mediaPath) {
    const cleanPath = String(mediaPath || '').replace(/^\/+/, '');
    if (!cleanPath) return;
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    if (!supabaseUrl || !supabaseKey) return;
    const bucket = cleanPath.includes('/vid_') ? 'stickers' : 'mention-media';

    try {
        await fetch(
            `${supabaseUrl}/storage/v1/object/${bucket}/${encodeURIComponent(cleanPath)}`,
            {
                method: 'DELETE',
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
            }
        );
    } catch (e) {
        console.warn('mention storage delete failed:', e?.message || e);
    }
}

async function pushMentionToSupabase(normalized, userIdOverride = null) {
    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(userIdOverride);
    if (!supabaseUrl || !supabaseKey || !userId) return;

    try {
        const getRes = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            {
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
            }
        );
        if (!getRes.ok) return;
        const rows = await getRes.json();
        const existingControls =
            rows?.[0]?.bot_controls && typeof rows[0].bot_controls === 'object'
                ? rows[0].bot_controls
                : {};
        const existingCfg =
            existingControls.mentionConfig && typeof existingControls.mentionConfig === 'object'
                ? existingControls.mentionConfig
                : {};

        const incomingTs = Number(normalized.updatedAt) || Date.now();
        const existingTs = Number(existingCfg.updatedAt) || 0;
        if (existingTs > incomingTs) return;

        const mediaType = normalized.mediaType || toDashboardMediaType(normalized.type, normalized.ptt);
        const slotAudioUrl = normalized.audioUrl || '';
        const source = normalizeSource(normalized.source);
        const mergedMediaByType = {
            ...normalizeMediaByType(existingCfg.mediaByType),
            ...normalizeMediaByType(normalized.mediaByType),
            [mediaType]: sanitizeMediaSlot({
                source,
                presetStickerId: source === 'preset' ? (normalized.presetStickerId || '') : '',
                mediaUrl: normalized.mediaUrl || '',
                audioUrl: slotAudioUrl,
                hasAudio: Boolean(normalized.hasAudio || slotAudioUrl),
                mediaPath: normalized.mediaPath || '',
                mimeType: normalized.mimetype || '',
                fileName: normalized.fileName || (normalized.assetPath ? path.basename(normalized.assetPath) : ''),
                trimStart: mediaType === 'video' ? normalized.videoTrimStart : 0,
                trimEnd: mediaType === 'video' ? normalized.videoTrimEnd : 0,
                muted: mediaType === 'video' ? normalized.videoMuted : false,
                fromWhatsApp: Boolean(normalized.fromWhatsApp),
            }),
        };

        const mentionConfigPayload = {
            ...existingCfg,
            enabled: Boolean(normalized.enabled),
            dmEnabled: normalized.dmEnabled !== undefined ? Boolean(normalized.dmEnabled) : true,
            groupDirectEnabled:
                normalized.groupDirectEnabled !== undefined ? Boolean(normalized.groupDirectEnabled) : true,
            groupAllEnabled:
                normalized.groupAllEnabled !== undefined ? Boolean(normalized.groupAllEnabled) : true,
            random: Boolean(normalized.random),
            stickerRandom: Boolean(normalized.stickerRandom),
            fromWhatsApp: Boolean(normalized.fromWhatsApp),
            mediaType,
            mediaByType: mergedMediaByType,
            text: typeof normalized.text === 'string' ? normalized.text : (existingCfg.text || ''),
            pictureCaption:
                typeof normalized.pictureCaption === 'string'
                    ? normalized.pictureCaption
                    : (existingCfg.pictureCaption || ''),
            videoCaption:
                typeof normalized.videoCaption === 'string'
                    ? normalized.videoCaption
                    : (existingCfg.videoCaption || ''),
            videoTrimStart: Number(normalized.videoTrimStart) || 0,
            videoTrimEnd: Number(normalized.videoTrimEnd) || 0,
            videoMuted: Boolean(normalized.videoMuted),
            source,
            presetStickerId: source === 'preset' ? (normalized.presetStickerId || '') : '',
            mediaUrl: normalized.mediaUrl || '',
            audioUrl: slotAudioUrl,
            hasAudio: Boolean(normalized.hasAudio || slotAudioUrl),
            mediaPath: normalized.mediaPath || '',
            mimeType: normalized.mimetype || '',
            fileName: normalized.fileName || (normalized.assetPath ? path.basename(normalized.assetPath) : ''),
            assetPath: source === 'own' ? '' : (normalized.assetPath || ''),
            type: normalized.type || 'text',
            ptt: Boolean(normalized.ptt),
            gifPlayback: Boolean(normalized.gifPlayback),
            packname: normalized.packname || existingCfg.packname || '',
            author: normalized.author || existingCfg.author || '',
            updatedAt: incomingTs,
        };

        const nextControls = {
            ...existingControls,
            mention: Boolean(normalized.enabled),
            mentionConfig: mentionConfigPayload,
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

        if (existingCfg.mediaPath && existingCfg.mediaPath !== mentionConfigPayload.mediaPath) {
            await deleteSupabaseStorageObject(existingCfg.mediaPath);
        }
    } catch (e) {
        console.error('mention push error:', e.message);
    }
}

function saveState(nextConfig, userIdOverride = null) {
    const normalized = normalizeMentionConfig({
        ...nextConfig,
        updatedAt: Number(nextConfig?.updatedAt) || Date.now(),
    });
    writeConfigDiskOnly(normalized);
    lastRemoteSyncAt = Date.now();
    pushMentionToSupabase(normalized, userIdOverride).catch(() => {});
    return normalized;
}

async function syncMentionFromSupabaseIfAvailable(sock = null, force = false) {
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }

    const localCfg = loadState();
    const isStale = Date.now() - lastRemoteSyncAt > REMOTE_SYNC_TTL_MS;
    if (!force && !isStale) {
        return localCfg;
    }
    lastRemoteSyncAt = Date.now();

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    const userId = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (!supabaseUrl || !supabaseKey || !userId) return localCfg;

    try {
        const res = await fetch(
            `${supabaseUrl}/rest/v1/user_settings?user_id=eq.${encodeURIComponent(userId)}&select=bot_controls`,
            {
                cache: 'no-store',
                headers: {
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                    'Cache-Control': 'no-cache',
                },
            }
        );
        if (!res.ok) return localCfg;
        const rows = await res.json();
        const remoteControls = rows?.[0]?.bot_controls;
        if (!remoteControls || typeof remoteControls !== 'object') return localCfg;

        const remoteMention =
            remoteControls.mentionConfig && typeof remoteControls.mentionConfig === 'object'
                ? remoteControls.mentionConfig
                : {};

        const remoteTs = Number(remoteMention.updatedAt) || 0;
        const localTs = Number(localCfg.updatedAt) || 0;
        const remoteEnabled =
            typeof remoteControls.mention === 'boolean'
                ? remoteControls.mention
                : typeof remoteMention.enabled === 'boolean'
                    ? remoteMention.enabled
                    : localCfg.enabled;

        const remoteDmEnabled =
            typeof remoteMention.dmEnabled === 'boolean' ? remoteMention.dmEnabled : localCfg.dmEnabled;
        const remoteGroupDirectEnabled =
            typeof remoteMention.groupDirectEnabled === 'boolean'
                ? remoteMention.groupDirectEnabled
                : localCfg.groupDirectEnabled;
        const remoteGroupAllEnabled =
            typeof remoteMention.groupAllEnabled === 'boolean'
                ? remoteMention.groupAllEnabled
                : localCfg.groupAllEnabled;

        if (
            remoteTs < localTs &&
            remoteEnabled === localCfg.enabled &&
            remoteDmEnabled === localCfg.dmEnabled &&
            remoteGroupDirectEnabled === localCfg.groupDirectEnabled &&
            remoteGroupAllEnabled === localCfg.groupAllEnabled
        ) {
            return localCfg;
        }

        const remoteMediaType = toDashboardMediaType(
            remoteMention.mediaType || remoteMention.type || 'text',
            Boolean(remoteMention.ptt)
        );
        const remotePtt = remoteMediaType === 'voice_note' || Boolean(remoteMention.ptt);
        const mergedMediaByType = {
            ...normalizeMediaByType(localCfg.mediaByType),
            ...normalizeMediaByType(remoteMention.mediaByType),
        };
        const activeSlot = mergedMediaByType[remoteMediaType] || {};
        const remoteSource = normalizeSource(activeSlot.source || remoteMention.source);
        const mediaTypeChanged = remoteMediaType !== localCfg.mediaType;
        const resolvedAudioUrl =
            activeSlot.audioUrl ?? remoteMention.audioUrl ?? localCfg.audioUrl ?? '';

        const normalizedRemote = normalizeMentionConfig({
            ...DEFAULT_CONFIG,
            enabled: remoteEnabled,
            dmEnabled: remoteDmEnabled,
            groupDirectEnabled: remoteGroupDirectEnabled,
            groupAllEnabled: remoteGroupAllEnabled,
            random: Boolean(remoteMention.random),
            stickerRandom: Boolean(remoteMention.stickerRandom),
            fromWhatsApp: Boolean(remoteMention.fromWhatsApp ?? activeSlot.fromWhatsApp),
            mediaType: remoteMediaType,
            mediaByType: mergedMediaByType,
            type: toBotType(remoteMediaType, remotePtt),
            ptt: remotePtt,
            source: remoteSource,
            presetStickerId:
                remoteSource === 'preset'
                    ? (activeSlot.presetStickerId || remoteMention.presetStickerId || '')
                    : '',
            mediaUrl: activeSlot.mediaUrl ?? remoteMention.mediaUrl ?? '',
            audioUrl: resolvedAudioUrl,
            hasAudio: Boolean(activeSlot.hasAudio || remoteMention.hasAudio || resolvedAudioUrl),
            mediaPath: activeSlot.mediaPath ?? remoteMention.mediaPath ?? '',
            text: typeof remoteMention.text === 'string' ? remoteMention.text : (localCfg.text || ''),
            pictureCaption:
                typeof remoteMention.pictureCaption === 'string'
                    ? remoteMention.pictureCaption
                    : (localCfg.pictureCaption || ''),
            videoCaption:
                typeof remoteMention.videoCaption === 'string'
                    ? remoteMention.videoCaption
                    : (localCfg.videoCaption || ''),
            videoTrimStart: Number(remoteMention.videoTrimStart ?? mergedMediaByType.video?.trimStart) || 0,
            videoTrimEnd: Number(remoteMention.videoTrimEnd ?? mergedMediaByType.video?.trimEnd) || 0,
            videoMuted: Boolean(remoteMention.videoMuted ?? mergedMediaByType.video?.muted),
            mimetype:
                activeSlot.mimeType || remoteMention.mimeType || remoteMention.mimetype || '',
            gifPlayback: Boolean(remoteMention.gifPlayback),
            fileName: activeSlot.fileName || remoteMention.fileName || '',
            packname: remoteMention.packname || localCfg.packname || '',
            author: remoteMention.author || localCfg.author || '',
            assetPath:
                remoteSource === 'preset' || remoteSource === 'own' || mediaTypeChanged
                    ? ''
                    : (remoteMention.assetPath || localCfg.assetPath || ''),
            updatedAt: remoteTs || Date.now(),
        });

        if (JSON.stringify(localCfg) !== JSON.stringify(normalizedRemote)) {
            writeConfigDiskOnly(normalizedRemote);
        }
        return normalizedRemote;
    } catch (e) {
        console.error('mention sync error:', e.message);
    }

    return localCfg;
}

async function forceSyncMentionNow(sock = null, incomingMentionConfig = null) {
    if (sock?.slotMeta?.userId) {
        activeUserId = sock.slotMeta.userId;
    }
    if (incomingMentionConfig && typeof incomingMentionConfig === 'object') {
        const localCfg = loadState();
        const incomingTs = Number(incomingMentionConfig.updatedAt) || Date.now();
        const localTs = Number(localCfg.updatedAt) || 0;
        if (incomingTs >= localTs) {
            const mediaType = toDashboardMediaType(
                incomingMentionConfig.mediaType || incomingMentionConfig.type || 'text',
                Boolean(incomingMentionConfig.ptt)
            );
            const ptt = mediaType === 'voice_note' || Boolean(incomingMentionConfig.ptt);
            const mergedMediaByType = {
                ...normalizeMediaByType(localCfg.mediaByType),
                ...normalizeMediaByType(incomingMentionConfig.mediaByType),
            };
            const activeSlot = mergedMediaByType[mediaType] || {};
            const source = normalizeSource(activeSlot.source || incomingMentionConfig.source);
            const resolvedAudioUrl =
                incomingMentionConfig.audioUrl ?? activeSlot.audioUrl ?? localCfg.audioUrl ?? '';
            const merged = normalizeMentionConfig({
                ...localCfg,
                ...incomingMentionConfig,
                dmEnabled:
                    typeof incomingMentionConfig.dmEnabled === 'boolean'
                        ? incomingMentionConfig.dmEnabled
                        : localCfg.dmEnabled,
                groupDirectEnabled:
                    typeof incomingMentionConfig.groupDirectEnabled === 'boolean'
                        ? incomingMentionConfig.groupDirectEnabled
                        : localCfg.groupDirectEnabled,
                groupAllEnabled:
                    typeof incomingMentionConfig.groupAllEnabled === 'boolean'
                        ? incomingMentionConfig.groupAllEnabled
                        : localCfg.groupAllEnabled,
                random: Boolean(incomingMentionConfig.random),
                stickerRandom: Boolean(incomingMentionConfig.stickerRandom),
                fromWhatsApp: Boolean(incomingMentionConfig.fromWhatsApp ?? activeSlot.fromWhatsApp),
                mediaType,
                type: toBotType(mediaType, ptt),
                ptt,
                source,
                mediaUrl: activeSlot.mediaUrl ?? incomingMentionConfig.mediaUrl ?? '',
                audioUrl: resolvedAudioUrl,
                hasAudio: Boolean(
                    incomingMentionConfig.hasAudio || activeSlot.hasAudio || resolvedAudioUrl
                ),
                mediaPath: activeSlot.mediaPath ?? incomingMentionConfig.mediaPath ?? '',
                videoTrimStart: Number(incomingMentionConfig.videoTrimStart ?? mergedMediaByType.video?.trimStart) || 0,
                videoTrimEnd: Number(incomingMentionConfig.videoTrimEnd ?? mergedMediaByType.video?.trimEnd) || 0,
                videoMuted: Boolean(incomingMentionConfig.videoMuted ?? mergedMediaByType.video?.muted),
                mimetype:
                    incomingMentionConfig.mimeType ||
                    incomingMentionConfig.mimetype ||
                    activeSlot.mimeType ||
                    localCfg.mimetype ||
                    '',
                fileName: activeSlot.fileName || incomingMentionConfig.fileName || '',
                assetPath: source === 'own' ? '' : (incomingMentionConfig.assetPath || ''),
                mediaByType: mergedMediaByType,
                updatedAt: incomingTs,
            });
            writeConfigDiskOnly(merged);
            lastRemoteSyncAt = Date.now();
            if (
                merged.mediaType === 'sticker' &&
                merged.mediaUrl &&
                isVideoMedia(merged.mediaUrl, merged.mimetype)
            ) {
                const packname = String(merged.packname || botSettings?.packname || 'WALLYJAYTECH-MD').trim();
                const author = String(merged.author || botSettings?.author || 'Wally Jay').trim();
                fetchMediaBuffer(merged.mediaUrl, merged.updatedAt || 0)
                    .then((buf) => {
                        if (buf) {
                            return convertVideoBufferToWebpSticker(
                                buf,
                                merged.mediaUrl || merged.fileName,
                                packname,
                                author
                            );
                        }
                    })
                    .catch(() => {});
            }
            return merged;
        }
    }
    return syncMentionFromSupabaseIfAvailable(sock, true);
}

function applyRtlDirection(text, rtl = false) {
    if (!rtl || !text) return text;
    return String(text)
        .split('\n')
        .map((line) => (line.trim() ? `${RLM}${line}` : line))
        .join('\n');
}

function buildStyledMessage(sections, styleOverride = null, fontOverride = null, langCode = 'en') {
    const styleId = Number(styleOverride || getCurrentStyle() || 2);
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
            fullMessage += `◈──────────────────────◈\n           *${section.title}*\n◈──────────────────────◈\n\n`;
            for (const line of safeLines) fullMessage += `▤ ${line}\n`;
            fullMessage += `◈──────────────────────◈\n\n`;
        }
    }

    if (styleId === 1) {
        fullMessage += rtl
            ? `╮──◆「 *WALLYJAYTECH-MD* 」◆\n╯───★─☆─♪♪─◆`
            : `╭──◆「 *WALLYJAYTECH-MD* 」◆\n╰───★─☆─♪♪─◆`;
    } else if (styleId === 2 || !styleId) {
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
    } else fullMessage += `◈──────────────────────◈\n           *WALLYJAYTECH-MD*\n◈──────────────────────◈`;

    try {
        const fontId = Number(fontOverride || getCurrentFont() || 1);
        fullMessage = fullMessage
            .split(/(https?:\/\/\S+)/g)
            .map((part, i) => (i % 2 === 1 ? part : applyFont(part, fontId)))
            .join('');
    } catch (e) {}

    return applyRtlDirection(fullMessage, rtl);
}

function wrapLine(text, maxLen = 36) {
    const rawLines = String(text || '').split(/\r?\n/);
    const lines = [];

    for (const raw of rawLines) {
        const clean = raw.replace(/\s+/g, ' ').trim();
        if (!clean) continue;
        if (clean.length <= maxLen) {
            lines.push(clean);
            continue;
        }

        const words = clean.split(' ');
        let current = '';

        for (const word of words) {
            if (word.length > maxLen) {
                if (current) {
                    lines.push(current);
                    current = '';
                }
                for (let i = 0; i < word.length; i += maxLen) {
                    lines.push(word.slice(i, i + maxLen));
                }
                continue;
            }
            const candidate = current ? `${current} ${word}` : word;
            if (candidate.length <= maxLen) {
                current = candidate;
            } else {
                lines.push(current);
                current = word;
            }
        }
        if (current) lines.push(current);
    }
    return lines.length ? lines : [''];
}

function pushWrappedField(lines, icon, label, value, maxLen = 36) {
    const prefix = `${icon} ${label}: `;
    const chunks = wrapLine(value, Math.max(12, maxLen - prefix.length));
    lines.push(`${prefix}${chunks[0]}`);
    for (let i = 1; i < chunks.length; i++) {
        lines.push(chunks[i]);
    }
}

function formatBoolWithSign(isOn, langCode = 'en') {
    const sign = isOn
        ? (getMentionText(langCode, 'onSign') || '✓')
        : (getMentionText(langCode, 'offSign') || '✕');
    const word = isOn
        ? getMentionText(langCode, 'on')
        : getMentionText(langCode, 'off');
    return `${sign} ${word}`;
}

function formatScopeSummary(cfg, langCode = 'en') {
    const active = [];
    if (cfg.dmEnabled) active.push(getMentionText(langCode, 'dmScope'));
    if (cfg.groupDirectEnabled) active.push(getMentionText(langCode, 'gcDirectScope'));
    if (cfg.groupAllEnabled) active.push(getMentionText(langCode, 'gcAllScope'));
    return active.length ? active.join(', ') : getMentionText(langCode, 'noneConfigured');
}

function formatAlreadyCard(title, statusLine, tipLine, langCode = 'en') {
    return buildStyledMessage(
        [
            {
                title: `⚠️ ${title}`,
                lines: [
                    ...wrapLine(statusLine, 36),
                    '',
                    ...wrapLine(`Tip: ${tipLine}`, 36),
                ],
            },
        ],
        null,
        null,
        langCode
    );
}

function formatUsageCard(title, detailLine, syntaxLine, langCode = 'en') {
    return buildStyledMessage(
        [
            {
                title: `⚠️ ${title}`,
                lines: [
                    ...wrapLine(detailLine, 36),
                    ...wrapLine(`• ${syntaxLine}`, 36),
                ],
            },
        ],
        null,
        null,
        langCode
    );
}

function getCommandListSection(langCode = 'en') {
    const cmd = getMentionText(langCode, 'cmdName');
    const setCmd = getMentionText(langCode, 'setCmdName');
    const onCmd = getMentionText(langCode, 'cmdOn');
    const offCmd = getMentionText(langCode, 'cmdOff');
    const statusCmd = getMentionText(langCode, 'cmdStatus');
    const resetCmd = getMentionText(langCode, 'cmdReset');
    const rndCmd = getMentionText(langCode, 'cmdRandom');
    const stkRndCmd = getMentionText(langCode, 'cmdStickerRandom');
    const typeCmd = getMentionText(langCode, 'cmdType');
    const picCapCmd = getMentionText(langCode, 'cmdPictureCaption');
    const vidCapCmd = getMentionText(langCode, 'cmdVideoCaption');
    const trimCmd = getMentionText(langCode, 'cmdTrim');
    const muteCmd = getMentionText(langCode, 'cmdMute');
    const packCmd = getMentionText(langCode, 'cmdPack');
    const authorCmd = getMentionText(langCode, 'cmdAuthor');
    const scopeCmd = getMentionText(langCode, 'cmdScope');
    const dmCmd = getMentionText(langCode, 'cmdDm');
    const gcMeCmd = getMentionText(langCode, 'cmdGcMe');
    const gcAllCmd = getMentionText(langCode, 'cmdGcAll');
    const nameHint = getMentionText(langCode, 'nameHint');
    const textHint = getMentionText(langCode, 'textHint');

    const tText = getMentionText(langCode, 'typeText');
    const tPic = getMentionText(langCode, 'typePicture');
    const tStk = getMentionText(langCode, 'typeSticker');
    const tAud = getMentionText(langCode, 'typeAudio');
    const tVoice = getMentionText(langCode, 'typeVoiceNote');
    const tVid = getMentionText(langCode, 'typeVideo');

    return {
        title: getMentionText(langCode, 'cmdsTitle'),
        lines: [
            `• .${cmd} ${onCmd}`,
            `• .${cmd} ${offCmd}`,
            `• .${cmd} ${scopeCmd} ${dmCmd}`,
            `• .${cmd} ${scopeCmd} ${gcMeCmd}`,
            `• .${cmd} ${scopeCmd} ${gcAllCmd}`,
            `• .${cmd} ${dmCmd} ${onCmd}`,
            `• .${cmd} ${dmCmd} ${offCmd}`,
            `• .${cmd} ${gcMeCmd} ${onCmd}`,
            `• .${cmd} ${gcMeCmd} ${offCmd}`,
            `• .${cmd} ${gcAllCmd} ${onCmd}`,
            `• .${cmd} ${gcAllCmd} ${offCmd}`,
            `• .${cmd} ${statusCmd}`,
            `• .${cmd} ${resetCmd}`,
            `• .${cmd} ${rndCmd} ${onCmd}`,
            `• .${cmd} ${rndCmd} ${offCmd}`,
            `• .${cmd} ${stkRndCmd} ${onCmd}`,
            `• .${cmd} ${stkRndCmd} ${offCmd}`,
            `• .${cmd} ${typeCmd} ${tText}`,
            `• .${cmd} ${typeCmd} ${tPic}`,
            `• .${cmd} ${typeCmd} ${tStk}`,
            `• .${cmd} ${typeCmd} ${tAud}`,
            `• .${cmd} ${typeCmd} ${tVoice}`,
            `• .${cmd} ${typeCmd} ${tVid}`,
            `• .${cmd} ${trimCmd} 0 10`,
            `• .${cmd} ${muteCmd} ${onCmd}`,
            `• .${cmd} ${muteCmd} ${offCmd}`,
            `• .${cmd} ${packCmd} ${nameHint}`,
            `• .${cmd} ${authorCmd} ${nameHint}`,
            `• .${setCmd}`,
            `• .${setCmd} ${picCapCmd} ${textHint}`,
            `• .${setCmd} ${vidCapCmd} ${textHint}`,
        ],
    };
}

function formatStatusCard(config, includeCommands = false, langCode = 'en') {
    const cfg = normalizeMentionConfig(config);
    const noneLabel = getMentionText(langCode, 'noneConfigured');
    const mediaLabel = cfg.random
        ? getMentionText(langCode, 'randomPoolValue')
        : cfg.stickerRandom && cfg.mediaType === 'sticker'
            ? getMentionText(langCode, 'randomStickerValue')
            : cfg.fileName
                ? cfg.fileName
                : cfg.assetPath
                    ? path.basename(cfg.assetPath)
                    : cfg.presetStickerId ||
                      (cfg.mediaType === 'text' && cfg.text
                          ? getMentionText(langCode, 'customTextValue')
                          : noneLabel);

    const lines = [];
    pushWrappedField(lines, '⚡', getMentionText(langCode, 'status'), formatBoolWithSign(cfg.enabled, langCode));
    pushWrappedField(lines, '🎯', getMentionText(langCode, 'scope'), formatScopeSummary(cfg, langCode));
    pushWrappedField(lines, '💬', getMentionText(langCode, 'dmScope'), formatBoolWithSign(cfg.dmEnabled, langCode));
    pushWrappedField(lines, '👤', getMentionText(langCode, 'gcDirectScope'), formatBoolWithSign(cfg.groupDirectEnabled, langCode));
    pushWrappedField(lines, '👥', getMentionText(langCode, 'gcAllScope'), formatBoolWithSign(cfg.groupAllEnabled, langCode));
    pushWrappedField(lines, '🎲', getMentionText(langCode, 'randomPool'), formatBoolWithSign(cfg.random, langCode));
    pushWrappedField(lines, '🃏', getMentionText(langCode, 'stickerRandom'), formatBoolWithSign(cfg.stickerRandom, langCode));
    pushWrappedField(lines, '🧩', getMentionText(langCode, 'type'), cfg.random ? getMentionText(langCode, 'randomPoolValue') : getLocalizedMediaTypeLabel(cfg.mediaType, langCode));
    pushWrappedField(lines, '📎', getMentionText(langCode, 'media'), mediaLabel);
    pushWrappedField(lines, '💬', getMentionText(langCode, 'pictureCaption'), cfg.pictureCaption || noneLabel);
    pushWrappedField(lines, '💬', getMentionText(langCode, 'videoCaption'), cfg.videoCaption || noneLabel);
    pushWrappedField(lines, '✂️', getMentionText(langCode, 'trim'), `${cfg.videoTrimStart}s-${cfg.videoTrimEnd || MAX_VIDEO_TRIM_SECONDS}s`);
    pushWrappedField(
        lines,
        cfg.videoMuted ? '🔇' : '🔊',
        getMentionText(langCode, 'audio'),
        cfg.videoMuted
            ? `${getMentionText(langCode, 'offSign')} ${getMentionText(langCode, 'muted')}`
            : `${getMentionText(langCode, 'onSign')} ${getMentionText(langCode, 'on')}`
    );

    const sections = [{ title: getMentionText(langCode, 'settingsTitle'), lines }];
    if (includeCommands) sections.push(getCommandListSection(langCode));
    return buildStyledMessage(sections, null, null, langCode);
}

function sendMentionUpdatedCard(sock, chatId, message, updated, lineText, langCode) {
    const lines = [];
    pushWrappedField(lines, '⚡', getMentionText(langCode, 'status'), formatBoolWithSign(updated.enabled, langCode));
    pushWrappedField(lines, '🎯', getMentionText(langCode, 'scope'), formatScopeSummary(updated, langCode));
    pushWrappedField(lines, '🎲', getMentionText(langCode, 'randomPool'), formatBoolWithSign(updated.random, langCode));
    pushWrappedField(lines, '🃏', getMentionText(langCode, 'stickerRandom'), formatBoolWithSign(updated.stickerRandom, langCode));
    pushWrappedField(lines, '🧩', getMentionText(langCode, 'type'), getLocalizedMediaTypeLabel(updated.mediaType, langCode));

    return sock.sendMessage(
        chatId,
        {
            text: buildStyledMessage(
                [
                    {
                        title: `${getMentionText(langCode, 'onSign')} ${getMentionText(langCode, 'updatedTitle')}`,
                        lines: wrapLine(lineText, 36),
                    },
                    {
                        title: getMentionText(langCode, 'settingsTitle'),
                        lines,
                    },
                ],
                null,
                null,
                langCode
            ),
        },
        { quoted: message }
    );
}

function unwrapMessage(rawMessage) {
    let m = rawMessage;
    for (let i = 0; i < 4 && m && typeof m === 'object'; i++) {
        if (m.ephemeralMessage?.message) m = m.ephemeralMessage.message;
        else if (m.viewOnceMessage?.message) m = m.viewOnceMessage.message;
        else if (m.viewOnceMessageV2?.message) m = m.viewOnceMessageV2.message;
        else if (m.viewOnceMessageV2Extension?.message) m = m.viewOnceMessageV2Extension.message;
        else break;
    }
    return m || {};
}

function normalizeUserPart(jid) {
    return String(jid || '').split('@')[0].split(':')[0].trim();
}

async function getBotIdentifiers(sock) {
    const ids = new Set();
    const nums = new Set();

    const rawId = sock.user?.id || sock.user?.jid || '';
    const rawLid = sock.user?.lid || '';

    if (rawId) {
        const botNum = normalizeUserPart(rawId);
        ids.add(rawId);
        if (botNum) {
            nums.add(botNum);
            ids.add(`${botNum}@s.whatsapp.net`);
            ids.add(`${botNum}@whatsapp.net`);
        }
    }

    if (rawLid) {
        const botLidNum = normalizeUserPart(rawLid);
        ids.add(rawLid);
        if (botLidNum) {
            nums.add(botLidNum);
            ids.add(`${botLidNum}@lid`);
        }
    }

    return { ids, nums };
}

async function isJidMatchingBot(sock, chatId, jid, botIds, botNums) {
    if (!jid) return false;
    const str = String(jid);
    const userPart = normalizeUserPart(str);

    if (botIds.has(str) || botNums.has(userPart)) return true;

    if (str.endsWith('@lid')) {
        if (sock?.signalRepository?.lidMapping?.getPNForLID) {
            try {
                const pn = await sock.signalRepository.lidMapping.getPNForLID(str);
                if (botNums.has(normalizeUserPart(pn))) return true;
            } catch {}
        }
        if (String(chatId || '').endsWith('@g.us')) {
            try {
                const meta = await sock.groupMetadata(chatId);
                const match = (meta?.participants || []).find(
                    (p) => p.id === str || p.lid === str
                );
                const resolved = match?.phoneNumber || match?.jid || '';
                if (botNums.has(normalizeUserPart(resolved))) return true;
            } catch {}
        }
    }

    return false;
}

function resolveLocalAssetBuffer(assetPath) {
    if (!assetPath || typeof assetPath !== 'string') return null;
    const rootDir = path.resolve(path.join(__dirname, '..'));
    const candidate = path.resolve(path.join(rootDir, assetPath));
    if (!candidate.startsWith(rootDir)) return null;
    if (!fs.existsSync(candidate)) return null;
    const stat = fs.statSync(candidate);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MEDIA_BYTES) return null;
    return fs.readFileSync(candidate);
}

function resolvePresetStickerBuffer(mediaUrl) {
    if (!mediaUrl || typeof mediaUrl !== 'string') return null;
    let rel = '';
    if (mediaUrl.startsWith('/')) {
        rel = mediaUrl.replace(/^\/+/, '');
    } else if (/^https?:\/\//i.test(mediaUrl)) {
        try {
            rel = new URL(mediaUrl).pathname.replace(/^\/+/, '');
        } catch {
            return null;
        }
    } else {
        return null;
    }

    const root = path.resolve(PUBLIC_DIR);
    const candidate = path.resolve(path.join(root, rel));
    if (!candidate.startsWith(root) || !fs.existsSync(candidate)) return null;
    const stat = fs.statSync(candidate);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MEDIA_BYTES) return null;
    return fs.readFileSync(candidate);
}

async function fetchMediaBuffer(url, version = 0) {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;

    let targetUrl = trimmed;
    if (version) {
        try {
            const parsed = new URL(trimmed);
            parsed.searchParams.set('v', String(version));
            targetUrl = parsed.toString();
        } catch {}
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
        const res = await fetch(targetUrl, {
            signal: controller.signal,
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
        });
        if (!res.ok) return null;
        const len = Number(res.headers.get('content-length') || 0);
        if (len > MAX_MEDIA_BYTES) return null;
        const arrBuf = await res.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (!buf.length || buf.length > MAX_MEDIA_BYTES) return null;
        return buf;
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

function pickRandomConfiguredType(state) {
    const available = [];
    if (String(state.text || '').trim()) {
        available.push('text');
    }

    for (const t of ['picture', 'sticker', 'audio', 'voice_note', 'video']) {
        const slotUrl =
            state.mediaByType?.[t]?.mediaUrl ||
            (state.mediaType === t ? state.mediaUrl : '');
        const hasLocal =
            state.mediaType === t &&
            Boolean(state.assetPath) &&
            !state.assetPath.endsWith('.txt');
        const hasStickerRandom = t === 'sticker' && Boolean(state.stickerRandom);
        if (String(slotUrl || '').trim() || hasLocal || hasStickerRandom) {
            available.push(t);
        }
    }

    if (!available.length) return null;
    return available[Math.floor(Math.random() * available.length)];
}

async function listSupabaseBucketRecursive(supabaseUrl, supabaseKey, bucket, prefix = '', depth = 0) {
    if (depth > 3) return [];
    const results = [];
    try {
        const res = await fetch(
            `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/list/${encodeURIComponent(bucket)}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: supabaseKey,
                    Authorization: `Bearer ${supabaseKey}`,
                },
                body: JSON.stringify({ prefix, limit: 500, offset: 0 }),
            }
        );
        if (!res.ok) return [];
        const items = await res.json();
        if (!Array.isArray(items)) return [];

        for (const obj of items) {
            const name = String(obj?.name || '').trim();
            if (!name) continue;
            const fullPath = prefix ? `${prefix.replace(/\/+$/, '')}/${name}` : name;
            const isFolder = !obj?.metadata || obj?.id === null;
            if (isFolder) {
                const nested = await listSupabaseBucketRecursive(
                    supabaseUrl,
                    supabaseKey,
                    bucket,
                    fullPath,
                    depth + 1
                );
                results.push(...nested);
            } else {
                results.push({ name: fullPath, obj });
            }
        }
    } catch {}
    return results;
}

async function pickRandomStickerFromDisk(state = {}) {
    const pool = [];
    const seen = new Set();

    const addEntry = (entry) => {
        if (!entry?.url || seen.has(entry.url)) return;
        seen.add(entry.url);
        pool.push(entry);
    };

    const { url: supabaseUrl, key: supabaseKey } = getSupabaseCredentials();
    if (supabaseUrl && supabaseKey) {
        const allObjects = await listSupabaseBucketRecursive(
            supabaseUrl,
            supabaseKey,
            'stickers',
            '',
            0
        );
        const nameSet = new Set(allObjects.map((x) => x.name));

        for (const { name } of allObjects) {
            if (!/\.(webp|webm|mp4)$/i.test(name)) continue;
            if (name.endsWith('_audio.ogg') || name.endsWith('_audio.webm')) continue;
            const pubUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/stickers/${name}`;
            const audioName = name.replace(/\.(webp|webm|mp4)$/i, '_audio.ogg');
            const hasAudioObj = nameSet.has(audioName);
            addEntry({
                url: pubUrl,
                fileName: path.basename(name),
                mediaPath: name,
                source: name.includes('/') ? 'own' : 'preset',
                audioUrl: hasAudioObj
                    ? `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/stickers/${audioName}`
                    : '',
            });
        }
    }

    const cacheDir = path.join(os.tmpdir(), 'wjt-mention-stickers');
    try {
        const ownCachePath = path.join(cacheDir, 'own_stickers_cache.json');
        if (fs.existsSync(ownCachePath)) {
            const ownList = JSON.parse(fs.readFileSync(ownCachePath, 'utf8'));
            if (Array.isArray(ownList)) {
                for (const s of ownList) addEntry(s);
            }
        }
    } catch {}

    try {
        const publicStickersDir = path.join(PUBLIC_DIR, 'stickers');
        if (fs.existsSync(publicStickersDir)) {
            const files = fs.readdirSync(publicStickersDir).filter((f) => /\.(webp|webm|mp4)$/i.test(f));
            for (const f of files.slice(0, 500)) {
                addEntry({ url: `/stickers/${f}`, fileName: f, source: 'preset' });
            }
        }
    } catch {}

    const activeSlot = state?.mediaByType?.sticker;
    if (activeSlot?.mediaUrl) addEntry(activeSlot);

    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)];
}

async function resolveMediaBuffer(state, mediaType) {
    const slot = state.mediaByType?.[mediaType] || {};
    const isSameAsActive = state.mediaType === mediaType;
    const source = normalizeSource(slot.source || (isSameAsActive ? state.source : 'custom'));
    const mediaUrl = slot.mediaUrl || (isSameAsActive ? state.mediaUrl : '') || '';

    if (source === 'preset' && mediaType === 'sticker') {
        const localPreset = resolvePresetStickerBuffer(mediaUrl);
        if (localPreset) return localPreset;
    }

    if (mediaUrl) {
        const urlBuf = await fetchMediaBuffer(mediaUrl, state.updatedAt || 0);
        if (urlBuf) return urlBuf;
        if (source === 'own') return null;
    }

    if (source === 'own' || !isSameAsActive) return null;

    return resolveLocalAssetBuffer(state.assetPath);
}

async function resolveStickerAudioBuffer(state) {
    const slot = state.mediaByType?.sticker || {};
    const isSameAsActive = state.mediaType === 'sticker';
    const source = normalizeSource(slot.source || (isSameAsActive ? state.source : 'custom'));
    const mediaUrl = slot.mediaUrl || (isSameAsActive ? state.mediaUrl : '') || '';
    const presetId = slot.presetStickerId || (isSameAsActive ? state.presetStickerId : '') || '';
    const candidates = [
        slot.audioUrl,
        isSameAsActive ? state.audioUrl : '',
        source === 'preset' ? deriveStickerAudioUrl(mediaUrl, presetId) : '',
    ].filter((u) => u && isCompatibleAudioUrl(u));

    for (const candidateUrl of candidates) {
        const buf = await fetchMediaBuffer(candidateUrl, 0);
        if (buf && buf.length > 512) {
            return { buf, url: candidateUrl };
        }
    }

    if (source === 'own') return null;

    const fileName = slot.fileName || (isSameAsActive ? state.fileName : '') || '';
    const baseName = fileName
        ? fileName.replace(/\.(webp|webm|mp4)$/i, '')
        : presetId
            ? (presetId.startsWith('wjt_') ? presetId : `wjt_${presetId}`)
            : '';

    if (baseName) {
        for (const ext of ['ogg', 'm4a', 'mp3']) {
            const localAudio = resolveLocalAssetBuffer(
                path.join('assets', 'stickers', `${baseName}.${ext}`)
            );
            if (localAudio && localAudio.length > 512) {
                return { buf: localAudio, url: `${baseName}.${ext}` };
            }
        }
    }

    return null;
}

async function tryRelayAudioSticker(
    sock,
    chatId,
    quotedMsg,
    stickerBuf,
    audioBuf,
    audioMime = 'audio/ogg; codecs=opus'
) {
    if (!isWebpBuffer(stickerBuf)) return false;
    if (
        typeof sock?.relayMessage !== 'function' ||
        typeof prepareWAMessageMedia !== 'function' ||
        typeof generateWAMessageFromContent !== 'function' ||
        !sock?.user?.id
    ) {
        return false;
    }

    const stickerMedia = await prepareWAMessageMedia(
        { sticker: stickerBuf },
        { upload: sock.waUploadToServer }
    );
    const audioMedia = await prepareWAMessageMedia(
        { audio: audioBuf, mimetype: audioMime, ptt: false },
        { upload: sock.waUploadToServer }
    );

    const stickerMessage = stickerMedia?.stickerMessage;
    const audioMessage = audioMedia?.audioMessage;
    if (!stickerMessage || !audioMessage) return false;

    const messageContent = proto?.Message?.fromObject
        ? proto.Message.fromObject({
              stickerMessage: { ...stickerMessage, audioMessage },
          })
        : { stickerMessage: { ...stickerMessage, audioMessage } };

    const waMsg = generateWAMessageFromContent(chatId, messageContent, {
        userJid: sock.user.id,
        quoted: quotedMsg,
    });
    await sock.relayMessage(chatId, waMsg.message, { messageId: waMsg.key.id });
    return true;
}

async function handleMentionDetection(sock, chatId, message) {
    try {
        const state = await syncMentionFromSupabaseIfAvailable(sock, false);
        const { ids: botIds, nums: botNums } = await getBotIdentifiers(sock);
        if (!botNums.size) return;

        const msg = unwrapMessage(message.message);

        const contexts = [
            message.message?.extendedTextMessage?.contextInfo,
            message.message?.imageMessage?.contextInfo,
            message.message?.videoMessage?.contextInfo,
            msg.extendedTextMessage?.contextInfo,
            msg.imageMessage?.contextInfo,
            msg.videoMessage?.contextInfo,
            msg.documentMessage?.contextInfo,
            msg.documentWithCaptionMessage?.message?.documentMessage?.contextInfo,
            msg.stickerMessage?.contextInfo,
            msg.audioMessage?.contextInfo,
            msg.buttonsResponseMessage?.contextInfo,
            msg.listResponseMessage?.contextInfo,
        ].filter(Boolean);

        const mentioned = [];
        for (const c of contexts) {
            if (Array.isArray(c.mentionedJid)) {
                mentioned.push(...c.mentionedJid);
            }
        }
        if (Array.isArray(message.message?.extendedTextMessage?.mentionedJid)) {
            mentioned.push(...message.message.extendedTextMessage.mentionedJid);
        }
        if (Array.isArray(msg.extendedTextMessage?.mentionedJid)) {
            mentioned.push(...msg.extendedTextMessage.mentionedJid);
        }
        if (Array.isArray(msg.mentionedJid)) {
            mentioned.push(...msg.mentionedJid);
        }

        if (message.key?.fromMe) return;
        if (!state.enabled) return;

        const isGroup = String(chatId || '').endsWith('@g.us');
        let isDirectMention = false;

        if (mentioned.length > 0) {
            for (const jid of mentioned) {
                if (await isJidMatchingBot(sock, chatId, jid, botIds, botNums)) {
                    isDirectMention = true;
                    break;
                }
            }
        }

        const rawText = String(
            msg.conversation ||
            msg.extendedTextMessage?.text ||
            msg.imageMessage?.caption ||
            msg.videoMessage?.caption ||
            msg.documentMessage?.caption ||
            ''
        );

        if (!isDirectMention && rawText) {
            const compact = rawText.replace(/\s+/g, '');
            for (const num of botNums) {
                const re = new RegExp(`@${num}\\b`);
                if (re.test(compact)) {
                    isDirectMention = true;
                    break;
                }
            }
        }

        let isGroupAllMention = false;
        if (isGroup) {
            const hasMentionAllKeyword = /(?:^|\s)@(?:all|everyone|here)\b/i.test(rawText);

            let isBulkGroupMention = false;
            if (mentioned.length >= 3 && typeof sock?.groupMetadata === 'function') {
                try {
                    const meta = await sock.groupMetadata(chatId);
                    const totalParticipants = (meta?.participants || []).length;
                    if (totalParticipants > 0 && mentioned.length >= totalParticipants - 1) {
                        isBulkGroupMention = true;
                    }
                } catch {}
            }

            if (hasMentionAllKeyword || isBulkGroupMention) {
                isGroupAllMention = true;
            }
        }

        let shouldReply = false;
        if (!isGroup && isDirectMention && state.dmEnabled) {
            shouldReply = true;
        } else if (isGroup) {
            if (isGroupAllMention && state.groupAllEnabled) {
                shouldReply = true;
            } else if (isDirectMention && !isGroupAllMention && state.groupDirectEnabled) {
                shouldReply = true;
            }
        }

        if (!shouldReply) return;

        let mediaType = state.mediaType || toDashboardMediaType(state.type, state.ptt);
        if (state.random) {
            const picked = pickRandomConfiguredType(state);
            if (!picked) return;
            mediaType = picked;
        }

        if (mediaType === 'text') {
            let textToSend = typeof state.text === 'string' ? state.text.trim() : '';
            if (!textToSend && state.assetPath && state.assetPath.endsWith('.txt')) {
                const txtBuf = resolveLocalAssetBuffer(state.assetPath);
                if (txtBuf) textToSend = txtBuf.toString('utf8').trim();
            }
            if (!textToSend) return;
            await sock.sendMessage(chatId, { text: textToSend }, { quoted: message });
            return;
        }

        let resolvedState = state;
        if (mediaType === 'sticker' && state.stickerRandom) {
            const pickedSticker = await pickRandomStickerFromDisk(state);
            if (pickedSticker?.url) {
                resolvedState = {
                    ...state,
                    source: pickedSticker.source || 'preset',
                    mediaUrl: pickedSticker.url,
                    audioUrl: pickedSticker.audioUrl || '',
                    hasAudio: Boolean(pickedSticker.audioUrl),
                    fileName: pickedSticker.fileName || '',
                    mediaByType: {
                        ...state.mediaByType,
                        sticker: {
                            ...(state.mediaByType?.sticker || {}),
                            source: pickedSticker.source || 'preset',
                            mediaUrl: pickedSticker.url,
                            audioUrl: pickedSticker.audioUrl || '',
                            hasAudio: Boolean(pickedSticker.audioUrl),
                            fileName: pickedSticker.fileName || '',
                        },
                    },
                };
            }
        }

        const mediaBuf = await resolveMediaBuffer(resolvedState, mediaType);
        if (!mediaBuf) return;

        const isSameAsActive = resolvedState.mediaType === mediaType;
        const slot = resolvedState.mediaByType?.[mediaType] || {};
        const mediaUrl = slot.mediaUrl || (isSameAsActive ? resolvedState.mediaUrl : '') || '';
        const mimeType = slot.mimeType || (isSameAsActive ? resolvedState.mimetype : '') || '';
        const fileName = slot.fileName || (isSameAsActive ? resolvedState.fileName : '') || '';

        if (mediaType === 'sticker') {
            let stickerBuf = mediaBuf;
            const packname = String(resolvedState.packname || botSettings?.packname || 'WALLYJAYTECH-MD').trim();
            const author = String(resolvedState.author || botSettings?.author || 'Wally Jay').trim();

            if (isVideoMedia(mediaUrl, mimeType) || !isWebpBuffer(mediaBuf)) {
                const converted = await convertVideoBufferToWebpSticker(
                    mediaBuf,
                    mediaUrl || fileName,
                    packname,
                    author
                );
                if (!converted) {
                    console.warn('[mention] Could not convert Own video to WebP sticker.');
                    return;
                }
                stickerBuf = converted;
            } else {
                stickerBuf = await addStickerExif(mediaBuf, packname, author);
            }

            const audioAsset = await resolveStickerAudioBuffer(resolvedState);
            let audioBuf = audioAsset?.buf || null;
            let audioMime = audioAsset
                ? resolveAudioMime(audioAsset.url, '')
                : 'audio/ogg; codecs=opus';

            if (audioBuf && !isOggBuffer(audioBuf)) {
                const convertedAudio = await convertAudioBufferToOpusOgg(
                    audioBuf,
                    audioAsset?.url || `${mediaUrl}_audio`
                );
                audioBuf = convertedAudio;
                audioMime = 'audio/ogg; codecs=opus';
            } else if (!audioBuf && (slot.hasAudio || (isSameAsActive && resolvedState.hasAudio)) && isVideoMedia(mediaUrl, mimeType)) {
                const convertedAudio = await convertAudioBufferToOpusOgg(
                    mediaBuf,
                    `${mediaUrl}_vid_audio`
                );
                audioBuf = convertedAudio;
                audioMime = 'audio/ogg; codecs=opus';
            }

            if (audioBuf && isWebpBuffer(stickerBuf)) {
                try {
                    const relayed = await tryRelayAudioSticker(
                        sock,
                        chatId,
                        message,
                        stickerBuf,
                        audioBuf,
                        audioMime
                    );
                    if (relayed) return;
                } catch (relayErr) {
                    console.warn(
                        '[mention] audioStickerMessage relay failed, falling back:',
                        relayErr?.message || relayErr
                    );
                }
            }

            const sentSticker = await sock.sendMessage(
                chatId,
                { sticker: stickerBuf },
                { quoted: message }
            );
            if (audioBuf) {
                await sock.sendMessage(
                    chatId,
                    { audio: audioBuf, mimetype: audioMime, ptt: false },
                    { quoted: sentSticker || message }
                );
            }
            return;
        }

        if (mediaType === 'picture') {
            const packname = String(resolvedState.packname || botSettings?.packname || 'WALLYJAYTECH-MD').trim();
            const author = String(resolvedState.author || botSettings?.author || 'Wally Jay').trim();
            const finalImgBuf = await processPictureMentionBuffer(mediaBuf, {
                cacheKey: mediaUrl || fileName || String(resolvedState.updatedAt || 0),
                packname,
                author,
            });
            const payload = { image: finalImgBuf };
            const caption = String(resolvedState.pictureCaption || '').trim();
            if (caption) payload.caption = caption;
            await sock.sendMessage(chatId, payload, { quoted: message });
            return;
        }

        if (mediaType === 'video') {
            const packname = String(resolvedState.packname || botSettings?.packname || 'WALLYJAYTECH-MD').trim();
            const author = String(resolvedState.author || botSettings?.author || 'Wally Jay').trim();
            const trimStart = Number(slot.trimStart ?? resolvedState.videoTrimStart) || 0;
            const trimEnd = Number(slot.trimEnd ?? resolvedState.videoTrimEnd) || 0;
            const muted = Boolean(slot.muted ?? resolvedState.videoMuted);
            const finalVideoBuf = await processVideoMentionBuffer(mediaBuf, {
                cacheKey: mediaUrl || fileName || String(resolvedState.updatedAt || 0),
                start: trimStart,
                end: trimEnd,
                muted,
                packname,
                author,
            });
            const payload = { video: finalVideoBuf };
            if (resolvedState.gifPlayback) payload.gifPlayback = true;
            const caption = String(resolvedState.videoCaption || '').trim();
            if (caption) payload.caption = caption;
            await sock.sendMessage(chatId, payload, { quoted: message });
            return;
        }

        if (mediaType === 'voice_note') {
            let voiceBuf = mediaBuf;
            if (!isOggBuffer(voiceBuf)) {
                const converted = await convertAudioBufferToOpusOgg(
                    voiceBuf,
                    `${mediaUrl || fileName || 'vn'}_${resolvedState.updatedAt || 0}`
                );
                if (converted) voiceBuf = converted;
            }
            await sock.sendMessage(
                chatId,
                {
                    audio: voiceBuf,
                    mimetype: 'audio/ogg; codecs=opus',
                    ptt: true,
                },
                { quoted: message }
            );
            return;
        }

        if (mediaType === 'audio') {
            await sock.sendMessage(
                chatId,
                {
                    audio: mediaBuf,
                    mimetype: resolveAudioMime(mediaUrl || fileName, mimeType || 'audio/mpeg'),
                    ptt: false,
                },
                { quoted: message }
            );
            return;
        }

        if (resolvedState.type === 'document' || resolvedState.type === 'file') {
            await sock.sendMessage(
                chatId,
                {
                    document: mediaBuf,
                    mimetype: mimeType || 'application/octet-stream',
                    fileName: fileName || path.basename(resolvedState.assetPath || 'file.bin'),
                },
                { quoted: message }
            );
        }
    } catch (err) {
        console.error('handleMentionDetection error:', err);
    }
}

function cleanupCustomMentionFiles(stateBefore) {
    try {
        fs.mkdirSync(ASSETS_DIR, { recursive: true });
        for (const f of fs.readdirSync(ASSETS_DIR)) {
            if (f.startsWith('mention_custom.')) {
                try { fs.unlinkSync(path.join(ASSETS_DIR, f)); } catch {}
            }
        }
        if (
            stateBefore?.assetPath &&
            stateBefore.assetPath.startsWith('assets/') &&
            !stateBefore.assetPath.endsWith('mention_default.webp')
        ) {
            const prevPath = path.join(__dirname, '..', stateBefore.assetPath);
            if (fs.existsSync(prevPath)) {
                try { fs.unlinkSync(prevPath); } catch {}
            }
        }
    } catch (e) {
        console.warn('cleanup previous assets failed:', e?.message || e);
    }
}

function parseBoolArg(token, langCode = 'en') {
    const resolved = resolveMentionSubcommand(token, langCode);
    if (resolved === 'on') return true;
    if (resolved === 'off') return false;
    const t = normalizeToken(token);
    if (['on', 'enable', 'enabled', 'true', '1', 'yes'].includes(t)) return true;
    if (['off', 'disable', 'disabled', 'false', '0', 'no'].includes(t)) return false;
    return null;
}

function parseMediaTypeArg(token, langCode = 'en') {
    const resolved = resolveMentionSubcommand(token, langCode);
    if (VALID_MEDIA_TYPES.has(resolved)) return resolved;
    const t = normalizeToken(token);
    if (t === 'image' || t === 'img' || t === 'photo' || t === 'picture') return 'picture';
    if (t === 'ptt' || t === 'voice' || t === 'voicenote' || t === 'voice_note') return 'voice_note';
    if (t === 'sticker' || t === 'stk') return 'sticker';
    if (t === 'audio' || t === 'mp3' || t === 'song') return 'audio';
    if (t === 'video' || t === 'vid' || t === 'mp4') return 'video';
    if (t === 'text' || t === 'txt' || t === 'msg') return 'text';
    return null;
}

async function mentionToggleCommand(sock, chatId, message, args = [], isOwner = false) {
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') {
        await langManager.syncFromSupabase(uid, true).catch(() => {});
    }
    const langCode = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, langCode)) return;

    if (!isOwner) {
        return sock.sendMessage(
            chatId,
            {
                text: buildStyledMessage(
                    [{ title: `⚠️ ${getMentionText(langCode, 'ownerOnlyTitle')}`, lines: wrapLine(getMentionText(langCode, 'ownerOnlyLine'), 36) }],
                    null,
                    null,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    const current = await syncMentionFromSupabaseIfAvailable(sock, true);
    const tokens = Array.isArray(args)
        ? args.flatMap((a) => String(a || '').trim().split(/\s+/)).filter(Boolean)
        : String(args || '').trim().split(/\s+/).filter(Boolean);
    const first = resolveMentionSubcommand(tokens[0], langCode);

    const cmd = getMentionText(langCode, 'cmdName');
    const onCmd = getMentionText(langCode, 'cmdOn');
    const offCmd = getMentionText(langCode, 'cmdOff');

    if (!first) {
        return sock.sendMessage(
            chatId,
            { text: formatStatusCard(current, true, langCode) },
            { quoted: message }
        );
    }

    if (first === 'status') {
        return sock.sendMessage(
            chatId,
            { text: formatStatusCard(current, false, langCode) },
            { quoted: message }
        );
    }

    if (first === 'on') {
        if (current.enabled) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadyEnabledTitle'),
                        getMentionText(langCode, 'alreadyEnabledLine'),
                        `.${cmd} ${offCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, enabled: true, updatedAt: Date.now() }, uid);
        return sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
    }

    if (first === 'off') {
        if (!current.enabled) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadyDisabledTitle'),
                        getMentionText(langCode, 'alreadyDisabledLine'),
                        `.${cmd} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, enabled: false, updatedAt: Date.now() }, uid);
        return sock.sendMessage(
            chatId,
            { text: formatStatusCard(updated, false, langCode) },
            { quoted: message }
        );
    }

    if (first === 'scope') {
        const rawScopes = tokens.slice(1).join(',').split(/[,\s]+/).filter(Boolean);
        if (!rawScopes.length) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdScope')} ${getMentionText(langCode, 'cmdDm')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }

        const resolvedScopes = new Set(rawScopes.map((s) => resolveMentionSubcommand(s, langCode)));
        const nextDm = resolvedScopes.has('dm');
        const nextGcMe = resolvedScopes.has('gc-me');
        const nextGcAll = resolvedScopes.has('gc-all');

        if (!nextDm && !nextGcMe && !nextGcAll) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdScope')} ${getMentionText(langCode, 'cmdDm')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }

        const updated = saveState(
            {
                ...current,
                dmEnabled: nextDm,
                groupDirectEnabled: nextGcMe,
                groupAllEnabled: nextGcAll,
                updatedAt: Date.now(),
            },
            uid
        );
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'scope')}: ${formatScopeSummary(updated, langCode)}`,
            langCode
        );
    }

    if (first === 'dm' || first === 'gc-me' || first === 'gc-all') {
        const targetMap = {
            dm: { key: 'dmEnabled', labelKey: 'dmScope', cmdKey: 'cmdDm' },
            'gc-me': { key: 'groupDirectEnabled', labelKey: 'gcDirectScope', cmdKey: 'cmdGcMe' },
            'gc-all': { key: 'groupAllEnabled', labelKey: 'gcAllScope', cmdKey: 'cmdGcAll' },
        };
        const target = targetMap[first];
        const nextVal = parseBoolArg(tokens[1], langCode);
        if (nextVal === null) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, target.cmdKey)} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if (Boolean(current[target.key]) === nextVal) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, target.labelKey)}: ${formatBoolWithSign(nextVal, langCode)}`,
                        `.${cmd} ${getMentionText(langCode, target.cmdKey)} ${nextVal ? offCmd : onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, [target.key]: nextVal, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, target.labelKey)}: ${formatBoolWithSign(nextVal, langCode)}`,
            langCode
        );
    }

    if (first === 'random') {
        const nextRandom = parseBoolArg(tokens[1], langCode);
        if (nextRandom === null) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdRandom')} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if (current.random === nextRandom) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'randomPool')}: ${formatBoolWithSign(nextRandom, langCode)}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdRandom')} ${nextRandom ? offCmd : onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, random: nextRandom, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'randomPool')}: ${formatBoolWithSign(nextRandom, langCode)}`,
            langCode
        );
    }

    if (first === 'sticker-random') {
        const nextStickerRandom = parseBoolArg(tokens[1], langCode);
        if (nextStickerRandom === null) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdStickerRandom')} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if (current.stickerRandom === nextStickerRandom) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'stickerRandom')}: ${formatBoolWithSign(nextStickerRandom, langCode)}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdStickerRandom')} ${nextStickerRandom ? offCmd : onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, stickerRandom: nextStickerRandom, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'stickerRandom')}: ${formatBoolWithSign(nextStickerRandom, langCode)}`,
            langCode
        );
    }

    if (first === 'type') {
        const nextType = parseMediaTypeArg(tokens[1], langCode);
        if (!nextType) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdType')} ${getMentionText(langCode, 'typeSticker')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if (current.mediaType === nextType) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'type')}: ${getLocalizedMediaTypeLabel(nextType, langCode)}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdType')} ${getMentionText(langCode, 'typeText')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const nextPtt = nextType === 'voice_note';
        const slot = current.mediaByType?.[nextType] || {};
        const updated = saveState(
            {
                ...current,
                type: toBotType(nextType, nextPtt),
                mediaType: nextType,
                ptt: nextPtt,
                source: slot.source || (nextType === 'sticker' ? 'preset' : 'custom'),
                presetStickerId: slot.presetStickerId || '',
                mediaUrl: slot.mediaUrl || '',
                audioUrl: slot.audioUrl || '',
                hasAudio: Boolean(slot.hasAudio || slot.audioUrl),
                mediaPath: slot.mediaPath || '',
                mimetype: slot.mimeType || '',
                fileName: slot.fileName || '',
                fromWhatsApp: Boolean(slot.fromWhatsApp),
                updatedAt: Date.now(),
            },
            uid
        );
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'type')}: ${getLocalizedMediaTypeLabel(nextType, langCode)}`,
            langCode
        );
    }

    if (first === 'trim') {
        const start = Number(tokens[1]);
        const end = Number(tokens[2]);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdTrim')} 0 10`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const cappedEnd = Math.min(end, start + MAX_VIDEO_TRIM_SECONDS);
        if (current.videoTrimStart === start && current.videoTrimEnd === cappedEnd) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'trim')}: ${start}s-${cappedEnd}s`,
                        `.${cmd} ${getMentionText(langCode, 'cmdTrim')} 0 10`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const videoSlot = sanitizeMediaSlot({
            ...(current.mediaByType?.video || {}),
            trimStart: start,
            trimEnd: cappedEnd,
        });
        const updated = saveState(
            {
                ...current,
                videoTrimStart: start,
                videoTrimEnd: cappedEnd,
                mediaByType: { ...(current.mediaByType || {}), video: videoSlot },
                updatedAt: Date.now(),
            },
            uid
        );
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'trim')}: ${start}s-${cappedEnd}s`,
            langCode
        );
    }

    if (first === 'mute') {
        const nextMuted = parseBoolArg(tokens[1], langCode);
        if (nextMuted === null) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdMute')} ${onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if (current.videoMuted === nextMuted) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'audio')}: ${nextMuted ? `✕ ${getMentionText(langCode, 'muted')}` : `✓ ${getMentionText(langCode, 'on')}`}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdMute')} ${nextMuted ? offCmd : onCmd}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const videoSlot = sanitizeMediaSlot({
            ...(current.mediaByType?.video || {}),
            muted: nextMuted,
        });
        const updated = saveState(
            {
                ...current,
                videoMuted: nextMuted,
                mediaByType: { ...(current.mediaByType || {}), video: videoSlot },
                updatedAt: Date.now(),
            },
            uid
        );
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${getMentionText(langCode, 'audio')}: ${nextMuted ? `✕ ${getMentionText(langCode, 'muted')}` : `✓ ${getMentionText(langCode, 'on')}`}`,
            langCode
        );
    }

    if (first === 'pack') {
        const pack = tokens.slice(1).join(' ').trim();
        if (!pack) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdPack')} ${getMentionText(langCode, 'nameHint')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if ((current.packname || '') === pack) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'cmdPack')}: ${pack}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdPack')} ${getMentionText(langCode, 'nameHint')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, packname: pack, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(sock, chatId, message, updated, `${getMentionText(langCode, 'cmdPack')}: ${pack}`, langCode);
    }

    if (first === 'author') {
        const author = tokens.slice(1).join(' ').trim();
        if (!author) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'usageLine'),
                        `.${cmd} ${getMentionText(langCode, 'cmdAuthor')} ${getMentionText(langCode, 'nameHint')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        if ((current.author || '') === author) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${getMentionText(langCode, 'cmdAuthor')}: ${author}`,
                        `.${cmd} ${getMentionText(langCode, 'cmdAuthor')} ${getMentionText(langCode, 'nameHint')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
        const updated = saveState({ ...current, author, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(sock, chatId, message, updated, `${getMentionText(langCode, 'cmdAuthor')}: ${author}`, langCode);
    }

    if (first === 'reset') {
        cleanupCustomMentionFiles(current);
        if (current.mediaPath) {
            await deleteSupabaseStorageObject(current.mediaPath);
        }
        const updated = saveState(
            {
                ...DEFAULT_CONFIG,
                enabled: current.enabled,
                dmEnabled: current.dmEnabled,
                groupDirectEnabled: current.groupDirectEnabled,
                groupAllEnabled: current.groupAllEnabled,
                text: current.text || '',
                pictureCaption: current.pictureCaption || '',
                videoCaption: current.videoCaption || '',
                updatedAt: Date.now(),
            },
            uid
        );
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            getMentionText(langCode, 'resetLine'),
            langCode
        );
    }

    return sock.sendMessage(
        chatId,
        { text: buildStyledMessage([getCommandListSection(langCode)], null, null, langCode) },
        { quoted: message }
    );
}

async function setMentionCommand(sock, chatId, message, isOwner = false) {
    if (sock?.slotMeta?.userId) activeUserId = sock.slotMeta.userId;
    const uid = await resolveTargetUserId(sock?.slotMeta?.userId || null);
    if (langManager && typeof langManager.syncFromSupabase === 'function') {
        await langManager.syncFromSupabase(uid, true).catch(() => {});
    }
    const langCode = resolveActiveLang(sock, message);
    if (!isCommandAllowedForLang(message, langCode)) return;

    if (!isOwner) {
        return sock.sendMessage(
            chatId,
            {
                text: buildStyledMessage(
                    [{ title: `⚠️ ${getMentionText(langCode, 'ownerOnlyTitle')}`, lines: wrapLine(getMentionText(langCode, 'ownerOnlyLine'), 36) }],
                    null,
                    null,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    const unwrapped = unwrapMessage(message.message);
    const rawCmdText = String(
        unwrapped.conversation ||
            unwrapped.extendedTextMessage?.text ||
            unwrapped.imageMessage?.caption ||
            unwrapped.videoMessage?.caption ||
            ''
    ).trim();
    const afterCmd = rawCmdText.replace(/^[./!#]?[^\s]+\s*/i, '').trim();
    const current = await syncMentionFromSupabaseIfAvailable(sock, true);

    const firstToken = afterCmd.split(/\s+/)[0] || '';
    const normFirst = normalizeToken(firstToken).replace(/_/g, '-');
    const resolvedFirst = resolveMentionSubcommand(normFirst, langCode);

    const isExplicitPicCap =
        resolvedFirst === 'picture-caption' ||
        ['picture-caption', 'pic-caption', 'img-caption'].includes(normFirst);
    const isExplicitVidCap =
        resolvedFirst === 'video-caption' ||
        ['video-caption', 'vid-caption'].includes(normFirst);
    const isGenericCap =
        resolvedFirst === 'caption' || normFirst === 'caption';

    if (isExplicitPicCap || isExplicitVidCap || isGenericCap) {
        const captionText = afterCmd.replace(/^[^\s]+\s*/, '').trim();
        let targetKey = null;
        let targetLabel = '';

        if (isExplicitPicCap) {
            targetKey = 'pictureCaption';
            targetLabel = getMentionText(langCode, 'pictureCaption');
        } else if (isExplicitVidCap) {
            targetKey = 'videoCaption';
            targetLabel = getMentionText(langCode, 'videoCaption');
        } else {
            if (current.mediaType !== 'picture' && current.mediaType !== 'video') {
                return sock.sendMessage(
                    chatId,
                    {
                        text: formatUsageCard(
                            getMentionText(langCode, 'usageTitle'),
                            getMentionText(langCode, 'captionMediaOnlyLine'),
                            `.${getMentionText(langCode, 'setCmdName')} ${getMentionText(langCode, 'cmdPictureCaption')} ${getMentionText(langCode, 'textHint')}`,
                            langCode
                        ),
                    },
                    { quoted: message }
                );
            }
            targetKey = current.mediaType === 'picture' ? 'pictureCaption' : 'videoCaption';
            targetLabel = current.mediaType === 'picture'
                ? getMentionText(langCode, 'pictureCaption')
                : getMentionText(langCode, 'videoCaption');
        }

        if ((current[targetKey] || '') === captionText) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatAlreadyCard(
                        getMentionText(langCode, 'alreadySetTitle'),
                        `${targetLabel}: ${captionText || getMentionText(langCode, 'noneConfigured')}`,
                        `.${getMentionText(langCode, 'setCmdName')} ${firstToken} ${getMentionText(langCode, 'textHint')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }

        const updated = saveState({ ...current, [targetKey]: captionText, updatedAt: Date.now() }, uid);
        return sendMentionUpdatedCard(
            sock,
            chatId,
            message,
            updated,
            `${targetLabel}: ${captionText || getMentionText(langCode, 'noneConfigured')}`,
            langCode
        );
    }

    const ctx =
        unwrapped.extendedTextMessage?.contextInfo ||
        unwrapped.imageMessage?.contextInfo ||
        unwrapped.videoMessage?.contextInfo;
    const qMsg = unwrapMessage(ctx?.quotedMessage);

    if (!qMsg || !Object.keys(qMsg).length) {
        return sock.sendMessage(
            chatId,
            {
                text: formatUsageCard(
                    getMentionText(langCode, 'usageTitle'),
                    getMentionText(langCode, 'noQuotedLine'),
                    `.${getMentionText(langCode, 'setCmdName')}`,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    let type = 'sticker';
    let dataType = '';
    let buf;

    if (qMsg.stickerMessage) { dataType = 'stickerMessage'; type = 'sticker'; }
    else if (qMsg.imageMessage) { dataType = 'imageMessage'; type = 'image'; }
    else if (qMsg.videoMessage) { dataType = 'videoMessage'; type = 'video'; }
    else if (qMsg.audioMessage) { dataType = 'audioMessage'; type = 'audio'; }
    else if (qMsg.documentMessage) { dataType = 'documentMessage'; type = 'document'; }
    else if (qMsg.conversation || qMsg.extendedTextMessage?.text) { type = 'text'; }
    else {
        return sock.sendMessage(
            chatId,
            {
                text: formatUsageCard(
                    getMentionText(langCode, 'usageTitle'),
                    getMentionText(langCode, 'unsupportedLine'),
                    `.${getMentionText(langCode, 'setCmdName')}`,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    if (type === 'text') {
        buf = Buffer.from(qMsg.conversation || qMsg.extendedTextMessage?.text || '', 'utf8');
        if (!buf.length) {
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'emptyTextLine'),
                        `.${getMentionText(langCode, 'setCmdName')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
    } else {
        try {
            const media = qMsg[dataType];
            if (!media) throw new Error('No media');
            const stream = await downloadContentFromMessage(media, type);
            const chunks = [];
            for await (const chunk of stream) chunks.push(chunk);
            buf = Buffer.concat(chunks);
        } catch (e) {
            console.error('download error:', e);
            return sock.sendMessage(
                chatId,
                {
                    text: formatUsageCard(
                        getMentionText(langCode, 'usageTitle'),
                        getMentionText(langCode, 'downloadFailLine'),
                        `.${getMentionText(langCode, 'setCmdName')}`,
                        langCode
                    ),
                },
                { quoted: message }
            );
        }
    }

    if (buf.length > MAX_MEDIA_BYTES) {
        return sock.sendMessage(
            chatId,
            {
                text: formatUsageCard(
                    getMentionText(langCode, 'usageTitle'),
                    getMentionText(langCode, 'tooLargeLine'),
                    `.${getMentionText(langCode, 'setCmdName')}`,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    let mimetype = qMsg[dataType]?.mimetype || '';
    const fileName = qMsg.documentMessage?.fileName || '';
    const ptt = !!qMsg.audioMessage?.ptt;
    const gifPlayback = !!qMsg.videoMessage?.gifPlayback;

    let ext = 'bin';
    if (type === 'sticker') ext = 'webp';
    else if (type === 'image') ext = mimetype.includes('png') ? 'png' : 'jpg';
    else if (type === 'video') ext = 'mp4';
    else if (type === 'audio') {
        if (mimetype.includes('ogg') || mimetype.includes('opus')) { ext = 'ogg'; mimetype = 'audio/ogg; codecs=opus'; }
        else if (mimetype.includes('mpeg') || mimetype.includes('mp3')) { ext = 'mp3'; mimetype = 'audio/mpeg'; }
        else if (mimetype.includes('aac')) { ext = 'aac'; mimetype = 'audio/aac'; }
        else if (mimetype.includes('wav')) { ext = 'wav'; mimetype = 'audio/wav'; }
        else if (mimetype.includes('m4a') || mimetype.includes('mp4')) { ext = 'm4a'; mimetype = 'audio/mp4'; }
        else { ext = 'mp3'; mimetype = 'audio/mpeg'; }
    } else if (type === 'document') {
        ext = path.extname(fileName).replace('.', '') || 'bin';
    } else if (type === 'text') {
        ext = 'txt';
    }

    cleanupCustomMentionFiles(current);

    const outName = `mention_custom.${ext}`;
    const outPath = path.join(ASSETS_DIR, outName);
    try {
        fs.writeFileSync(outPath, buf);
    } catch (e) {
        console.error('write error:', e);
        return sock.sendMessage(
            chatId,
            {
                text: formatUsageCard(
                    getMentionText(langCode, 'usageTitle'),
                    getMentionText(langCode, 'saveFailLine'),
                    `.${getMentionText(langCode, 'setCmdName')}`,
                    langCode
                ),
            },
            { quoted: message }
        );
    }

    const mediaType = toDashboardMediaType(type, ptt);
    const updated = saveState(
        {
            ...current,
            assetPath: path.join('assets', outName),
            type,
            mediaType,
            fromWhatsApp: true,
            source: 'custom',
            presetStickerId: '',
            mediaUrl: '',
            audioUrl: '',
            hasAudio: false,
            mediaPath: '',
            text: type === 'text' ? buf.toString('utf8') : (current.text || ''),
            pictureCaption: current.pictureCaption || '',
            videoCaption: current.videoCaption || '',
            mimetype: type === 'audio' ? mimetype : type === 'document' ? (mimetype || 'application/octet-stream') : '',
            ptt: type === 'audio' ? ptt : false,
            gifPlayback: type === 'video' ? gifPlayback : false,
            fileName: type === 'document' ? (fileName || outName) : outName,
            updatedAt: Date.now(),
        },
        uid
    );

    return sendMentionUpdatedCard(
        sock,
        chatId,
        message,
        updated,
        `${getMentionText(langCode, 'mediaUpdatedLine')} (${outName})`,
        langCode
    );
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeMentionConfig,
    loadState,
    saveState,
    syncMentionFromSupabaseIfAvailable,
    forceSyncMentionNow,
    buildStyledMessage,
    formatStatusCard,
    handleMentionDetection,
    mentionToggleCommand,
    setMentionCommand,
};
