#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Builds the Linux x86_64 packages in Docker (rust:bookworm, linux/amd64 – on an arm64 Mac through emulation, which
# takes much longer than on an x86_64 machine):
#   dist-linux/AIOMM-Linux-x86_64-<version>.deb       Debian/Ubuntu package
#   dist-linux/AIOMM-Linux-Portable-<version>.tar.gz  binary, icon, .desktop file and start script, no installation
# Local runs (CI unset) also copy both to ../builds/linux/.
#
# The frontend must be built first (npm run build -> dist/); Tauri's beforeBuildCommand is switched off here because
# the container has no node_modules for Linux.
# Environment (optional):
#   AIOMM_LINUX_TARGET_DIR  Cargo target directory on the host (persistent cache in CI);
#                           default src-tauri/target/linux-docker (kept apart from the host's own builds).
# The builder image is tagged with the hash of scripts/Dockerfile.linux, so a changed Dockerfile builds a new image.
set -euo pipefail
cd "$(dirname "$0")/.."

V=$(node -p "require('./package.json').version" 2>/dev/null \
  || python3 -c 'import json; print(json.load(open("package.json"))["version"])')
[ -f dist/index.html ] || { echo "dist/index.html missing: run 'npm run build' first" >&2; exit 1; }
command -v docker > /dev/null || { echo "docker not found" >&2; exit 1; }
docker info > /dev/null 2>&1 || { echo "docker daemon not reachable for $(id -un)" >&2; exit 1; }
echo "Building AIOMM $V for Linux x86_64 ..."
t0=$(date +%s)

if command -v sha256sum > /dev/null; then sha() { sha256sum "$1" | cut -c1-12; }; else sha() { shasum -a 256 "$1" | cut -c1-12; }; fi
IMAGE="aiomm-linux-builder:$(sha scripts/Dockerfile.linux)"
if ! docker image inspect "$IMAGE" > /dev/null 2>&1; then
  echo "Building builder image $IMAGE ..."
  docker build --platform linux/amd64 -t "$IMAGE" -f scripts/Dockerfile.linux scripts
fi

target_host=${AIOMM_LINUX_TARGET_DIR:-$PWD/src-tauri/target/linux-docker}
mkdir -p "$target_host" "$HOME/.cargo/registry" "$HOME/.cargo/git"
user_args=()
# On Linux the container would otherwise leave root-owned files in the checkout (Docker Desktop on macOS maps them).
if [ "$(uname -s)" = Linux ]; then user_args=(--user "$(id -u):$(id -g)" -e HOME=/tmp); fi

docker run --rm --platform linux/amd64 ${user_args[@]+"${user_args[@]}"} \
  -v "$PWD:/src" \
  -v "$target_host:/target" \
  -v "$HOME/.cargo/registry:/usr/local/cargo/registry" \
  -v "$HOME/.cargo/git:/usr/local/cargo/git" \
  -e CARGO_TARGET_DIR=/target \
  ${CARGO_NET_OFFLINE:+-e CARGO_NET_OFFLINE="$CARGO_NET_OFFLINE"} \
  -w /src \
  "$IMAGE" \
  tauri build --target x86_64-unknown-linux-gnu --bundles deb -c '{"build":{"beforeBuildCommand":""}}'

rel="$target_host/x86_64-unknown-linux-gnu/release"
rm -rf dist-linux && mkdir -p dist-linux
DEB=$(find "$rel/bundle/deb" -maxdepth 1 -name "*_${V}_*.deb" | head -1)
[ -n "$DEB" ] && [ -f "$DEB" ] || { echo "ERROR: .deb for $V not found below $rel/bundle/deb" >&2; exit 1; }
cp "$DEB" "dist-linux/AIOMM-Linux-x86_64-${V}.deb"

# Portable archive: the binary is called "aiomm" (mainBinaryName); older CLIs leave the Cargo name.
BIN="$rel/aiomm"
[ -f "$BIN" ] || BIN="$rel/allinonemediamanager"
[ -f "$BIN" ] || { echo "ERROR: Linux binary not found in $rel" >&2; exit 1; }
PORTABLE_DIR=$(mktemp -d)
trap 'rm -rf "$PORTABLE_DIR"' EXIT
P="$PORTABLE_DIR/AllInOneMediaManager"
mkdir -p "$P"
cp "$BIN" "$P/aiomm"
chmod 755 "$P/aiomm"
cp src-tauri/icons/128x128.png "$P/aiomm.png"
cp LICENSE "$P/LICENSE"

cat > "$P/aiomm.desktop" << 'DESKTOP'
[Desktop Entry]
Version=1.0
Type=Application
Name=All-in-One Media Manager
Comment=Privacy-first AI media organizer
Exec=bash -c 'cd "$(dirname "%k")" && ./aiomm'
Icon=aiomm
Terminal=false
Categories=Graphics;Photography;Video;AudioVideo;
DESKTOP
chmod +x "$P/aiomm.desktop"

cat > "$P/start.sh" << 'SH'
#!/usr/bin/env bash
cd "$(dirname "$0")"
exec ./aiomm "$@"
SH
chmod +x "$P/start.sh"

cat > "$P/LIESMICH.txt" << TXT
All-in-One Media Manager $V für Linux (portable)

Start:
- Doppel-Klick auf "aiomm" oder "./start.sh" im Terminal.
- Keine Installation und keine Root-Rechte erforderlich.

Systemanforderungen:
- x86_64 Linux (Ubuntu, Debian, Fedora, Arch, openSUSE etc.)
- WebKitGTK (libwebkit2gtk-4.1) vorinstalliert (in den meisten modernen Desktop-Distributionen Standard).
TXT

tar -C "$PORTABLE_DIR" -czf "dist-linux/AIOMM-Linux-Portable-${V}.tar.gz" AllInOneMediaManager

if [ -z "${CI:-}" ]; then
  mkdir -p ../builds/linux
  cp dist-linux/* ../builds/linux/
fi
ls -l dist-linux
echo "Linux build complete in $(( $(date +%s) - t0 ))s"
