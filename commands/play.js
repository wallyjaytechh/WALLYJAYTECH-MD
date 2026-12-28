const yts = require("yt-search");
const axios = require("axios");
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const PROVIDERS = [
  (url) => `https://apis-keith.vercel.app/download/dlmp3?url=${encodeURIComponent(url)}`,
  (url) => `https://api.siputzx.my.id/api/d/ytmp3?url=${encodeURIComponent(url)}`,
  (url) => `https://delirius-apiofc.vercel.app/download/ytmp3?url=${encodeURIComponent(url)}`,
];

function pickDownloadUrl(data) {
  return (
    data?.result?.downloadUrl ||
    data?.result?.url ||
    data?.data?.downloadUrl ||
    data?.data?.url ||
    data?.downloadUrl ||
    null
  );
}

async function downloadViaApis(videoUrl) {
  for (const build of PROVIDERS) {
    const endpoint = build(videoUrl);
    try {
      const { data } = await axios.get(endpoint, {
        timeout: 25000,
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      const dlUrl = pickDownloadUrl(data);
      if (!dlUrl) {
        console.warn("[play] no downloadUrl from:", endpoint);
        continue;
      }

      const res = await axios.get(dlUrl, {
        responseType: "arraybuffer",
        timeout: 45000,
        maxContentLength: 25 * 1024 * 1024,
        headers: { "User-Agent": "Mozilla/5.0" },
      });

      const ct = String(res.headers["content-type"] || "");
      const buf = Buffer.from(res.data);
      if (buf.length < 2048 || ct.includes("text/html")) {
        console.warn("[play] invalid media payload from:", dlUrl, ct, buf.length);
        continue;
      }

      return {
        buffer: buf,
        mimetype: ct.includes("audio/") ? ct.split(";")[0] : "audio/mpeg",
        title: data?.result?.title || data?.data?.title || null,
      };
    } catch (err) {
      console.warn("[play] provider failed:", endpoint, err?.response?.status || err?.message);
    }
  }
  return null;
}

async function downloadViaYtDlp(videoUrl) {
  const outFile = path.join(os.tmpdir(), `wjt_${Date.now()}.mp3`);
  try {
    await execFileAsync(
      "yt-dlp",
      ["-x", "--audio-format", "mp3", "--no-playlist", "-o", outFile, videoUrl],
      { timeout: 90000 }
    );
    if (!fs.existsSync(outFile)) return null;
    const buffer = fs.readFileSync(outFile);
    return buffer.length > 2048 ? { buffer, mimetype: "audio/mpeg", title: null } : null;
  } catch (err) {
    console.warn("[play] yt-dlp fallback failed:", err?.message || err);
    return null;
  } finally {
    try {
      if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
    } catch {}
  }
}

async function playCommand(sock, chatId, message) {
  const text =
    message.message?.conversation ||
    message.message?.extendedTextMessage?.text ||
    "";
  const query = text.split(" ").slice(1).join(" ").trim();
  if (!query) {
    return sock.sendMessage(chatId, { text: "*What song do you want to download?*" });
  }

  const { videos } = await yts(query);
  if (!videos?.length) {
    return sock.sendMessage(chatId, { text: "*No songs found!*" });
  }

  const video = videos[0];
  await sock.sendMessage(chatId, {
    text: `🎵 Downloading: *${video.title}*\n⏱ Duration: ${video.timestamp || "N/A"}`,
  });

  const media = (await downloadViaApis(video.url)) || (await downloadViaYtDlp(video.url));
  if (!media) {
    return sock.sendMessage(chatId, {
      text: "❌ Failed to download song. All audio sources are currently blocked or down.",
    });
  }

  const safeTitle = (media.title || video.title || "audio").replace(/[\\/:*?"<>|]/g, "").trim();
  await sock.sendMessage(
    chatId,
    {
      audio: media.buffer,
      mimetype: media.mimetype,
      ptt: false,
      fileName: `${safeTitle}.mp3`,
    },
    { quoted: message }
  );
}

module.exports = playCommand;
