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
	validateStatus: (s) => s >= 200 && s < 400,
	headers: {
		'User-Agent':
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
		'Accept': 'application/json, text/plain, */*',
	},
};

function pickDownloadUrl(data) {
	if (!data || typeof data !== 'object') return null;
	const candidates = [
		data?.result?.download,
		data?.result?.downloadUrl,
		data?.result?.url,
		data?.result?.mp3,
		data?.result?.audio,
		data?.result?.data?.downloadUrl,
		data?.result?.data?.url,
		data?.data?.download,
		data?.data?.downloadUrl,
		data?.data?.url,
		data?.data?.mp3,
		data?.dl,
		data?.download,
		data?.downloadUrl,
		data?.url,
	];
	for (const c of candidates) {
		if (typeof c === 'string' && /^https?:\/\//i.test(c.trim())) {
			return c.trim();
		}
	}
	return null;
}

async function fetchMediaBuffer(mediaUrl, label) {
	const res = await axios.get(mediaUrl, {
		...AXIOS_DEFAULTS,
		responseType: 'arraybuffer',
		maxContentLength: 40 * 1024 * 1024,
		headers: {
			...AXIOS_DEFAULTS.headers,
			'Accept': 'audio/*,video/*,*/*;q=0.8',
			'Referer': 'https://www.youtube.com/',
		},
	});

	const buf = Buffer.from(res.data);
	const ct = String(res.headers['content-type'] || '').toLowerCase();
	const head = buf.subarray(0, 64).toString('utf8').toLowerCase();

	if (buf.length < 4096) {
		throw new Error(`${label} media too small (${buf.length}B, ct=${ct})`);
	}
	if (ct.includes('text/html') || head.includes('<!doctype html') || head.includes('<html')) {
		throw new Error(`${label} returned HTML instead of audio (ct=${ct})`);
	}

	const mimetype = ct.startsWith('audio/') ? ct.split(';')[0] : 'audio/mpeg';
	return { buffer: buf, mimetype };
}

async function resolveFromApis(video, query) {
	const u = encodeURIComponent(video.url);
	const q = encodeURIComponent(video.title || query);

	const endpoints = [
		{ name: 'izumi-url', url: `https://izumiiiiiiii.dpdns.org/downloader/youtube?url=${u}&format=mp3` },
		{ name: 'izumi-query', url: `https://izumiiiiiiii.dpdns.org/downloader/youtube-play?query=${q}` },
		{ name: 'okatsu', url: `https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url=${u}` },
		{ name: 'keith', url: `https://apis-keith.vercel.app/download/dlmp3?url=${u}` },
		{ name: 'siputzx', url: `https://api.siputzx.my.id/api/d/ytmp3?url=${u}` },
		{ name: 'delirius', url: `https://delirius-apiofc.vercel.app/download/ytmp3?url=${u}` },
	];

	for (const ep of endpoints) {
		try {
			const res = await axios.get(ep.url, AXIOS_DEFAULTS);
			const dlUrl = pickDownloadUrl(res.data);
			if (!dlUrl) {
				process.stderr.write(`[song] ${ep.name}: no download URL in response\n`);
				continue;
			}
			const media = await fetchMediaBuffer(dlUrl, ep.name);
			const title = res.data?.result?.title || res.data?.data?.title || res.data?.title || video.title;
			process.stderr.write(`[song] ${ep.name}: OK (${media.buffer.length}B, ${media.mimetype})\n`);
			return { ...media, title };
		} catch (err) {
			const status = err?.response?.status || '';
			process.stderr.write(`[song] ${ep.name} failed ${status}: ${err?.message || err}\n`);
		}
	}
	return null;
}

async function resolveWithYtDlp(videoUrl) {
	const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
	const outTemplate = path.join(os.tmpdir(), `wjt_${id}.%(ext)s`);
	const finalMp3 = path.join(os.tmpdir(), `wjt_${id}.mp3`);

	try {
		await execFileAsync(
			'yt-dlp',
			[
				'-f', 'bestaudio[ext=m4a]/bestaudio/best',
				'-x', '--audio-format', 'mp3',
				'--audio-quality', '128K',
				'--no-playlist',
				'-o', outTemplate,
				videoUrl,
			],
			{ timeout: 120000 }
		);

		const candidate = fs.existsSync(finalMp3)
			? finalMp3
			: fs.readdirSync(os.tmpdir()).map((f) => path.join(os.tmpdir(), f)).find((p) => p.startsWith(path.join(os.tmpdir(), `wjt_${id}`)));

		if (!candidate || !fs.existsSync(candidate)) return null;
		const buffer = fs.readFileSync(candidate);
		if (buffer.length < 4096) return null;
		process.stderr.write(`[song] yt-dlp: OK (${buffer.length}B)\n`);
		return { buffer, mimetype: 'audio/mpeg', title: null };
	} catch (err) {
		process.stderr.write(`[song] yt-dlp failed: ${err?.message || err}\n`);
		return null;
	} finally {
		try {
			for (const f of fs.readdirSync(os.tmpdir())) {
				if (f.startsWith(`wjt_${id}`)) {
					fs.unlinkSync(path.join(os.tmpdir(), f));
				}
			}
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
			return sock.sendMessage(
				chatId,
				{ text: 'Usage: .song <song name or YouTube link>' },
				{ quoted: message }
			);
		}

		let video;
		if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)) {
			video = { url: query, title: 'YouTube Audio', timestamp: 'N/A', thumbnail: null };
		} else {
			const search = await yts(query);
			if (!search || !search.videos?.length) {
				return sock.sendMessage(chatId, { text: 'No results found.' }, { quoted: message });
			}
			video = search.videos[0];
		}

		if (video.thumbnail) {
			await sock
				.sendMessage(
					chatId,
					{
						image: { url: video.thumbnail },
						caption: `🎵 Downloading: *${video.title}*\n⏱ Duration: ${video.timestamp || 'N/A'}`,
					},
					{ quoted: message }
				)
				.catch(() => {});
		} else {
			await sock.sendMessage(
				chatId,
				{ text: `🎵 Downloading: *${video.title}*` },
				{ quoted: message }
			);
		}

		const media = (await resolveFromApis(video, query)) || (await resolveWithYtDlp(video.url));
		if (!media) {
			return sock.sendMessage(
				chatId,
				{ text: '❌ Failed to download song. Check console logs for `[song]` errors.' },
				{ quoted: message }
			);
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
					ptt: false,
				},
				{ quoted: message }
			);
		} catch (sendErr) {
			process.stderr.write(`[song] audio send failed, trying document: ${sendErr?.message || sendErr}\n`);
			await sock.sendMessage(
				chatId,
				{
					document: media.buffer,
					mimetype: 'audio/mpeg',
					fileName: `${safeTitle}.mp3`,
				},
				{ quoted: message }
			);
		}
	} catch (err) {
		process.stderr.write(`[song] fatal error: ${err?.message || err}\n`);
		await sock.sendMessage(chatId, { text: '❌ Failed to download song.' }, { quoted: message });
	}
}

module.exports = songCommand;
