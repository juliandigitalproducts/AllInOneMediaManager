#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# iOS builds.
#   scripts/build-ios.sh --unsigned-ipa
#       Release build for devices (arm64) WITHOUT code signing and provisioning profile, packed as
#       dist-ios/AIOMM-iOS-unsigned-<version>.ipa for sideloading (AltStore, Sideloadly etc. sign it on install).
#       Needs dist/ (npm run build) first; Tauri's beforeBuildCommand is switched off. Used by the release workflow.
#   scripts/build-ios.sh
#       With APPLE_DEVELOPMENT_TEAM=XXXXXXXXXX: signed App Store build. Without a team: simulator debug build
#       (arm64 + x86_64 simulators).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--unsigned-ipa" ]; then
  [ -f dist/index.html ] || { echo "dist/index.html missing: run 'npm run build' first" >&2; exit 1; }
  V=$(node -p "require('./package.json').version")
  rustup target add aarch64-apple-ios
  build=src-tauri/gen/apple/build
  rm -rf "$build" dist-ios
  mkdir -p dist-ios
  npx tauri ios build --target aarch64 --no-sign --archive-only -c '{"build":{"beforeBuildCommand":""}}'
  app=$(find "$build" -maxdepth 6 -type d -path '*.xcarchive/Products/Applications/*.app' | head -1)
  [ -n "$app" ] && [ -d "$app" ] || { echo "No .app in an .xcarchive below $build" >&2; exit 1; }
  exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")
  short=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist")
  [ "$short" = "$V" ] || { echo "CFBundleShortVersionString $short != $V" >&2; exit 1; }
  lipo -archs "$app/$exe" | grep -qw arm64 || { echo "$exe is not an arm64 device binary" >&2; exit 1; }
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  mkdir -p "$stage/Payload"
  cp -R "$app" "$stage/Payload/"
  # An IPA is a zip with Payload/<App>.app at its root.
  (cd "$stage" && /usr/bin/ditto -c -k --sequesterRsrc --keepParent Payload payload.zip)
  mv "$stage/payload.zip" "dist-ios/AIOMM-iOS-unsigned-${V}.ipa"
  unzip -l "dist-ios/AIOMM-iOS-unsigned-${V}.ipa" | grep -q "Payload/$(basename "$app")/Info.plist" \
    || { echo "IPA layout wrong (Payload/<app>/Info.plist missing)" >&2; exit 1; }
  ls -l dist-ios
  exit 0
fi

rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
if [ -n "${APPLE_DEVELOPMENT_TEAM:-}" ]; then
  npx tauri ios build --export-method app-store-connect
else
  npx tauri ios build --debug --target aarch64-sim
fi
