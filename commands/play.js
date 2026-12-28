const yts = require("yt-search");
const axios = require("axios");

const AUDIO_PROVIDERS = [
  (url) => `https://apis-keith.vercel.app/download/dlmp3?url=${encodeURIComponent(url)}`,
  (url) => `https://api.siputzx.my.id/api/d/ytmp3?url=${encodeURIComponent(url)}`,
  (url) => `https://delirius-apiofc.vercel.app/download/ytmp3?url=${encodeURIComponent(url)}`,
];

function extractAudioUrl(payload) {
  if (!payload) return null;
  return (
    payload?.result?.downloadUrl ||
    payload?.result?.url ||
    payload?.data?.downloadUrl ||
    payload?.data?.url ||
    payload?.downloadUrl ||
    null
  );
}

async function resolveAudioStream(videoUrl) {
  for (const buildUrl of AUDIO_PROVIDERS) {
    try {
      const { data } = await axios.get(buildUrl(videoUrl), {
        timeout: 25000,
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      const audioUrl = extractAudioUrl(data);
      if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) continue;

      const mediaRes = await axios.get(audioUrl, {
        responseType: "arraybuffer",
        timeout: 45000,
        maxContentLength: 25 * 1024 * 1024,
        headers: { "User-Agent": "Mozilla/5.0" },
      });

      const contentType = String(mediaRes.headers["content-type"] || "");
      const buffer = Buffer.from(mediaRes.data);
      if (buffer.length < 1024 || contentType.includes("text/html")) continue;

      return {
        buffer,
        title: data?.result?.title || data?.data?.title || null,
        mimetype: contentType.includes("audio/") ? contentType.split(";")[0] : "audio/mpeg",
      };
    } catch {
      // Try next provider
    }
  }
  return null;
}

async function playCommand(sock, chatId, message) {
  try {
    const text =
      message.message?.conversation ||
      message.message?.extendedTextMessage?.text ||
      "";
    const searchQuery = text.split(" ").slice(1).join(" ").trim();

    if (!searchQuery) {
      return await sock.sendMessage(chatId, {
        text: "*What song do you want to download?*",
      });
    }

    const { videos } = await yts(searchQuery);
    if (!videos || videos.length === 0) {
      return await sock.sendMessage(chatId, {
        text: "*No songs found!*",
      });
    }

    const video = videos[0];
    if (video.seconds && video.seconds > 900) {
      return await sock.sendMessage(chatId, {
        text: "*Track is longer than 15 minutes. Please try a shorter song.*",
      });
    }

    await sock.sendMessage(chatId, {
      text: `*Downloading:* ${video.title}`,
    });

    const resolved = await resolveAudioStream(video.url);
    if (!resolved) {
      return await sock.sendMessage(chatId, {
        text: "*All audio download providers are currently unavailable. Please try again later.*",
      });
    }

    const safeTitle = (resolved.title || video.title || "audio")
      .replace(/[\\/:*?"<>|]/g, "")
      .trim();

    await sock.sendMessage(
      chatId,
      {
        audio: resolved.buffer,
        mimetype: resolved.mimetype,
        ptt: false,
        fileName: `${safeTitle}.mp3`,
      },
      { quoted: message }
    );
  } catch (error) {
    console.error("Error in playCommand:", error?.message || error);
    await sock.sendMessage(chatId, {
      text: "*Download failed. Please try again later.*",
    });
  }
}

module.exports = playCommand;
