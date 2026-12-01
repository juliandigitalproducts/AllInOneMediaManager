#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Cross-builds the Windows installers (x64 + ARM64) on macOS/Linux with llvm-mingw
# (https://github.com/mstorsjo/llvm-mingw) and NSIS. No Microsoft SDK needed. The installers are not Authenticode-signed.
#   LLVM_MINGW=/path/to/llvm-mingw ./scripts/build-windows.sh
# Default LLVM_MINGW: ~/.local/toolchains/llvm-mingw-20261020-ucrt-macos-universal (the Mac runner's copy).
# The C runtime/unwinder are linked statically; WebView2Loader.dll is shipped next to the program.
# If the local makensis fails, it is retried inside Docker (scripts/makensis-docker.sh).
# The frontend must be built first (npm run build -> dist/); Tauri's beforeBuildCommand is switched off.
# Output: dist-windows/AIOMM-Windows-x64-setup-<version>.exe and dist-windows/AIOMM-Windows-ARM64-setup-<version>.exe
# Honours CARGO_TARGET_DIR (persistent cache in CI); default src-tauri/target.
set -euo pipefail
cd "$(dirname "$0")/.."
LLVM_MINGW=${LLVM_MINGW:-$HOME/.local/toolchains/llvm-mingw-20261020-ucrt-macos-universal}
[ -x "$LLVM_MINGW/bin/x86_64-w64-mingw32-clang" ] && [ -x "$LLVM_MINGW/bin/aarch64-w64-mingw32-clang" ] \
  || { echo "llvm-mingw not found: set LLVM_MINGW to the llvm-mingw directory (now: $LLVM_MINGW)" >&2; exit 1; }
[ -f dist/index.html ] || { echo "dist/index.html missing: run 'npm run build' first" >&2; exit 1; }
export PATH="$LLVM_MINGW/bin:$PATH"
V=$(node -p "require('./package.json').version")
target_dir=${CARGO_TARGET_DIR:-$PWD/src-tauri/target}
case "$target_dir" in /*) ;; *) target_dir="$PWD/$target_dir" ;; esac
export CARGO_TARGET_DIR="$target_dir"
rm -rf dist-windows && mkdir -p dist-windows
for arch in x86_64 aarch64; do
  triple="$arch-pc-windows-gnullvm"
  upper=$(echo "$triple" | tr 'a-z-' 'A-Z_')
  lower=$(echo "$triple" | tr '-' '_')
  export "CARGO_TARGET_${upper}_LINKER=$arch-w64-mingw32-clang"
  export "CARGO_TARGET_${upper}_RUSTFLAGS=-C target-feature=+crt-static"
  export "CC_${lower}=$arch-w64-mingw32-clang" "CXX_${lower}=$arch-w64-mingw32-clang++"
  export "AR_${lower}=llvm-ar" "RC_${lower}=$arch-w64-mingw32-windres"
  if [ "$arch" = x86_64 ]; then nsis_arch=x64; name=x64; else nsis_arch=arm64; name=ARM64; fi
  rel="$target_dir/$triple/release"
  # Old installers in a persistent target directory must not be staged.
  rm -rf "$rel/bundle/nsis" "$rel/nsis/$nsis_arch/nsis-output.exe"
  # First build produces WebView2Loader.dll, which the bundle then includes.
  (cd src-tauri && cargo build --release --target "$triple" --features tauri/custom-protocol)
  cfg="{\"build\":{\"beforeBuildCommand\":\"\"},\"bundle\":{\"resources\":{\"$rel/WebView2Loader.dll\":\"./\"}}}"
  if npx tauri build --target "$triple" --bundles nsis --config "$cfg"; then
    exe=$(find "$rel/bundle/nsis" -maxdepth 1 -name "*_${V}_*-setup.exe" | head -1)
  else
    ./scripts/makensis-docker.sh "$rel/nsis/$nsis_arch/installer.nsi"
    exe="$rel/nsis/$nsis_arch/nsis-output.exe"
  fi
  [ -n "$exe" ] && [ -f "$exe" ] || { echo "No NSIS installer for $triple" >&2; exit 1; }
  cp "$exe" "dist-windows/AIOMM-Windows-${name}-setup-${V}.exe"
  # The program inside must be built for the right CPU (PE machine x86-64 / Aarch64).
  file "$rel/aiomm.exe" 2>/dev/null || file "$rel/allinonemediamanager.exe"
done
ls -l dist-windows
