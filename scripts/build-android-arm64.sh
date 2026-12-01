#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Dedicated 64-bit ARM APK for modern Android smartphones (arm64-v8a) only. The ABI splits follow the built targets,
# so this produces just app/build/outputs/apk/universal/release/app-universal-arm64-v8a-release.apk.
set -euo pipefail
cd "$(dirname "$0")/.."
npx tauri android build --apk --target aarch64
