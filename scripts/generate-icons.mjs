#!/usr/bin/env node
/**
 * Generates crisp anti-aliased PWA PNG icons (192x192, 512x512, 512x512-maskable)
 * using zero external dependencies (pure Node zlib + signed-distance rounded-rect rasterizer).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// Standard IEEE 802.3 CRC-32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const body = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function blendOver(dst, sr, sg, sb, sa) {
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[0] = Math.round((sr * sa + dst[0] * da * (1 - sa)) / outA);
  dst[1] = Math.round((sg * sa + dst[1] * da * (1 - sa)) / outA);
  dst[2] = Math.round((sb * sa + dst[2] * da * (1 - sa)) / outA);
  dst[3] = Math.round(outA * 255);
}

function renderIcon(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = size / 512;
  const aa = 1.25; // pixel-space antialiasing softness in 512 coord space

  // Maskable icons fill full square bleed and keep tiles inside safe 80% center zone
  const tileScale = maskable ? 0.8 : 1.0;
  const tileOffset = maskable ? 512 * 0.1 : 0;

  const tiles = [
    { x: 108, y: 108, w: 128, h: 128, r: 34, color: [255, 255, 255, 1.0], gradient: false },
    { x: 276, y: 108, w: 128, h: 128, r: 34, color: [255, 255, 255, 0.56], gradient: false },
    { x: 108, y: 276, w: 128, h: 128, r: 34, color: [255, 255, 255, 0.56], gradient: false },
    { x: 276, y: 276, w: 128, h: 128, r: 34, color: [0, 113, 227, 1.0], gradient: true },
  ].map((t) => ({
    cx: (t.x + t.w / 2) * tileScale + tileOffset,
    cy: (t.y + t.h / 2) * tileScale + tileOffset,
    hx: (t.w / 2) * tileScale,
    hy: (t.h / 2) * tileScale,
    r: t.r * tileScale,
    color: t.color,
    gradient: t.gradient,
  }));

  for (let y = 0; y < size; y++) {
    const vy = (y + 0.5) / scale;
    for (let x = 0; x < size; x++) {
      const vx = (x + 0.5) / scale;
      const px = [0, 0, 0, 0];

      // Background rounded square (or full square for maskable)
      const bgAlpha = maskable
        ? 1
        : 1 - smoothstep(-aa, aa, sdRoundedBox(vx - 256, vy - 256, 256, 256, 116));

      if (bgAlpha > 0) {
        const g = (vx + vy) / 1024;
        const br = Math.round(38 * (1 - g) + 20 * g);
        const bg = Math.round(38 * (1 - g) + 20 * g);
        const bb = Math.round(41 * (1 - g) + 22 * g);
        blendOver(px, br, bg, bb, bgAlpha);

        // Subtle inner rim highlight for non-maskable icons
        if (!maskable) {
          const innerD = Math.abs(sdRoundedBox(vx - 256, vy - 256, 250, 250, 110));
          const rimAlpha = (1 - smoothstep(1.5, 4.5, innerD)) * 0.08 * bgAlpha;
          if (rimAlpha > 0) {
            blendOver(px, 255, 255, 255, rimAlpha);
          }
        }
      }

      // 2x2 brand tiles
      for (const t of tiles) {
        const d = sdRoundedBox(vx - t.cx, vy - t.cy, t.hx, t.hy, t.r);
        const cov = 1 - smoothstep(-aa, aa, d);
        if (cov > 0) {
          if (t.gradient) {
            const tg = Math.max(0, Math.min(1, ((vx - (t.cx - t.hx)) + (vy - (t.cy - t.hy))) / (t.hx * 4)));
            const r = Math.round(47 * (1 - tg) + 0 * tg);
            const g = Math.round(140 * (1 - tg) + 113 * tg);
            const b = Math.round(255 * (1 - tg) + 227 * tg);
            blendOver(px, r, g, b, cov * t.color[3]);
          } else {
            blendOver(px, t.color[0], t.color[1], t.color[2], cov * t.color[3]);
          }
        }
      }

      const idx = (y * size + x) * 4;
      buf[idx] = px[0];
      buf[idx + 1] = px[1];
      buf[idx + 2] = px[2];
      buf[idx + 3] = px[3];
    }
  }

  return encodePng(size, size, buf);
}

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-512-maskable.png', size: 512, maskable: true },
];

for (const t of targets) {
  const png = renderIcon(t.size, t.maskable);
  const fullPath = path.join(outDir, t.file);
  fs.writeFileSync(fullPath, png);
  console.log(`Generated ${t.file} (${t.size}x${t.size}, ${png.length} bytes)`);
}
