const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  ''
).replace(/\/+$/, '');
const SERVICE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  ''
).trim();
const BUCKET = 'stickers';
const CONVERTER_SECRET = String(process.env.STICKER_CONVERTER_SECRET || '').trim();

function runExec(cmd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr || err.message || `${cmd} failed`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function buildCropFilter({ zoom = 1, panX = 0, panY = 0, packname, author }) {
  const safeZoom = Math.max(1, Math.min(3, Number(zoom) || 1));
  const safePanX = Math.max(-0.45, Math.min(0.45, Number(panX) || 0));
  const safePanY = Math.max(-0.45, Math.min(0.45, Number(panY) || 0));

  // Scale to cover 512x512 then apply zoom & normalized pan
  const scaledW = Math.round(512 * safeZoom);
  const scaledH = Math.round(512 * safeZoom);
  const maxOffsetX = Math.max(0, (scaledW - 512) / 2);
  const maxOffsetY = Math.max(0, (scaledH - 512) / 2);
  const cropX = Math.round(
    Math.max(0, Math.min(scaledW - 512, maxOffsetX - safePanX * 512))
  );
  const cropY = Math.round(
    Math.max(0, Math.min(scaledH - 512, maxOffsetY - safePanY * 512))
  );

  const esc = (v) =>
    String(v || '')
      .replace(/\\/g, '\\\\')
      .replace(/:/g, '\\:')
      .replace(/'/g, "\\'");

  const packText = esc(packname || 'WALLYJAYTECH-MD');
  const authorText = esc(author || 'Wally Jay');

  const filters = [
    `scale=512:512:force_original_aspect_ratio=increase`,
    `scale=${scaledW}:${scaledH}`,
    `crop=512:512:${cropX}:${cropY}`,
    `fps=12`,
    `format=rgba`,
  ];

  // drawbox + drawtext watermark (falls back cleanly if fontconfig lacks a font)
  filters.push(
    `drawbox=x=330:y=456:w=170:h=44:color=black@0.62:t=fill`,
    `drawtext=text='${packText}':x=490-text_w:y=462:fontsize=14:fontcolor=#FFD700`,
    `drawtext=text='${authorText}':x=490-text_w:y=480:fontsize=13:fontcolor=white`
  );

  return filters.join(',');
}

async function handleConvertVideoSticker(req, res) {
  if (CONVERTER_SECRET) {
    const provided = String(req.headers['x-converter-secret'] || '').trim();
    if (provided !== CONVERTER_SECRET) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
  }

  if (!SUPABASE_URL || !SERVICE_KEY) {
    return res
      .status(503)
      .json({ success: false, error: 'Missing Supabase credentials' });
  }

  const {
    videoBase64,
    mimeType = 'video/mp4',
    zoom = 1,
    panX = 0,
    panY = 0,
    withAudio = true,
    packname = 'WALLYJAYTECH-MD',
    author = 'Wally Jay',
  } = req.body || {};

  const cleanBase64 = String(videoBase64 || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s+/g, '');
  if (!cleanBase64) {
    return res
      .status(400)
      .json({ success: false, error: 'Missing videoBase64' });
  }

  const id = crypto.randomBytes(6).toString('hex');
  const ext = String(mimeType).includes('webm') ? 'webm' : 'mp4';
  const inPath = path.join(os.tmpdir(), `wjt_vid_${id}.${ext}`);
  const outWebp = path.join(os.tmpdir(), `wjt_anim_${id}.webp`);
  const outOgg = path.join(os.tmpdir(), `wjt_aud_${id}.ogg`);

  try {
    const vidBuf = Buffer.from(cleanBase64, 'base64');
    fs.writeFileSync(inPath, vidBuf);

    const vf = buildCropFilter({ zoom, panX, panY, packname, author });

    await runExec('ffmpeg', [
      '-y',
      '-t',
      '6',
      '-i',
      inPath,
      '-vf',
      vf,
      '-vcodec',
      'libwebp',
      '-lossless',
      '0',
      '-q:v',
      '70',
      '-compression_level',
      '4',
      '-loop',
      '0',
      '-preset',
      'default',
      '-an',
      outWebp,
    ]);

    const fileName = `wjt_${id}.webp`;
    const webpBuf = fs.readFileSync(outWebp);

    const upWebp = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${fileName}`,
      {
        method: 'POST',
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          'Content-Type': 'image/webp',
          'x-upsert': 'true',
        },
        body: webpBuf,
      }
    );
    if (!upWebp.ok) {
      const txt = await upWebp.text().catch(() => '');
      throw new Error(txt || `Sticker upload failed (${upWebp.status})`);
    }

    let audioUrl = null;
    if (withAudio) {
      try {
        await runExec('ffmpeg', [
          '-y',
          '-t',
          '6',
          '-i',
          inPath,
          '-vn',
          '-acodec',
          'libopus',
          '-b:a',
          '64k',
          outOgg,
        ]);
        if (fs.existsSync(outOgg)) {
          const oggBuf = fs.readFileSync(outOgg);
          if (oggBuf.length > 0) {
            const audioName = `wjt_${id}.ogg`;
            const upAud = await fetch(
              `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${audioName}`,
              {
                method: 'POST',
                headers: {
                  apikey: SERVICE_KEY,
                  Authorization: `Bearer ${SERVICE_KEY}`,
                  'Content-Type': 'audio/ogg',
                  'x-upsert': 'true',
                },
                body: oggBuf,
              }
            );
            if (upAud.ok) {
              audioUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${audioName}`;
            }
          }
        }
      } catch {
        // Video may have no audio track; still return animated sticker
      }
    }

    const url = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${fileName}`;
    return res.json({
      success: true,
      id,
      fileName,
      url,
      isAnimated: true,
      animated: true,
      audioUrl,
      hasAudio: Boolean(audioUrl),
    });
  } catch (err) {
    return res
      .status(500)
      .json({ success: false, error: err?.message || 'Conversion failed' });
  } finally {
    for (const p of [inPath, outWebp, outOgg]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {}
    }
  }
}

module.exports = { handleConvertVideoSticker };
