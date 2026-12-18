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
 * Powered by FLUX AI (Pollinations) with fallback sizing & content-type checks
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
const FETCH_TIMEOUT_MS = 65000;

function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    if (typeof AbortController !== 'function') {
        return fetchFn(url, options);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetchFn(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function fetchPollinations(fullPrompt, { width, height, useFlux, seed }) {
    const headers = {};
    const apiKey = process.env.POLLINATIONS_API_KEY || settings.pollinationsApiKey || '';
    if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
    }

    const params = new URLSearchParams({
        width: String(width),
        height: String(height),
        nologo: 'true',
        seed: String(seed),
    });
    if (useFlux) params.set('model', 'flux');

    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}?${params.toString()}`;
    const response = await fetchWithTimeout(url, { headers });
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    const buf = Buffer.from(await response.arrayBuffer());

    console.log(`DEBUG generate -> status=${response.status} type=${contentType} bytes=${buf.length} ${width}x${height} flux=${useFlux}`);

    if (!response.ok) {
        throw new Error(`HTTP_${response.status}`);
    }
    if (!contentType.startsWith('image/')) {
        throw new Error(`NON_IMAGE_TYPE_${contentType || 'none'}`);
    }
    if (buf.length < 1024) {
        throw new Error(`TOO_SMALL_${buf.length}`);
    }
    return buf;
}

async function generateImage(prompt, style) {
    const fullPrompt = style
        ? `${prompt}, ${style} style, high quality, detailed`
        : `${prompt}, high quality, detailed`;
    const seed = Math.floor(Math.random() * 1000000);

    try {
        return await fetchPollinations(fullPrompt, { width: 1024, height: 1024, useFlux: true, seed });
    } catch (firstErr) {
        console.log('Generate primary attempt failed, retrying 768x768:', firstErr.message);
        return await fetchPollinations(fullPrompt, { width: 768, height: 768, useFlux: false, seed });
    }
}

async function addWatermark(imageBuffer) {
    try {
        if (!sharp || !fs.existsSync(LOGO_PATH)) return imageBuffer;

        const metadata = await sharp(imageBuffer).metadata();
        const imgWidth = metadata.width || 768;
        const imgHeight = metadata.height || 768;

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
        console.log('Watermark error (using raw image):', err.message);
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

        const rawBuffer = await imagePromise;

        if (barTimer) {
            clearInterval(barTimer);
            barTimer = null;
        }

        const finalBuffer = cleanMode ? rawBuffer : await addWatermark(rawBuffer);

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
            { image: finalBuffer, caption },
            { quoted: message }
        );
    } catch (error) {
        if (barTimer) {
            clearInterval(barTimer);
            barTimer = null;
        }
        console.log('Generate error:', error.message);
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
