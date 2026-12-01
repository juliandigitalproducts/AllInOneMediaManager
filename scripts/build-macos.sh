#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Universal (Apple Silicon + Intel) .app and .dmg.
set -euo pipefail
cd "$(dirname "$0")/.."
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npx tauri build --target universal-apple-darwin --bundles app,dmg
# The whole bundle must carry a signature (tauri.conf.json: signingIdentity "-" = ad hoc), not only the binary:
# an unsigned bundle downloaded from the internet is reported as "damaged" on Apple Silicon.
APP=$(ls -d src-tauri/target/universal-apple-darwin/release/bundle/macos/*.app | head -1)
codesign --verify --deep --strict "$APP"
codesign -dv "$APP" 2>&1 | grep -q "Info.plist entries=" || { echo "app bundle not signed: $APP" >&2; exit 1; }
