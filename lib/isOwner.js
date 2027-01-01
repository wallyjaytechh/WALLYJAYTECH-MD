const settings = require('../settings');
const { isSudo } = require('./index');
const { getGroupMetadataCached } = require('./groupMetadataCache');

const digitsOnly = (v) => String(v || '').split('@')[0].split(':')[0].replace(/\D/g, '');

async function isOwnerOrSudo(senderId, sock = null, chatId = null) {
    if (!senderId) return false;

    const ownerDigits = digitsOnly(settings.ownerNumber);
    const botDigits = digitsOnly(sock?.user?.id || sock?.slotMeta?.botNumber);
    const botLidDigits = digitsOnly(sock?.user?.lid);
    const senderStr = String(senderId);
    const senderDigits = digitsOnly(senderStr);

    if (
        (botDigits.length >= 7 && senderDigits === botDigits) ||
        (botLidDigits.length >= 7 && senderDigits === botLidDigits) ||
        (ownerDigits.length >= 7 && senderDigits === ownerDigits)
    ) {
        return true;
    }

    if (senderStr.endsWith('@lid') && sock && chatId && chatId.endsWith('@g.us')) {
        try {
            const metadata = await getGroupMetadataCached(sock, chatId);
            const participants = metadata?.participants || [];
            const participant = participants.find((p) => {
                const pIdDigits = digitsOnly(p?.id);
                const pLidDigits = digitsOnly(p?.lid);
                return (
                    p?.lid === senderStr ||
                    p?.id === senderStr ||
                    (senderDigits && pLidDigits === senderDigits) ||
                    (senderDigits && pIdDigits === senderDigits)
                );
            });

            if (participant) {
                const pIdDigits = digitsOnly(participant.id);
                const pLidDigits = digitsOnly(participant.lid);
                if (
                    (botDigits.length >= 7 && pIdDigits === botDigits) ||
                    (botLidDigits.length >= 7 && pLidDigits === botLidDigits) ||
                    (ownerDigits.length >= 7 && (pIdDigits === ownerDigits || pLidDigits === ownerDigits))
                ) {
                    return true;
                }
            }
        } catch (e) {
            console.error('❌ [isOwner] Error checking participant data:', e);
        }
    }

    try {
        return Boolean(await isSudo(senderStr));
    } catch (e) {
        console.error('❌ [isOwner] Error checking sudo:', e);
        return false;
    }
}

module.exports = isOwnerOrSudo;
