# Boredroom 2.0

**Nine calm, local-first office apps in pure TypeScript, React 19, and Vite.**

Boredroom runs 100% locally in your browser as an installable offline-first PWA — zero accounts, zero cloud spinners, and zero backend required. Your documents, spreadsheets, decks, mail, calendar, notes, forms, files, and PDFs stay on your machine inside normalized IndexedDB storage with multi-tab sync and one-click ZIP backups.

---

## The 9 Apps

| App | Role | Shortcut | Vibe |
| :--- | :--- | :---: | :--- |
| **Typo** | Documents | `Alt+1` | Draft first, apologize later. |
| **Cellmate** | Spreadsheets | `Alt+2` | You're doing time with these cells anyway. |
| **Slideways** | Presentations | `Alt+3` | Turn three bullet points into a 45-minute epic. |
| **ReplyAll** | Email | `Alt+4` | One accidental click away from an HR meeting. |
| **Overbook** | Calendar | `Alt+5` | Why attend one meeting at 2 PM when you can attend three? |
| **Napkin** | Notes & Graph | `Alt+6` | Where half-baked genius survives past lunch. |
| **RedTape** | Forms | `Alt+7` | Mandatory questionnaires, now with soothing rounded corners. |
| **Hoard** | File Storage | `Alt+8` | Save everything. Delete nothing. We won't judge. |
| **Squint** | PDF Studio | `Alt+9` | Pinch, zoom, and pretend you read page 47. |

Press `Ctrl+K` / `Cmd+K` anywhere to open the Command Palette, `Ctrl+Shift+L` to toggle Light/Dark mode, `Ctrl+Shift+B` for Panic Mode, or click the `3×3` app launcher to switch apps.

---

## Offline PWA & Desktop Experience

1. **Install as Offline PWA (macOS, Windows, Linux, ChromeOS):** Click **Install App** on the Launchpad (or use your browser's Install icon). Every asset, local font, and PDF worker is precached by the Service Worker for instant offline launch.
2. **Local Node.js Desktop Launcher:**
   ```bash
   npm run build
   npm run desktop
   ```
   Starts a local server on `http://127.0.0.1:17365` (preserving your IndexedDB origin across restarts) and launches a clean standalone browser window.
   - `--port <N>` — listen on a custom localhost port (default `17365`)
   - `--no-browser` — start the local server without opening an app window
3. **Standalone Desktop Executables (Node SEA):**
   - **Windows (x64):** [Download `boredroom-windows-x64.zip`](https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-windows-x64.zip)
   - **Linux (x64):** [Download `boredroom-linux-x64.tar.gz`](https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-linux-x64.tar.gz)
   - Build locally with `npm run build && npm run desktop:sea`.

---

## 1-Click Cloudflare Workers Deployment

This repository is preconfigured for **Cloudflare Workers Static Assets** via [`wrangler.jsonc`](wrangler.jsonc) and [`scripts/verify-dist.mjs`](scripts/verify-dist.mjs):

- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`

`scripts/verify-dist.mjs` automatically verifies that every static asset in `dist/` is strictly under Cloudflare Workers' 25 MiB limit.

---

## Local Development

### Prerequisites
- Node.js `>= 22` (Node 24 recommended) and npm

### Commands
```bash
npm install         # Install dependencies
npm run dev         # Start Vite dev server at http://127.0.0.1:5173
npm run typecheck   # Strict TypeScript check
npm test            # Run Vitest unit test suite
npm run build       # Production Vite + PWA build + dist verification
npm run preview     # Preview production bundle at http://127.0.0.1:4173
npm run test:e2e    # Run Playwright browser E2E suite
```

---

## Project Structure

- `src/core/` — shared domain models, routing, settings, humor engine, command palette, and typed cross-app `IntentBus`
- `src/storage/` — normalized IndexedDB (`boredroom_v2`), `DriveService`, `BroadcastChannel` sync, `JSZip` backup/restore, opt-in demo seeds, and React workspace hooks
- `src/engines/` — strict TypeScript engines for formulas (105+ functions + incremental DAG), sandboxed JS macros & inbox rules, `pdfjs-dist` + `pdf-lib` PDF studio/generators, and pure-TS OOXML (`xlsx`, `docx`, `csv`, `eml`, `ics`)
- `src/styles/` — Apple + Notion design tokens (Light & Dark, 5 accents, Calm/Compact density, local bundled Inter/Source Serif 4/JetBrains Mono fonts)
- `src/components/` — shared UI primitives (`AppHeader`, `AppIcon`, `Modal`, `Popover`, `HoardFilePickerModal`, `VersionHistoryDrawer`)
- `src/shell/` — Launchpad Home, 3×3 App Switcher, Command Palette, Settings, Automation Studio, Quick Capture, Panic Mode, Confetti
- `src/apps/{typo,cellmate,slideways,replyall,overbook,napkin,redtape,hoard,squint}/` — the 9 independent full-viewport apps
- `desktop/` — zero-dependency local Node desktop launcher and Node SEA packager
- `trailer/` — promo trailer media assets ([`trailer/boredroom_trailer.mp4`](trailer/boredroom_trailer.mp4))

## License

MIT
