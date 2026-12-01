#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Local builds of macOS (universal), Windows (x64 + ARM64), Android (APKs per ABI), iOS (unsigned IPA) and Linux
# (Docker). Copies the installers to ../builds/<platform>/ on this machine. Releases come from
# .forgejo/workflows/release.yml (tag v<version>), not from this script.
set -euo pipefail
cd "$(dirname "$0")/.."
B=../builds
V=$(node -p "require('./package.json').version")
mkdir -p "$B/macos" "$B/windows" "$B/android" "$B/ios"
npm run build
./scripts/build-macos.sh
cp src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg "$B/macos/AIOMM-macOS-universal-${V}.dmg"
./scripts/build-windows.sh
cp dist-windows/*.exe "$B/windows/"
./scripts/build-android.sh
for abi in arm64-v8a armeabi-v7a; do
  for f in src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-${abi}-release*.apk; do
    cp "$f" "$B/android/AIOMM-Android-${abi}-${V}$(case "$f" in *-unsigned.apk) echo -unsigned ;; esac).apk"
  done
done
./scripts/build-ios.sh --unsigned-ipa
cp dist-ios/*.ipa "$B/ios/"
./scripts/build-linux.sh
echo ALL_DONE
