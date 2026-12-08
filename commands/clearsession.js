const fs = require('fs');
const path = require('path');
const isOwnerOrSudo = require('../lib/isOwner');

const channelInfo = {
    contextInfo: {
        forwardingScore: 999,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: '120363420618370733@newsletter',
            newsletterName: 'WALLYJAYTECH-MD BOTS',
            serverMessageId: -1
        }
    }
};

function resolveSessionDir(sock) {
    const meta = sock?.slotMeta;
    if (meta?.tier && meta?.slotNumber) {
        const slotDir = path.join(
            process.cwd(),
            `session_slot_${String(meta.tier).toLowerCase()}_${Number(meta.slotNumber)}`
        );
        if (fs.existsSync(slotDir)) return slotDir;
    }
    return path.join(__dirname, '../session');
}

async function clearSessionCommand(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, {
                text: '*❌This command can only be used by the owner!*',
                ...channelInfo
            });
            return;
        }

        const sessionDir = resolveSessionDir(sock);

        if (!fs.existsSync(sessionDir)) {
            await sock.sendMessage(chatId, {
                text: '*❌ Session directory not found!*',
                ...channelInfo
            });
            return;
        }

        let filesCleared = 0;
        let errors = 0;
        const errorDetails = [];

        await sock.sendMessage(chatId, {
            text: '*🔍 Optimizing session files for better performance...*',
            ...channelInfo
        });

        const files = fs.readdirSync(sessionDir);

        let appStateSyncCount = 0;
        let preKeyCount = 0;

        for (const file of files) {
            if (file.startsWith('app-state-sync-')) appStateSyncCount++;
            if (file.startsWith('pre-key-')) preKeyCount++;
        }

        for (const file of files) {
            if (file === 'creds.json') {
                continue;
            }
            try {
                const filePath = path.join(sessionDir, file);
                fs.unlinkSync(filePath);
                filesCleared++;
            } catch (error) {
                errors++;
                errorDetails.push(`*Failed to delete ${file}: ${error.message}*`);
            }
        }

        const message = `*✅ Session files cleared successfully!*\n\n` +
                        `*📊 Statistics:*\n` +
                        `*• Total files cleared: ${filesCleared}*\n` +
                        `*• App state sync files: ${appStateSyncCount}*\n` +
                        `*• Pre-key files: ${preKeyCount}*\n` +
                       (errors > 0 ? `\n*⚠️ Errors encountered: ${errors}\n${errorDetails.join('\n')}*` : '');

        await sock.sendMessage(chatId, {
            text: message,
            ...channelInfo
        });
    } catch (error) {
        console.error('Error in clearsession command:', error);
        await sock.sendMessage(chatId, {
            text: '*❌ Failed to clear session files!*',
            ...channelInfo
        });
    }
}

module.exports = clearSessionCommand;
