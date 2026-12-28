const axios = require('axios');
const yts = require('yt-search');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const EXTRA_BIN_DIRS = [
	path.join(os.homedir(), 'bin'),
	path.join(os.homedir(), '.local', 'bin'),
	'/usr/local/bin',
	'/usr/bin',
];

function findBinary(name) {
	const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
	const dirs = [...new Set([...EXTRA_BIN_DIRS, ...envPath])];
	const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];

	for (const dir of dirs) {
		for (const ext of exts) {
			const candidate = path.join(dir, `${name}${ext}`);
			if (fs.existsSync(candidate)) {
				return candidate;
			}
		}
	}
	return name;
}

function buildSearchPath() {
	const current = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
	return [...new Set([...EXTRA_BIN_DIRS, ...current])].join(path.delimiter);
}

function resolveCookieFile() {
	const candidates = [
		process.env.YTDLP_COOKIES_FILE,
		path.join(process.cwd(), 'cookies.txt'),
		path.join(__dirname, '..', 'cookies.txt'),
	].filter(Boolean);

	for (const file of candidates) {
		if (fs.existsSync(file)) return file;
	}

	if (process.env.YTDLP_COOKIES_B64) {
		const tmpCookie = path.join(os.tmpdir(), `wally_cookies_${process.pid}.txt`);
		fs.writeFileSync(
			tmpCookie,
			Buffer.from(process.env.YTDLP_COOKIES_B64, 'base64').toString('utf8'),
			{ mode: 0o600 }
		);
		return tmpCookie;
	}

	return null;
}

function isValidAudioBuffer(buf) {
	if (!Buffer.isBuffer(buf) || buf.length < 4096) return false;
	const head = buf.subarray(0, 64).toString('utf8').toLowerCase();
	if (head.includes('<!doctype html') || head.includes('<html')) return false;
	return true;
}

async function resolveWithAudioApi(videoUrl) {
	const apiUrl = (process.env.AUDIO_API_URL || '').trim();
	const apiKey = (process.env.AUDIO_API_KEY || '').trim();
	if (!apiUrl) return null;

	try {
		const res = await axios.get(apiUrl, {
			params: { url: videoUrl },
			headers: apiKey ? { 'x-api-key': apiKey } : {},
			responseType: 'arraybuffer',
			timeout: 180000,
			maxContentLength: 50 * 1024 * 1024,
		});

		const buffer = Buffer.from(res.data);
		if (!isValidAudioBuffer(buffer)) return null;
		return { buffer, mimetype: 'audio/mpeg' };
	} catch (err) {
		process.stderr.write(`[song] audio-api failed: ${err?.message || err}\n`);
		return null;
	}
}

async function resolveWithYtDlp(videoUrl) {
	const ytdlpBin = findBinary('yt-dlp');
	const ffmpegBin = findBinary('ffmpeg');
	const nodeBin = process.execPath && fs.existsSync(process.execPath) ? process.execPath : findBinary('node');
	const cookieFile = resolveCookieFile();

	const workDir = os.tmpdir();
	const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
	const outTemplate = path.join(workDir, `song_${id}.%(ext)s`);
	const finalMp3 = path.join(workDir, `song_${id}.mp3`);

	const args = [];
	if (cookieFile) {
		args.push('--cookies', cookieFile);
	}
	if (process.env.YTDLP_PROXY && process.env.YTDLP_PROXY.trim()) {
		args.push('--proxy', process.env.YTDLP_PROXY.trim());
	}
	if (nodeBin && fs.existsSync(nodeBin)) {
		args.push('--js-runtimes', `node:${nodeBin}`);
	}
	if (ffmpegBin && fs.existsSync(ffmpegBin)) {
		args.push('--ffmpeg-location', path.dirname(ffmpegBin));
	}

	args.push(
		'-f', 'bestaudio[ext=m4a]/bestaudio/best',
		'-x',
		'--audio-format', 'mp3',
		'--audio-quality', '128K',
		'--no-playlist',
		'-o', outTemplate,
		videoUrl
	);

	try {
		await execFileAsync(ytdlpBin, args, {
			timeout: 180000,
			maxBuffer: 10 * 1024 * 1024,
			env: {
				...process.env,
				PATH: buildSearchPath(),
			},
		});

		const candidate = fs.existsSync(finalMp3)
			? finalMp3
			: fs
					.readdirSync(workDir)
					.map((f) => path.join(workDir, f))
					.find((p) => p.startsWith(path.join(workDir, `song_${id}`)) && p.endsWith('.mp3'));

		if (!candidate || !fs.existsSync(candidate)) {
			return null;
		}

		const buffer = fs.readFileSync(candidate);
		if (!isValidAudioBuffer(buffer)) {
			return null;
		}

		return { buffer, mimetype: 'audio/mpeg' };
	} catch (err) {
		process.stderr.write(`[song] yt-dlp failed: ${err?.message || err}\n`);
		return null;
	} finally {
		try {
			for (const file of fs.readdirSync(workDir)) {
				if (file.startsWith(`song_${id}`)) {
					fs.unlinkSync(path.join(workDir, file));
				}
			}
		} catch {}
	}
}

async function fetchThumbnailBuffer(url) {
	if (!url) return null;
	try {
		const res = await axios.get(url, {
			responseType: 'arraybuffer',
			timeout: 15000,
			maxRedirects: 5,
		});
		return Buffer.from(res.data);
	} catch {
		return null;
	}
}

async function searchCandidates(query) {
	const queries = [
		query,
		`${query} official audio`,
		`${query} audio`,
		`${query} lyrics`,
	];
	const seen = new Set();
	const results = [];

	for (const q of queries) {
		try {
			const res = await yts(q);
			for (const video of res?.videos || []) {
				if (!video?.url || seen.has(video.url)) continue;
				seen.add(video.url);
				results.push(video);
				if (results.length >= 6) return results;
			}
		} catch {}
	}

	return results;
}

function extractQuery(message) {
	const rawText =
		message.message?.conversation ||
		message.message?.extendedTextMessage?.text ||
		message.message?.imageMessage?.caption ||
		'';
	return rawText.trim().split(/\s+/).slice(1).join(' ').trim();
}

async function songCommand(sock, chatId, message) {
	try {
		const query = extractQuery(message);
		if (!query) {
			return sock.sendMessage(
				chatId,
				{ text: 'Usage: .song <song name or YouTube link>' },
				{ quoted: message }
			);
		}

		let candidates;
		if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)) {
			candidates = [
				{
					url: query,
					title: 'YouTube Audio',
					timestamp: 'N/A',
					thumbnail: null,
				},
			];
		} else {
			candidates = await searchCandidates(query);
			if (!candidates.length) {
				return sock.sendMessage(
					chatId,
					{ text: 'No matching songs found.' },
					{ quoted: message }
				);
			}
		}

		const primary = candidates[0];
		const thumbBuffer = await fetchThumbnailBuffer(primary.thumbnail);

		if (thumbBuffer) {
			await sock
				.sendMessage(
					chatId,
					{
						image: thumbBuffer,
						caption: `🎵 Downloading: *${primary.title}*\n⏱ Duration: ${primary.timestamp || 'N/A'}`,
					},
					{ quoted: message }
				)
				.catch(() => {});
		} else {
			await sock
				.sendMessage(
					chatId,
					{ text: `🎵 Downloading: *${primary.title}*` },
					{ quoted: message }
				)
				.catch(() => {});
		}

		let audio = null;
		let chosen = primary;

		for (const video of candidates.slice(0, 3)) {
			chosen = video;
			audio = await resolveWithAudioApi(video.url);
			if (!audio) {
				audio = await resolveWithYtDlp(video.url);
			}
			if (audio) break;
		}

		if (!audio) {
			const fallbackList = candidates
				.slice(0, 3)
				.map((v, i) => `${i + 1}. *${v.title}* (${v.timestamp || 'N/A'})\n${v.url}`)
				.join('\n\n');

			return sock.sendMessage(
				chatId,
				{
					text: `❌ Could not extract audio right now.\n\nTop matches:\n${fallbackList}`,
				},
				{ quoted: message }
			);
		}

		const safeTitle = String(chosen.title || 'song')
			.replace(/[\\/:*?"<>|]/g, '')
			.trim();

		try {
			await sock.sendMessage(
				chatId,
				{
					audio: audio.buffer,
					mimetype: audio.mimetype,
					fileName: `${safeTitle}.mp3`,
					ptt: false,
				},
				{ quoted: message }
			);
		} catch (sendErr) {
			process.stderr.write(`[song] audio send failed, falling back to document: ${sendErr?.message || sendErr}\n`);
			await sock.sendMessage(
				chatId,
				{
					document: audio.buffer,
					mimetype: 'audio/mpeg',
					fileName: `${safeTitle}.mp3`,
				},
				{ quoted: message }
			);
		}
	} catch (err) {
		process.stderr.write(`[song] fatal error: ${err?.message || err}\n`);
		await sock.sendMessage(
			chatId,
			{ text: '❌ Failed to download song.' },
			{ quoted: message }
		);
	}
}

module.exports = songCommand;
