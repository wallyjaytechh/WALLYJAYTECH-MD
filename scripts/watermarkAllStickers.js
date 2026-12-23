require("dotenv").config();
const sharp = require("sharp");

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
const BUCKET = "stickers";
const PACK = "WALLYJAYTECH-MD";
const AUTHOR = "Wally Jay";

const watermarkSvg = Buffer.from(`
  <svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
    <rect x="330" y="456" width="170" height="44" rx="8" fill="rgba(0,0,0,0.62)"/>
    <text x="490" y="474" text-anchor="end" font-family="sans-serif" font-size="14" font-weight="700" fill="#FFD700">${PACK}</text>
    <text x="490" y="492" text-anchor="end" font-family="sans-serif" font-size="13" font-weight="700" fill="#FFFFFF">${AUTHOR}</text>
  </svg>
`);

async function run() {
  const listRes = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prefix: "", limit: 500, offset: 0 }),
  });
  const files = (await listRes.json()).filter((f) => f?.name?.endsWith(".webp"));
  console.log(`Found ${files.length} stickers to watermark...`);

  for (const f of files) {
    try {
      const url = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${f.name}`;
      const raw = Buffer.from(await (await fetch(url)).arrayBuffer());

      const out = await sharp(raw, { animated: true, limitInputPixels: false })
        .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .composite([{ input: watermarkSvg, gravity: "southeast", tile: false }])
        .webp({ quality: 75, effort: 4, loop: 0 })
        .toBuffer();

      const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${f.name}`, {
        method: "POST",
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          "Content-Type": "image/webp",
          "x-upsert": "true",
        },
        body: out,
      });
      console.log(up.ok ? `OK: ${f.name}` : `FAIL (${up.status}): ${f.name}`);
    } catch (e) {
      console.log(`ERR ${f.name}:`, e.message);
    }
  }
  console.log("Done.");
}

run();
