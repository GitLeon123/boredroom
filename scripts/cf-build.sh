#!/usr/bin/env bash
set -euo pipefail

# Build optimized Boredroom WebAssembly static assets for Cloudflare Workers.
# Designed to run seamlessly both locally and inside Cloudflare Workers' Git build environment.

TRUNK_VERSION="${TRUNK_VERSION:-0.22.2}"
MAX_ASSET_BYTES=$((25 * 1024 * 1024)) # Cloudflare Workers Static Assets 25 MiB limit

export PATH="${HOME}/.cargo/bin:${HOME}/.local/bin:${PATH}"

if [ -f "${HOME}/.cargo/env" ]; then
  # shellcheck disable=SC1091
  source "${HOME}/.cargo/env"
fi

echo "==> Checking Rust toolchain..."
if ! command -v rustup >/dev/null 2>&1 || ! command -v cargo >/dev/null 2>&1; then
  echo "==> Installing rustup (minimal stable toolchain)..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable
  export PATH="${HOME}/.cargo/bin:${PATH}"
  # shellcheck disable=SC1091
  [ -f "${HOME}/.cargo/env" ] && source "${HOME}/.cargo/env"
fi

echo "==> Ensuring wasm32-unknown-unknown target is installed..."
rustup target add wasm32-unknown-unknown

echo "==> Checking Trunk..."
if ! command -v trunk >/dev/null 2>&1; then
  ARCH="$(uname -m)"
  OS="$(uname -s)"
  case "${OS}:${ARCH}" in
    Linux:x86_64)
      TRUNK_TARGET="x86_64-unknown-linux-musl"
      ;;
    Linux:aarch64|Linux:arm64)
      TRUNK_TARGET="aarch64-unknown-linux-musl"
      ;;
    Darwin:arm64)
      TRUNK_TARGET="aarch64-apple-darwin"
      ;;
    Darwin:x86_64)
      TRUNK_TARGET="x86_64-apple-darwin"
      ;;
    *)
      TRUNK_TARGET=""
      ;;
  esac

  mkdir -p "${HOME}/.local/bin"
  if [ -n "${TRUNK_TARGET}" ]; then
    TRUNK_URL="https://github.com/trunk-rs/trunk/releases/download/v${TRUNK_VERSION}/trunk-${TRUNK_TARGET}.tar.gz"
    echo "==> Downloading prebuilt trunk v${TRUNK_VERSION} (${TRUNK_TARGET})..."
    if curl -fsSL "${TRUNK_URL}" | tar -xz -C "${HOME}/.local/bin" trunk; then
      chmod +x "${HOME}/.local/bin/trunk"
    else
      echo "==> Prebuilt download failed; falling back to cargo install trunk..."
      cargo install --locked trunk --version "${TRUNK_VERSION}"
    fi
  else
    echo "==> Unsupported prebuilt platform (${OS}:${ARCH}); installing via cargo..."
    cargo install --locked trunk --version "${TRUNK_VERSION}"
  fi
fi

rustc --version
cargo --version
trunk --version

echo "==> Building release WebAssembly bundle with Trunk..."
trunk build --release

if [ ! -f "dist/index.html" ]; then
  echo "ERROR: dist/index.html was not generated!" >&2
  exit 1
fi

echo "==> Verifying all files in dist/ are strictly under 25 MiB (${MAX_ASSET_BYTES} bytes)..."
OVERSIZED=0
while IFS= read -r -d '' file; do
  size=$(wc -c < "${file}")
  human=$(du -h "${file}" | awk '{print $1}')
  printf "  %-55s %10d bytes (%s)\n" "${file}" "${size}" "${human}"
  if [ "${size}" -ge "${MAX_ASSET_BYTES}" ]; then
    echo "ERROR: ${file} (${size} bytes) exceeds Cloudflare Workers' 25 MiB static asset limit!" >&2
    OVERSIZED=1
  fi
done < <(find dist -type f ! -name '.trunk-lock' -print0 | sort -z)

if [ "${OVERSIZED}" -ne 0 ]; then
  exit 1
fi

# Remove Trunk's empty lock file so it is never uploaded as a static asset.
rm -f dist/.trunk-lock

echo "==> Cloudflare Workers static assets ready in dist/."
