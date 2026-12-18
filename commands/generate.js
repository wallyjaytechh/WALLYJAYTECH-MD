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
//                ╚███╔███╔╝██║  ██║███████╗███████╗██║ ╚█████╔╝██║  ██║   ██║      ██║   ███████╗╚██████╗██║  ██║      ██║ ╚═╝ ██║██████╔╝                              //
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

/**
 * WALLYJAYTECH-MD - AI Image Generation Command (.generate)
 * Powered by FLUX AI (Pollinations) with proxy/timeout support
 * Features: Multiple styles | Background generation | Progress bar | Optional watermark
 */

const fetchFn =
    typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : require('node-fetch');
const path = require('path');
const fs = require('fs');
const settings = require('../settings');

let sharp = null;
try {
    sharp = require('sharp');
} catch (e) {
    sharp = null;
}

const STYLES = [
    'photorealistic', 'anime', '3d', 'digital-painting',
    'oil-painting', 'pixel-art', 'cyberpunk', 'fantasy',
    'watercolor', 'sketch', 'cinematic', 'portrait'
];

const BAR_FRAMES = [
    '[□□□□□□□□□□] 0%',
    '[■□□□□□□□□□] 10%',
    '[■■□□□□□□□□] 20%',
    '[■■■□□□□□□□] 30%',
    '[■■■■□□□□□□] 40%',
    '[■■■■■□□□□□] 50%',
    '[■■■■■■□□□□] 60%',
    '[■■■■■■■□□□] 70%',
    '[■■■■■■■■□□] 80%',
    '[■■■■■■■■■□] 90%',
    '[■■■■■■■■■■] 100%'
];

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'wlt-md-watermark.png');
const FETCH_TIMEOUT_MS = 60000;

function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    if (typeof AbortController !== 'function') {
        return fetchFn(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetchFn(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function generateImage(prompt, style) {
    const fullPrompt = style
        ? `${prompt}, ${style} style, high quality, detailed`
        : `${prompt}, high quality, detailed`;

    const seed = Math.floor(Math.random() * 1000000);
    const pollinationsUrl =
        `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}` +
        `?width=1024&height=1024&nologo=true&model=flux&seed=${seed}`;

    const headers = {};
    const apiKey = process.env.POLLINATIONS_API_KEY || settings.pollinationsApiKey || '';
    if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await fetchWithTimeout(pollinationsUrl, { headers });
    if (!response.ok) {
        throw new Error(`GENERATION_FAILED_${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    if (!buf.length) {
        throw new Error('EMPTY_IMAGE');
    }
    return buf;
}

async function addWatermark(imageBuffer) {
    try {
        if (!sharp || !fs.existsSync(LOGO_PATH)) return imageBuffer;

        const metadata = await sharp(imageBuffer).metadata();
        const imgWidth = metadata.width || 1024;
        const imgHeight = metadata.height || 1024;

        const logoSize = Math.max(80, Math.min(200, Math.floor(imgWidth * 0.18)));
        const logoBuffer = await sharp(LOGO_PATH).resize(logoSize).toBuffer();
        const logoMeta = await sharp(logoBuffer).metadata();
        const logoWidth = logoMeta.width || logoSize;
        const logoHeight = logoMeta.height || logoSize;

        const x = Math.max(0, imgWidth - logoWidth - 30);
        const y = Math.max(0, imgHeight - logoHeight - 30);

        return await sharp(imageBuffer)
            .composite([{ input: logoBuffer, top: y, left: x }])
            .jpeg()
            .toBuffer();
    } catch (err) {
        console.error('Watermark error:', err.message);
        return imageBuffer;
    }
}

async function sendMsg(sock, chatId, text, quoted) {
    return sock.sendMessage(chatId, { text }, quoted ? { quoted } : {});
}

async function generateCommand(sock, chatId, message) {
    let loadingMsg = null;
    let barTimer = null;

    try {
        const text =
            message.message?.conversation ||
            message.message?.extendedTextMessage?.text ||
            '';
        const args = text.split(' ').slice(1);
        let typedInput = args.join(' ').trim();

        let cleanMode = false;
        if (typedInput.toLowerCase().startsWith('clean')) {
            cleanMode = true;
            typedInput = typedInput.slice(5).trim();
        }

        const quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        let quotedText = '';
        if (quotedMessage) {
            quotedText =
                quotedMessage.conversation ||
                quotedMessage.extendedTextMessage?.text ||
                quotedMessage.imageMessage?.caption ||
                quotedMessage.videoMessage?.caption ||
                '';
        }

        const fullInput = typedInput || quotedText;
        if (!fullInput) {
            return sendMsg(
                sock,
                chatId,
                `╭──◆「 *AI IMAGE GENERATION* 」◆\n` +
                `├\n` +
                `├◇ 🎨 Generate stunning AI images\n` +
                `├◇ 🤖 Powered by FLUX AI\n` +
                `├◇ 🆓 Free forever — No limits\n` +
                `├\n` +
                `├◇ *📖 Usage:*\n` +
                `├  └ .generate <prompt>\n` +
                `├  └ .generate <prompt> | <style>\n` +
                `├  └ .generate clean <prompt>\n` +
                `├  └ Reply to a message with .generate\n` +
                `├  └ Reply + type to override\n` +
                `├\n` +
                `├◇ *🎨 Styles:*\n` +
                `├  └ photorealistic, anime, 3d\n` +
                `├  └ digital-painting, oil-painting\n` +
                `├  └ pixel-art, cyberpunk, fantasy\n` +
                `├  └ watercolor, sketch, cinematic\n` +
                `├  └ portrait\n` +
                `├\n` +
                `├◇ *✨ Examples:*\n` +
                `├  └ .generate a beautiful sunset\n` +
                `├  └ .generate dragon warrior | anime\n` +
                `├  └ .generate clean futuristic city\n` +
                `├  └ Reply to a photo with .generate\n` +
                `├\n` +
                `├◇ *💡 Note:*\n` +
                `├  └ .generate = image with watermark\n` +
                `├  └ .generate clean = image without\n` +
                `├     watermark\n` +
                `├\n` +
                `╰─┬─★─☆─♪♪─◆\n\n` +
                `╭──◆「 *WALLYJAYTECH-MD* 」◆\n` +
                `╰───★─☆─♪♪─◆`,
                message
            );
        }

        let prompt = fullInput;
        let style = '';
        if (fullInput.includes('|')) {
            const parts = fullInput.split('|').map((p) => p.trim());
            prompt = parts[0] || fullInput;
            if (parts[1] && STYLES.includes(parts[1].toLowerCase())) {
                style = parts[1].toLowerCase();
            }
        }

        loadingMsg = await sock.sendMessage(chatId, { text: `Generating prompt ${BAR_FRAMES[0]}` });
        const imagePromise = generateImage(prompt, style);

        let frame = 1;
        barTimer = setInterval(async () => {
            if (frame < BAR_FRAMES.length - 1) {
                try {
                    await sock.sendMessage(chatId, {
                        edit: loadingMsg.key,
                        text: `Generating prompt ${BAR_FRAMES[frame]}`
                    });
                    frame++;
                } catch (e) {}
            }
        }, 1200);

        let imageBuffer = await imagePromise;

        if (barTimer) {
            clearInterval(barTimer);
            barTimer = null;
        }

        if (!cleanMode) {
            imageBuffer = await addWatermark(imageBuffer);
        }

        await sock.sendMessage(chatId, {
            edit: loadingMsg.key,
            text: `Generating done ${BAR_FRAMES[10]}`
        }).catch(() => {});

        const caption =
            `╭──◆「 *IMAGE GENERATED* 」◆\n` +
            `├\n` +
            `├◇ 🎨 *Prompt:* ${prompt}\n` +
            (style ? `├◇ 🎯 *Style:* ${style}\n` : '') +
            `├◇ ✅ *Status:* Success!\n` +
            (cleanMode ? `├◇ 🧹 *Mode:* Clean (no watermark)\n` : '') +
            `├\n` +
            `╰─┬─★─☆─♪♪─◆\n\n` +
            `╭──◆「 *WALLYJAYTECH-MD* 」◆\n` +
            `╰───★─☆─♪♪─◆`;

        await sock.sendMessage(
            chatId,
            { image: imageBuffer, caption },
            { quoted: message }
        );
    } catch (error) {
        if (barTimer) {
            clearInterval(barTimer);
            barTimer = null;
        }
        console.error('Generate error:', error.message);
        if (loadingMsg) {
            await sock.sendMessage(chatId, {
                edit: loadingMsg.key,
                text: `Failed ${BAR_FRAMES[0]}`
            }).catch(() => {});
        }
        await sendMsg(
            sock,
            chatId,
            `╭──◆「 *GENERATION FAILED* 」◆\n` +
            `├\n` +
            `├◇ ❌ Unable to generate image\n` +
            `├◇ 💡 Try a different prompt\n` +
            `├◇ 🔄 Wait a moment & retry\n` +
            `├\n` +
            `╰─┬─★─☆─♪♪─◆\n\n` +
            `╭──◆「 *WALLYJAYTECH-MD* 」◆\n` +
            `╰───★─☆─♪♪─◆`,
            message
        );
    }
}

module.exports = generateCommand;
