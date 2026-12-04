#!/usr/bin/env node
/**
 * Verifies the Vite production bundle in dist/:
 *  1. Ensures dist/index.html exists.
 *  2. Ensures EVERY file is strictly under Cloudflare Workers' 25 MiB Static Assets cap.
 *  3. Ensures ZERO legacy .wasm or .rs artifacts slipped into dist/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
const MAX_CF_ASSET_BYTES = 25 * 1024 * 1024; // 25 MiB

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, files);
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

if (!fs.existsSync(distDir) || !fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[verify-dist] ERROR: dist/index.html not found. Run `vite build` first.');
  process.exit(1);
}

const files = walk(distDir).sort();
let totalBytes = 0;
let largestFile = { rel: '', size: 0 };
const errors = [];

console.log(`[verify-dist] Inspecting ${files.length} files in dist/:`);
for (const file of files) {
  const rel = path.relative(distDir, file);
  const stat = fs.statSync(file);
  totalBytes += stat.size;
  if (stat.size > largestFile.size) {
    largestFile = { rel, size: stat.size };
  }

  const lower = rel.toLowerCase();
  if (lower.endsWith('.wasm') || lower.endsWith('.rs') || lower.includes('cargo')) {
    errors.push(`Disallowed legacy artifact found in dist/: ${rel}`);
  }
  if (stat.size >= MAX_CF_ASSET_BYTES) {
    errors.push(`Asset exceeds Cloudflare Workers 25 MiB cap: ${rel} (${fmtSize(stat.size)})`);
  }

  console.log(`  ${fmtSize(stat.size).padStart(10)}  ${rel}`);
}

console.log(
  `[verify-dist] Total: ${fmtSize(totalBytes)} across ${files.length} files. Largest: ${largestFile.rel} (${fmtSize(largestFile.size)})`,
);

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`[verify-dist] ERROR: ${err}`);
  }
  process.exit(1);
}

console.log('[verify-dist] OK: All assets are pure web (< 25 MiB, zero Rust/WASM).');
