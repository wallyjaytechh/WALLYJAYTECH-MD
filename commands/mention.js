const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const DATA_PATH = path.join(__dirname, '..', 'data', 'mention.json');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

function loadState() {
	try {
		const raw = fs.readFileSync(DATA_PATH, 'utf8');
		const state = JSON.parse(raw);
		if (state && typeof state.assetPath === 'string' && state.assetPath.endsWith('assets/mention_default.webp')) {
			return { enabled: !!state.enabled, assetPath: '', type: 'text' };
		}
		return state;
	} catch {
		return { enabled: false, assetPath: '', type: 'text' };
	}
}

function saveState(state) {
	fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
	fs.writeFileSync(DATA_PATH, JSON.stringify(state, null, 2));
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

async function isJidMatchingBot(sock, jid, botIds, botNums) {
	if (!jid) return false;
	const str = String(jid);
	const userPart = normalizeUserPart(str);

	if (botIds.has(str) || botNums.has(userPart)) return true;

	// Resolve @lid mention to phone number JID if Baileys lidMapping is available
	if (str.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
		try {
			const pn = await sock.signalRepository.lidMapping.getPNForLID(str);
			const pnNum = normalizeUserPart(pn);
			if (pnNum && botNums.has(pnNum)) return true;
		} catch {}
	}

	return false;
}

async function handleMentionDetection(sock, chatId, message) {
	try {
		if (message.key?.fromMe) return;

		const state = loadState();
		if (!state.enabled) return;

		const { ids: botIds, nums: botNums } = await getBotIdentifiers(sock);
		if (!botNums.size) return;

		const msg = unwrapMessage(message.message);

		// Collect contextInfo from all common message types
		const contexts = [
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

		if (Array.isArray(msg.extendedTextMessage?.mentionedJid)) {
			mentioned.push(...msg.extendedTextMessage.mentionedJid);
		}
		if (Array.isArray(msg.mentionedJid)) {
			mentioned.push(...msg.mentionedJid);
		}

		let isBotMentioned = false;

		if (mentioned.length > 0) {
			for (const jid of mentioned) {
				if (await isJidMatchingBot(sock, jid, botIds, botNums)) {
					isBotMentioned = true;
					break;
				}
			}
		}

		// Fallback: check raw text/caption for @botNumber or @botLid
		if (!isBotMentioned) {
			const rawText = String(
				msg.conversation ||
				msg.extendedTextMessage?.text ||
				msg.imageMessage?.caption ||
				msg.videoMessage?.caption ||
				msg.documentMessage?.caption ||
				''
			);
			if (rawText) {
				const compact = rawText.replace(/\s+/g, '');
				for (const num of botNums) {
					const re = new RegExp(`@${num}\\b`);
					if (re.test(compact)) {
						isBotMentioned = true;
						break;
					}
				}
			}
		}

		if (!isBotMentioned) return;

		// Send custom asset or default fallback
		if (!state.assetPath) {
			await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
			return;
		}

		const assetPath = path.join(__dirname, '..', state.assetPath);
		if (!fs.existsSync(assetPath)) {
			await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
			return;
		}

		try {
			if (state.type === 'sticker') {
				await sock.sendMessage(chatId, { sticker: fs.readFileSync(assetPath) }, { quoted: message });
				return;
			}

			const payload = {};
			if (state.type === 'image') {
				payload.image = fs.readFileSync(assetPath);
			} else if (state.type === 'video') {
				payload.video = fs.readFileSync(assetPath);
				if (state.gifPlayback) payload.gifPlayback = true;
			} else if (state.type === 'audio') {
				payload.audio = fs.readFileSync(assetPath);
				payload.mimetype = state.mimetype || 'audio/mpeg';
				if (typeof state.ptt === 'boolean') payload.ptt = state.ptt;
			} else if (state.type === 'document' || state.type === 'file') {
				payload.document = fs.readFileSync(assetPath);
				payload.mimetype = state.mimetype || 'application/octet-stream';
				payload.fileName = state.fileName || path.basename(assetPath);
			} else if (state.type === 'text') {
				payload.text = fs.readFileSync(assetPath, 'utf8') || 'Hi';
			} else {
				payload.text = 'Hi';
			}

			await sock.sendMessage(chatId, payload, { quoted: message });
		} catch (e) {
			await sock.sendMessage(chatId, { text: 'Hi' }, { quoted: message });
		}
	} catch (err) {
		console.error('handleMentionDetection error:', err);
	}
}

async function mentionToggleCommand(sock, chatId, message, args, isOwner) {
	if (!isOwner) {
		return sock.sendMessage(chatId, { text: 'Only Owner or Sudo can use this command.' }, { quoted: message });
	}
	const rawArg = Array.isArray(args) ? args.join(' ') : String(args || '');
	const onoff = rawArg.trim().toLowerCase();
	if (!['on', 'off'].includes(onoff)) {
		return sock.sendMessage(chatId, { text: 'Usage: .mention on|off' }, { quoted: message });
	}
	const state = loadState();
	state.enabled = onoff === 'on';
	saveState(state);
	return sock.sendMessage(
		chatId,
		{ text: `Mention reply ${state.enabled ? 'enabled' : 'disabled'}.` },
		{ quoted: message }
	);
}

async function setMentionCommand(sock, chatId, message, isOwner) {
	if (!isOwner) {
		return sock.sendMessage(chatId, { text: 'Only Owner or Sudo can use this command.' }, { quoted: message });
	}

	const unwrapped = unwrapMessage(message.message);
	const ctx =
		unwrapped.extendedTextMessage?.contextInfo ||
		unwrapped.imageMessage?.contextInfo ||
		unwrapped.videoMessage?.contextInfo;
	const qMsg = unwrapMessage(ctx?.quotedMessage);

	if (!qMsg || !Object.keys(qMsg).length) {
		return sock.sendMessage(
			chatId,
			{ text: 'Reply to a message or media (sticker/image/video/audio/document).' },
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
			{ text: 'Unsupported. Reply to text/sticker/image/video/audio/document.' },
			{ quoted: message }
		);
	}

	if (type === 'text') {
		buf = Buffer.from(qMsg.conversation || qMsg.extendedTextMessage?.text || '', 'utf8');
		if (!buf.length) return sock.sendMessage(chatId, { text: 'Empty text.' }, { quoted: message });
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
			return sock.sendMessage(chatId, { text: 'Failed to download media.' }, { quoted: message });
		}
	}

	if (buf.length > 5 * 1024 * 1024) {
		return sock.sendMessage(chatId, { text: 'File too large. Max 5 MB.' }, { quoted: message });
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

	// Clean up previous custom mention files
	const stateBefore = loadState();
	try {
		fs.mkdirSync(ASSETS_DIR, { recursive: true });
		for (const f of fs.readdirSync(ASSETS_DIR)) {
			if (f.startsWith('mention_custom.')) {
				try { fs.unlinkSync(path.join(ASSETS_DIR, f)); } catch {}
			}
		}
		if (
			stateBefore.assetPath &&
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

	const outName = `mention_custom.${ext}`;
	const outPath = path.join(ASSETS_DIR, outName);
	try {
		fs.writeFileSync(outPath, buf);
	} catch (e) {
		console.error('write error:', e);
		return sock.sendMessage(chatId, { text: 'Failed to save file.' }, { quoted: message });
	}

	const state = loadState();
	state.assetPath = path.join('assets', outName);
	state.type = type;
	delete state.mimetype;
	delete state.ptt;
	delete state.gifPlayback;
	delete state.fileName;

	if (type === 'audio') {
		state.mimetype = mimetype;
		state.ptt = ptt;
	} else if (type === 'video') {
		state.gifPlayback = gifPlayback;
	} else if (type === 'document') {
		state.mimetype = mimetype || 'application/octet-stream';
		state.fileName = fileName || outName;
	}

	saveState(state);
	return sock.sendMessage(chatId, { text: 'Mention reply media updated.' }, { quoted: message });
}

module.exports = { handleMentionDetection, mentionToggleCommand, setMentionCommand };
