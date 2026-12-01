#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# One APK per ABI (arm64-v8a, armeabi-v7a – the ABI splits in gen/android/app/build.gradle.kts), no universal APK and
# no x86/x86_64, plus the Play Store bundle (AAB). Output:
#   src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-<abi>-release[-unsigned].apk
#   src-tauri/gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab
# ("universal" is only Tauri's Gradle flavor name). versionCodes: basis (bundle.android.versionCode in tauri.conf.json)
# *10 + 1 (armeabi-v7a), + 2 (arm64-v8a), + 3 (AAB). Needs ANDROID_HOME, NDK_HOME, JAVA_HOME. Without a key the files
# stay unsigned; scripts/sign-android.sh signs them afterwards (docs/SIGNING.md), scripts/check-android.sh checks them.
set -euo pipefail
cd "$(dirname "$0")/.."
rustup target add aarch64-linux-android armv7-linux-androideabi
npx tauri android build --apk --aab --target aarch64 armv7
