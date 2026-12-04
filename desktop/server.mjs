#!/usr/bin/env node
/**
 * Boredroom 2.0 Local Desktop Server (Pure Node 22+, Zero Dependencies, Zero Rust)
 *
 * Serves `dist/` (or embedded gzipped SEA assets when packaged via desktop/build-sea.mjs)
 * on http://127.0.0.1:17365 (preserving local IndexedDB origin across launches!) and
 * launches Chromium/Chrome/Edge/Brave in standalone `--app=` window mode.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const VERSION = '2.0.0';
const DEFAULT_PORT = 17365;
const FALLBACK_MAX_PORT = 17385;
const PING_PATH = '/__boredroom_ping';
const PING_BODY = 'boredroom-desktop';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

function parseArgs(argv) {
  let port = DEFAULT_PORT;
  let customPort = false;
  let noBrowser = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      console.log(`Boredroom Desktop v${VERSION}

Usage: boredroom [options]

Options:
  -p, --port <N>   Listen on a custom localhost port (default: ${DEFAULT_PORT})
  --no-browser     Start the local server without opening an app window
  -V, --version    Print version number
  -h, --help       Show this help message
`);
      process.exit(0);
    }
    if (arg === '-V' || arg === '--version') {
      console.log(`boredroom ${VERSION}`);
      process.exit(0);
    }
    if (arg === '--no-browser') {
      noBrowser = true;
      continue;
    }
    if (arg === '-p' || arg === '--port') {
      const next = argv[++i];
      const parsed = Number.parseInt(next ?? '', 10);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        console.error(`Invalid port: ${next ?? '(missing)'}`);
        process.exit(1);
      }
      port = parsed;
      customPort = true;
    } else if (arg.startsWith('--port=')) {
      const val = arg.slice('--port='.length);
      const parsed = Number.parseInt(val, 10);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        console.error(`Invalid port: ${val}`);
        process.exit(1);
      }
      port = parsed;
      customPort = true;
    }
  }

  return { port, customPort, noBrowser };
}

function pingExistingInstance(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: PING_PATH, timeout: 600 },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => resolve(data.trim() === PING_BODY));
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function getEmbeddedAssets() {
  const g = globalThis;
  if (g && g.__BOREDROOM_EMBEDDED_ASSETS__) {
    return g.__BOREDROOM_EMBEDDED_ASSETS__;
  }
  return null;
}

function resolveDistDir() {
  const currentFile =
    typeof __filename === 'string' ? __filename : fileURLToPath(import.meta.url);
  const candidates = [
    path.resolve(path.dirname(currentFile), '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function sanitizeUrlPath(urlStr) {
  const clean = (urlStr || '/').split('?')[0].split('#')[0];
  let decoded = '/';
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    decoded = '/';
  }
  const normalized = path.posix.normalize(decoded);
  if (normalized.includes('..')) return '/';
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

function lookupAsset(reqPath, embedded, distDir) {
  const candidatePath = reqPath === '/' ? '/index.html' : reqPath;

  if (embedded) {
    const exact = embedded[candidatePath];
    if (exact) return { path: candidatePath, gzipped: Buffer.from(exact, 'base64') };
    // SPA fallback for routes without an extension
    if (!path.posix.extname(candidatePath) && embedded['/index.html']) {
      return { path: '/index.html', gzipped: Buffer.from(embedded['/index.html'], 'base64') };
    }
    return null;
  }

  if (!distDir) return null;
  const full = path.resolve(distDir, `.${candidatePath}`);
  if (full.startsWith(distDir) && fs.existsSync(full) && fs.statSync(full).isFile()) {
    return { path: candidatePath, raw: fs.readFileSync(full) };
  }
  // SPA fallback
  const fallback = path.join(distDir, 'index.html');
  if (!path.posix.extname(candidatePath) && fs.existsSync(fallback)) {
    return { path: '/index.html', raw: fs.readFileSync(fallback) };
  }
  return null;
}

function createServer(embedded, distDir) {
  return http.createServer((req, res) => {
    const reqPath = sanitizeUrlPath(req.url);

    if (reqPath === PING_PATH) {
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(PING_BODY);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const asset = lookupAsset(reqPath, embedded, distDir);
    if (!asset) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.posix.extname(asset.path).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutable = asset.path.startsWith('/assets/');
    const cacheControl =
      asset.path === '/index.html' || asset.path === '/sw.js'
        ? 'no-cache'
        : isImmutable
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600';

    const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    };

    let body;
    if (asset.gzipped) {
      if (acceptsGzip) {
        headers['Content-Encoding'] = 'gzip';
        body = asset.gzipped;
      } else {
        body = zlib.gunzipSync(asset.gzipped);
      }
    } else if (acceptsGzip && ext !== '.woff2' && ext !== '.png' && ext !== '.jpg' && ext !== '.webp') {
      headers['Content-Encoding'] = 'gzip';
      body = zlib.gzipSync(asset.raw);
    } else {
      body = asset.raw;
    }

    headers['Content-Length'] = String(body.length);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(body);
    }
  });
}

function trySpawn(cmd, args) {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, {
        detached: true,
        stdio: 'ignore',
      });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

async function openAppWindow(url) {
  const appArgs = [`--app=${url}`, '--window-size=1380,880'];

  if (process.platform === 'win32') {
    const pf = process.env['PROGRAMFILES'] || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const local = process.env['LOCALAPPDATA'] || '';
    const browsers = [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ];
    for (const bin of browsers) {
      if (fs.existsSync(bin) && (await trySpawn(bin, appArgs))) return;
    }
    await trySpawn('cmd', ['/C', 'start', '', url]);
    return;
  }

  if (process.platform === 'darwin') {
    const macBrowsers = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
    for (const bin of macBrowsers) {
      if (fs.existsSync(bin) && (await trySpawn(bin, appArgs))) return;
    }
    await trySpawn('open', [url]);
    return;
  }

  const linuxBrowsers = [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    'microsoft-edge',
    'brave-browser',
  ];
  for (const bin of linuxBrowsers) {
    if (await trySpawn(bin, appArgs)) return;
  }
  await trySpawn('xdg-open', [url]);
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

async function main() {
  const { port, customPort, noBrowser } = parseArgs(process.argv.slice(2));

  // If another Boredroom Desktop instance is already serving this port, reuse it!
  if (port > 0 && (await pingExistingInstance(port))) {
    const url = `http://127.0.0.1:${port}/`;
    console.log(`Boredroom Desktop is already running at ${url}`);
    if (!noBrowser) {
      await openAppWindow(url);
    }
    return;
  }

  const embedded = getEmbeddedAssets();
  const distDir = embedded ? null : resolveDistDir();
  if (!embedded && !distDir) {
    console.error('Could not find dist/index.html. Run `npm run build` first.');
    process.exit(1);
  }

  const server = createServer(embedded, distDir);

  let boundPort = null;
  if (customPort) {
    boundPort = await listenOnPort(server, port);
  } else {
    for (let candidate = DEFAULT_PORT; candidate <= FALLBACK_MAX_PORT; candidate++) {
      try {
        boundPort = await listenOnPort(server, candidate);
        break;
      } catch {
        // Try next port in range
      }
    }
    if (boundPort === null) {
      boundPort = await listenOnPort(server, 0);
    }
  }

  const url = `http://127.0.0.1:${boundPort}/`;
  console.log(`Boredroom Desktop v${VERSION} listening on ${url}`);

  if (!noBrowser) {
    await openAppWindow(url);
  }

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Boredroom Desktop failed to start:', err);
  process.exit(1);
});
