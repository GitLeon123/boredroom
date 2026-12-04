# Boredroom

**Nine calm, local-first office apps written in native Rust for the browser and desktop.**

Boredroom compiles entirely to WebAssembly (Leptos CSR) with zero external backend required — your documents, spreadsheets, decks, mail, calendar, notes, forms, files, and PDFs stay local in your browser or run offline from a single self-contained native Rust desktop executable.

---

## The 9 Apps

| App | Role | Shortcut | Vibe |
| :--- | :--- | :---: | :--- |
| **Typo** | Documents | `Alt+1` | Draft first, apologize later. |
| **Cellmate** | Spreadsheets | `Alt+2` | You're doing time with these cells anyway. |
| **Slideways** | Presentations | `Alt+3` | Turn three bullet points into a 45-minute epic. |
| **ReplyAll** | Email | `Alt+4` | One accidental click away from an HR meeting. |
| **Overbook** | Calendar | `Alt+5` | Why attend one meeting at 2 PM when you can attend three? |
| **Napkin** | Notes | `Alt+6` | Where half-baked genius survives past lunch. |
| **RedTape** | Forms | `Alt+7` | Mandatory questionnaires, now with soothing rounded corners. |
| **Hoard** | File Storage | `Alt+8` | Save everything. Delete nothing. We won't judge. |
| **Squint** | PDF Viewer | `Alt+9` | Pinch, zoom, and pretend you read page 47. |

Press `Ctrl+K` / `Cmd+K` anywhere to open the Command Palette, or click the `3×3` app launcher to switch apps.

---

## Desktop Downloads (Windows & Linux)

Boredroom ships as a single self-contained native Rust binary (`boredroom-desktop`) with all gzip-compressed WebAssembly and font assets embedded inside. It serves Boredroom locally on `http://127.0.0.1:17365` (preserving offline storage across launches) and opens in a clean standalone app window.

- **Windows (x64):** [Download `boredroom-windows-x64.zip`](https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-windows-x64.zip) — unzip and double-click `boredroom.exe` (no console window).
- **Linux (x64):** [Download `boredroom-linux-x64.tar.gz`](https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-linux-x64.tar.gz) — extract (`tar -xzf boredroom-linux-x64.tar.gz`) and run `./boredroom`.
- **All Releases:** [GitHub Releases](https://github.com/GitLeon123/boredroom/releases)

Desktop CLI flags:
- `--port <N>` — listen on a custom localhost port (default `17365`)
- `--no-browser` — start the local server without opening an app window

---

## 1-Click Cloudflare Workers Deployment (Git Integration)

This repository is preconfigured for **Cloudflare Workers Static Assets** via [`wrangler.jsonc`](wrangler.jsonc), [`package.json`](package.json), and [`scripts/cf-build.sh`](scripts/cf-build.sh).

### Deploy directly from GitHub in Cloudflare Dashboard
1. Open **Cloudflare Dashboard → Workers & Pages → Create → Workers → Continue with Git**.
2. Select **`GitLeon123/boredroom`**.
3. Configure build settings:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
4. Click **Save and Deploy**.

`scripts/cf-build.sh` automatically installs `rustup`, the `wasm32-unknown-unknown` target, and prebuilt `trunk` when missing, builds an aggressively size-optimized release bundle (`opt-level = "z"`, LTO, `strip = true`, `wasm-opt -Oz`), and asserts that every static asset in `dist/` is strictly under Cloudflare Workers' 25 MiB limit.

### Deploy from CLI or GitHub Actions
- **Local CLI:**
  ```bash
  npm run build
  npx wrangler deploy
  ```
- **GitHub Actions:** Add `CLOUDFLARE_API_TOKEN` (and optionally `CLOUDFLARE_ACCOUNT_ID`) in **Settings → Secrets and variables → Actions** to enable automatic deploys on push to `main` via [`.github/workflows/deploy-cloudflare.yml`](.github/workflows/deploy-cloudflare.yml).

---

## Local Development

### Prerequisites
- Rust toolchain (`stable`) with `wasm32-unknown-unknown`:
  ```bash
  rustup target add wasm32-unknown-unknown
  ```
- [Trunk](https://trunkrs.dev/) (`cargo install --locked trunk` or prebuilt binary)

### Run locally
```bash
trunk serve
```
Open `http://127.0.0.1:8080`.

### Build optimized WebAssembly bundle
```bash
bash scripts/cf-build.sh
# or directly:
trunk build --release
```

### Build native desktop executable locally
```bash
trunk build --release
cargo build --release --manifest-path crates/boredroom-desktop/Cargo.toml
./crates/boredroom-desktop/target/release/boredroom
```

### Run tests
```bash
cargo test --workspace
cargo test --manifest-path crates/boredroom-desktop/Cargo.toml
```

---

## Project Structure

- `crates/boredroom-core` — shared domain models, routes, settings, commands, and humor engine
- `crates/boredroom-storage` — local IndexedDB / storage abstraction
- `crates/boredroom-formulas` & `crates/boredroom-macros` — spreadsheet formula & macro engines
- `crates/boredroom-pdf` — native Rust PDF rendering / generation helpers
- `crates/boredroom-{typo,cellmate,slideways,replyall,overbook,napkin,redtape,hoard,squint}` — the 9 apps
- `crates/boredroom-web` — Leptos CSR web shell, launchpad, command palette, and desktop download UI
- `crates/boredroom-desktop` — self-contained native Windows & Linux desktop launcher
- `trailer/` — promo trailer script, storyboard, and rendered video ([`trailer/boredroom_trailer.mp4`](trailer/boredroom_trailer.mp4))

## License

MIT
