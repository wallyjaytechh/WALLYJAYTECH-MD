function isOwner(senderId) {
    try {
        const settings = require('../settings');
        const ownerNumber = settings.ownerNumber;

        if (!ownerNumber || !senderId) return false;

        const cleanOwner = String(ownerNumber).replace(/\D/g, '');
        const cleanSender = String(senderId).replace(/\D/g, '').replace(/@s\.whatsapp\.net$/, '');

        if (!cleanOwner || !cleanSender) return false;
        return cleanSender.includes(cleanOwner) || cleanOwner.includes(cleanSender);
    } catch (error) {
        console.error('Error checking owner:', error);
        return false;
    }
}

function formatBotTime() {
    try {
        const settings = require('../settings');
        const timezone = settings.timezone;

        if (!timezone) {
            return new Date().toISOString() + ' (UTC)';
        }

        try {
            const moment = require('moment-timezone');
            if (moment.tz.zone(timezone)) {
                return moment().tz(timezone).format('YYYY-MM-DD HH:mm:ss');
            }
            return new Date().toISOString() + ` (Invalid timezone: ${timezone})`;
        } catch (e) {
            try {
                return new Date().toLocaleString('en-US', {
                    timeZone: timezone,
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false
                });
            } catch (error) {
                return new Date().toISOString() + ` (Invalid timezone: ${timezone})`;
            }
        }
    } catch (error) {
        return new Date().toISOString() + ' (UTC)';
    }
}

async function execute(sock, chatId, message, args = []) {
    try {
        const senderId = message?.key?.participant || message?.key?.remoteJid;

        if (!isOwner(senderId) && !message?.key?.fromMe) {
            await sock.sendMessage(chatId, {
                text: '❌ Only bot owner can restart the bot!'
            }, { quoted: message });
            return;
        }

        if (global.__wjtBusy) {
            await sock.sendMessage(chatId, {
                text: '⏳ An update or restart is already in progress. Please wait…'
            }, { quoted: message });
            return;
        }

        global.__wjtBusy = 'restart';

        const reason = Array.isArray(args) && args.length > 0 ? args.join(' ') : 'Restart requested by owner';
        const settings = require('../settings');
        const botTime = formatBotTime();

        let restartMessage = '🔄 *RESTARTING BOT...*\n\n' +
                           `*Reason:* ${reason}\n` +
                           `*Bot Time:* ${botTime}\n`;

        if (settings.timezone) {
            restartMessage += `*Bot Timezone:* ${settings.timezone}\n\n`;
        } else {
            restartMessage += '*Bot Timezone:* Not set in settings.js\n\n';
        }

        restartMessage += '⏳ Please wait 10-15 seconds for bot to reconnect...\n' +
                         '✅ Bot will auto-reconnect after restart';

        await sock.sendMessage(chatId, { text: restartMessage }, { quoted: message });

        console.log(`🔄 Bot restart requested by ${senderId}: ${reason}`);
        console.log(`🕒 Server time: ${new Date().toISOString()}`);
        if (settings.timezone) {
            console.log(`🌐 Bot timezone from settings: ${settings.timezone}`);
        }

        try {
            delete require.cache[require.resolve('../settings')];
        } catch (e) {}

        if (typeof sock?.setDashboardStatus === 'function') {
            await sock.setDashboardStatus('restarting').catch(() => {});
        }

        // Release lock after index.js syncBotSlots picks up the restarting status
        setTimeout(() => {
            if (global.__wjtBusy === 'restart') {
                global.__wjtBusy = null;
            }
        }, 12000);
    } catch (error) {
        if (global.__wjtBusy === 'restart') {
            global.__wjtBusy = null;
        }
        console.error('Error in restart command:', error);
        await sock.sendMessage(chatId, {
            text: '❌ Failed to restart bot. Please restart manually.'
        }, { quoted: message });
    }
}

module.exports = {
    execute,
    command: 'restart'
};
