const axios = require('axios');
const yts = require('yt-search');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const AXIOS_DEFAULTS = {
	timeout: 45000,
	maxRedirects: 5,
	headers: {
		'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
		'Accept': 'application/json, text/plain, */*'
	}
};

async function tryRequest(getter, attempts = 2) {
	let lastError;
	for (let attempt = 1; attempt <= attempts; attempt++) {
		try {
			return await getter();
		} catch (err) {
			lastError = err;
			if (attempt < attempts) {
				await new Promise(r => setTimeout(r, 800 * attempt));
			}
		}
	}
	throw lastError;
}

function pickDownloadUrl(data) {
	if (!data) return null;
	return (
		data?.result?.download ||
		data?.result?.downloadUrl ||
		data?.result?.url ||
		data?.result?.mp3 ||
		data?.data?.download ||
		data?.data?.downloadUrl ||
		data?.data?.url ||
		data?.dl ||
		data?.downloadUrl ||
		null
	);
}

async function fetchBufferFromUrl(mediaUrl) {
	if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) return null;

	const res = await tryRequest(
		() =>
			axios.get(mediaUrl, {
				...AXIOS_DEFAULTS,
				responseType: 'arraybuffer',
				maxContentLength: 30 * 1024 * 1024,
				headers: {
					...AXIOS_DEFAULTS.headers,
					'Accept': 'audio/*,*/*;q=0.8'
				}
			}),
		2
	);

	const buf = Buffer.from(res.data);
	const ct = String(res.headers['content-type'] || '').toLowerCase();

	// Reject empty/HTML error responses
	if (buf.length < 2048) return null;
	if (ct.includes('text/html') || ct.includes('application/json')) return null;

	const mimetype = ct.startsWith('audio/') ? ct.split(';')[0] : 'audio/mpeg';
	return { buffer: buf, mimetype };
}

async function resolveAudioFromProviders(video, rawText) {
	const encodedUrl = encodeURIComponent(video.url);
	const query = video.title || rawText;
	const encodedQuery = encodeURIComponent(query);

	const candidates = [
		// 1) Izumi by URL
		async () => {
			const res = await tryRequest(() =>
				axios.get(`https://izumiiiiiiii.dpdns.org/downloader/youtube?url=${encodedUrl}&format=mp3`, AXIOS_DEFAULTS)
			);
			return { url: pickDownloadUrl(res?.data), title: res?.data?.result?.title };
		},
		// 2) Izumi by query
		async () => {
			const res = await tryRequest(() =>
				axios.get(`https://izumiiiiiiii.dpdns.org/downloader/youtube-play?query=${encodedQuery}`, AXIOS_DEFAULTS)
			);
			return { url: pickDownloadUrl(res?.data), title: res?.data?.result?.title };
		},
		// 3) Okatsu fallback
		async () => {
			const res = await tryRequest(() =>
				axios.get(`https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url=${encodedUrl}`, AXIOS_DEFAULTS)
			);
			return { url: pickDownloadUrl(res?.data), title: res?.data?.title };
		},
		// 4) Extra hosted fallbacks
		async () => {
			const res = await tryRequest(() =>
				axios.get(`https://apis-keith.vercel.app/download/dlmp3?url=${encodedUrl}`, AXIOS_DEFAULTS)
			);
			return { url: pickDownloadUrl(res?.data), title: res?.data?.result?.title };
		},
		async () => {
			const res = await tryRequest(() =>
				axios.get(`https://api.siputzx.my.id/api/d/ytmp3?url=${encodedUrl}`, AXIOS_DEFAULTS)
			);
			return { url: pickDownloadUrl(res?.data), title: res?.data?.data?.title };
		}
	];

	for (const getCandidate of candidates) {
		try {
			const info = await getCandidate();
			if (!info?.url) continue;
			const media = await fetchBufferFromUrl(info.url);
			if (media) {
				return { ...media, title: info.title || video.title };
			}
		} catch (err) {
			console.warn('[song] provider attempt failed:', err?.response?.status || err?.message);
		}
	}

	return null;
}

async function resolveAudioViaYtDlp(videoUrl) {
	const outPath = path.join(os.tmpdir(), `wjt_song_${Date.now()}.mp3`);
	try {
		await execFileAsync(
			'yt-dlp',
			['-x', '--audio-format', 'mp3', '--no-playlist', '-o', outPath, videoUrl],
			{ timeout: 90000 }
		);
		if (!fs.existsSync(outPath)) return null;
		const buffer = fs.readFileSync(outPath);
		if (buffer.length < 2048) return null;
		return { buffer, mimetype: 'audio/mpeg', title: null };
	} catch (err) {
		console.warn('[song] yt-dlp fallback failed:', err?.message || err);
		return null;
	} finally {
		try {
			if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
		} catch {}
	}
}

async function songCommand(sock, chatId, message) {
	try {
		const rawText =
			message.message?.conversation ||
			message.message?.extendedTextMessage?.text ||
			'';
		const query = rawText.split(/\s+/).slice(1).join(' ').trim();

		if (!query) {
			await sock.sendMessage(
				chatId,
				{ text: 'Usage: .song <song name or YouTube link>' },
				{ quoted: message }
			);
			return;
		}

		let video;
		if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)) {
			video = { url: query, title: 'YouTube Audio', timestamp: 'N/A', thumbnail: null };
		} else {
			const search = await yts(query);
			if (!search || !search.videos?.length) {
				await sock.sendMessage(chatId, { text: 'No results found.' }, { quoted: message });
				return;
			}
			video = search.videos[0];
		}

		if (video.thumbnail) {
			await sock.sendMessage(
				chatId,
				{
					image: { url: video.thumbnail },
					caption: `🎵 Downloading: *${video.title}*\n⏱ Duration: ${video.timestamp || 'N/A'}`
				},
				{ quoted: message }
			).catch(() => {});
		} else {
			await sock.sendMessage(
				chatId,
				{ text: `🎵 Downloading: *${video.title}*` },
				{ quoted: message }
			);
		}

		const media =
			(await resolveAudioFromProviders(video, query)) ||
			(await resolveAudioViaYtDlp(video.url));

		if (!media) {
			await sock.sendMessage(chatId, { text: '❌ Failed to download song.' }, { quoted: message });
			return;
		}

		const safeTitle = String(media.title || video.title || 'song')
			.replace(/[\\/:*?"<>|]/g, '')
			.trim();

		try {
			await sock.sendMessage(
				chatId,
				{
					audio: media.buffer,
					mimetype: media.mimetype,
					fileName: `${safeTitle}.mp3`,
					ptt: false
				},
				{ quoted: message }
			);
		} catch {
			await sock.sendMessage(
				chatId,
				{
					document: media.buffer,
					mimetype: 'audio/mpeg',
					fileName: `${safeTitle}.mp3`
				},
				{ quoted: message }
			);
		}
	} catch (err) {
		console.error('Song command error:', err);
		await sock.sendMessage(chatId, { text: '❌ Failed to download song.' }, { quoted: message });
	}
}

module.exports = songCommand;
