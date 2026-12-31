#!/usr/bin/env bash
set -euo pipefail

# Online-only Linux setup wizard builder for Nebula Launcher (x86_64-unknown-linux-gnu).
# Produces a single binary that fetches latest.json + AppImage + .sig + SHA256SUMS.txt
# strictly from GitHub Releases over HTTPS. No offline bundle or makeself is used.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${NEBULA_LINUX_TARGET:-x86_64-unknown-linux-gnu}"
OUT_DIR="${ROOT_DIR}/dist-installer"
OUT_BIN="${OUT_DIR}/NebulaSetup-linux-x86_64"

echo "Building online-only Linux installer (${TARGET})..."
cargo build --locked --release --manifest-path "${ROOT_DIR}/installer/Cargo.toml" --target "${TARGET}"

SRC_BIN="${ROOT_DIR}/installer/target/${TARGET}/release/NebulaSetup"
if [[ ! -f "${SRC_BIN}" ]]; then
  echo "ERROR: Expected compiled binary at ${SRC_BIN}" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"
cp "${SRC_BIN}" "${OUT_BIN}"
chmod 0755 "${OUT_BIN}"

echo "Built: ${OUT_BIN} ($(wc -c < "${OUT_BIN}") bytes)"
