#!/usr/bin/env node
/**
 * Zero-Rust Node.js Single Executable Application (SEA) packager for Boredroom 2.0.
 *
 * 1. Walks `dist/` and gzips every asset into `desktop/build/entry.mjs`.
 * 2. Bundles `entry.mjs` + `desktop/server.mjs` into a single CJS script via `esbuild`.
 * 3. Generates a Node SEA blob (`node --experimental-sea-config`).
 * 4. Copies the current `node` binary and injects the blob via `postject`.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const buildDir = path.join(__dirname, 'build');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[desktop:sea] dist/index.html missing. Run `npm run build` first.');
  process.exit(1);
}

fs.mkdirSync(buildDir, { recursive: true });

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

console.log('[desktop:sea] Embedding gzipped dist/ assets...');
const embedded = {};
for (const file of walk(distDir)) {
  const rel = `/${path.relative(distDir, file).split(path.sep).join('/')}`;
  const gz = zlib.gzipSync(fs.readFileSync(file), { level: 9 });
  embedded[rel] = gz.toString('base64');
}

const entryPath = path.join(buildDir, 'sea-entry.mjs');
fs.writeFileSync(
  entryPath,
  `globalThis.__BOREDROOM_EMBEDDED_ASSETS__ = ${JSON.stringify(embedded)};\nimport '../server.mjs';\n`,
);

const bundlePath = path.join(buildDir, 'boredroom-sea.cjs');
console.log('[desktop:sea] Bundling standalone CJS server via esbuild...');
await esbuild.build({
  entryPoints: [entryPath],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: bundlePath,
  minify: true,
});

const blobPath = path.join(buildDir, 'sea-prep.blob');
const seaConfigPath = path.join(buildDir, 'sea-config.json');
fs.writeFileSync(
  seaConfigPath,
  JSON.stringify(
    {
      main: bundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
    },
    null,
    2,
  ),
);

console.log('[desktop:sea] Generating Node SEA preparation blob...');
execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], {
  stdio: 'inherit',
});

const isWin = process.platform === 'win32';
const binaryName = isWin ? 'boredroom.exe' : 'boredroom';
const outputBinary = path.join(buildDir, binaryName);
fs.copyFileSync(process.execPath, outputBinary);

if (process.platform === 'darwin') {
  try {
    execFileSync('codesign', ['--remove-signature', outputBinary], { stdio: 'inherit' });
  } catch {
    // Ignore if codesign is unavailable
  }
}

console.log('[desktop:sea] Injecting SEA blob with postject...');
const npxCmd = isWin ? 'npx.cmd' : 'npx';
const postjectArgs = [
  '--yes',
  'postject',
  outputBinary,
  'NODE_SEA_BLOB',
  blobPath,
  '--sentinel-fuse',
  'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
];
if (process.platform === 'darwin') {
  postjectArgs.push('--macho-segment-name', 'NODE_SEA');
}
execFileSync(npxCmd, postjectArgs, { stdio: 'inherit' });

if (!isWin) {
  fs.chmodSync(outputBinary, 0o755);
}

console.log(`[desktop:sea] Built standalone binary: ${outputBinary}`);
