#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Fixture for collect-release-assets.sh. Safe on bash 3.2.
set -eu
set -o pipefail

export LC_ALL=C

root=$(cd "$(dirname "$0")/.." && pwd)
script="$root/scripts/collect-release-assets.sh"
# Same interpreter that launched this test (bash 3.2 on the macOS runner).
bash=${BASH:-bash}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

in="$tmp/in"
out="$tmp/out"
mkdir -p \
  "$in/allinonemediamanager-macos-universal/bundle/dmg" \
  "$in/allinonemediamanager-macos-universal/bundle/macos/AIOMM.app/Contents" \
  "$in/allinonemediamanager-windows-x64/nsis" \
  "$in/allinonemediamanager-windows-arm64/nsis" \
  "$in/allinonemediamanager-windows-x64/msi" \
  "$in/allinonemediamanager-windows-arm64/msi" \
  "$in/allinonemediamanager-android/universal/release" \
  "$in/allinonemediamanager-android/universal/debug" \
  "$in/debug/bundle/dmg"

printf dmg > "$in/allinonemediamanager-macos-universal/bundle/dmg/All-in-One Media Manager_1.3.0_universal.dmg"
printf app > "$in/allinonemediamanager-macos-universal/bundle/macos/AIOMM.app/Contents/Info.plist"
printf x64exe > "$in/allinonemediamanager-windows-x64/nsis/All-in-One Media Manager_1.3.0_x64-setup.exe"
printf x64sig > "$in/allinonemediamanager-windows-x64/nsis/All-in-One Media Manager_1.3.0_x64-setup.exe.sig"
printf x64nsi > "$in/allinonemediamanager-windows-x64/nsis/installer.nsi"
printf armexe > "$in/allinonemediamanager-windows-arm64/nsis/All-in-One Media Manager_1.3.0_arm64-setup.exe"
printf x64msi > "$in/allinonemediamanager-windows-x64/msi/All-in-One Media Manager_1.3.0_x64_en-US.msi"
printf armmsi > "$in/allinonemediamanager-windows-arm64/msi/All-in-One Media Manager_1.3.0_arm64_en-US.msi"
printf same > "$in/allinonemediamanager-windows-x64/nsis/same-setup.exe"
printf same > "$in/allinonemediamanager-windows-arm64/nsis/same-setup.exe"
# Real layout of `tauri android build --apk` with ABI splits (code review K17). Gradle no longer builds the universal
# APK; one is still placed here to prove it would never be staged.
printf apk64 > "$in/allinonemediamanager-android/universal/release/app-universal-arm64-v8a-release.apk"
printf apkv7 > "$in/allinonemediamanager-android/universal/release/app-universal-armeabi-v7a-release.apk"
printf apkx64 > "$in/allinonemediamanager-android/universal/release/app-universal-x86_64-release.apk"
printf apkx86 > "$in/allinonemediamanager-android/universal/release/app-universal-x86-release.apk"
printf apku > "$in/allinonemediamanager-android/universal/release/app-universal-universal-release.apk"
printf dbg > "$in/allinonemediamanager-android/universal/debug/app-universal-debug.apk"
printf old > "$in/debug/bundle/dmg/All-in-One Media Manager_1.3.0_universal.dmg"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

check_clean_names() {
  local dir="$1" f name
  while IFS= read -r -d '' f; do
    name=$(basename "$f")
    case "$name" in
      ""|.*|*[!A-Za-z0-9._-]*)
        fail "disallowed filename staged in $dir: '$name'"
        ;;
    esac
  done < <(/usr/bin/find "$dir" -mindepth 1 -maxdepth 1 -print0)
}

"$bash" "$script" "$in" "$out" 1.3.0

need() {
  if [ ! -f "$out/$1" ]; then
    fail "missing $1"
  fi
}

check_clean_names "$out"

need "AIOMM-macOS-universal-1.3.0.dmg"
need "AIOMM-Windows-x64-setup-1.3.0.exe"
need "AIOMM-Windows-ARM64-setup-1.3.0.exe"
need "AIOMM-Windows-x64-1.3.0.msi"
need "AIOMM-Windows-ARM64-1.3.0.msi"
need "same-x64-setup.exe"
need "same-arm64-setup.exe"
need "AIOMM-Android-arm64-v8a-1.3.0.apk"
need "AIOMM-Android-armeabi-v7a-1.3.0.apk"
need "AIOMM-Android-x64-1.3.0.apk"
need "AIOMM-Android-x86-1.3.0.apk"

cmp -s "$out/AIOMM-macOS-universal-1.3.0.dmg" "$in/allinonemediamanager-macos-universal/bundle/dmg/All-in-One Media Manager_1.3.0_universal.dmg" || fail "macOS DMG contents differ"
cmp -s "$out/AIOMM-Android-arm64-v8a-1.3.0.apk" "$in/allinonemediamanager-android/universal/release/app-universal-arm64-v8a-release.apk" || fail "arm64 APK contents differ"
cmp -s "$out/AIOMM-Android-x64-1.3.0.apk" "$in/allinonemediamanager-android/universal/release/app-universal-x86_64-release.apk" || fail "x64 APK contents differ"
cmp -s "$out/AIOMM-Android-x86-1.3.0.apk" "$in/allinonemediamanager-android/universal/release/app-universal-x86-release.apk" || fail "x86 APK contents differ"

if [ -e "$out/AIOMM-Android-x86_64-1.3.0.apk" ]; then
  fail "legacy x86_64 APK name should not be staged"
fi
if /usr/bin/find "$out" -name '*universal*.apk' | grep -q .; then
  fail "universal APK was staged"
fi
if [ -e "$out/app-universal-debug.apk" ]; then
  fail "debug APK was staged"
fi

if [ -e "$out/Info.plist" ] || [ -e "$out/installer.nsi" ]; then
  fail "intermediate file was staged"
fi
sig=$(/usr/bin/find "$out" -name '*.sig' -print)
if [ -n "$sig" ]; then
  fail "signature file was staged: $sig"
fi
if [ -e "$out/same-setup.exe" ]; then
  fail "colliding basename was not renamed"
fi

cmp -s "$out/AIOMM-Windows-x64-setup-1.3.0.exe" "$in/allinonemediamanager-windows-x64/nsis/All-in-One Media Manager_1.3.0_x64-setup.exe" || fail "x64 setup contents differ"
cmp -s "$out/AIOMM-Windows-ARM64-setup-1.3.0.exe" "$in/allinonemediamanager-windows-arm64/nsis/All-in-One Media Manager_1.3.0_arm64-setup.exe" || fail "ARM64 setup contents differ"
cmp -s "$out/AIOMM-Windows-x64-1.3.0.msi" "$in/allinonemediamanager-windows-x64/msi/All-in-One Media Manager_1.3.0_x64_en-US.msi" || fail "x64 msi contents differ"
cmp -s "$out/AIOMM-Windows-ARM64-1.3.0.msi" "$in/allinonemediamanager-windows-arm64/msi/All-in-One Media Manager_1.3.0_arm64_en-US.msi" || fail "ARM64 msi contents differ"
cmp -s "$out/same-x64-setup.exe" "$in/allinonemediamanager-windows-x64/nsis/same-setup.exe" || fail "renamed x64 contents differ"
cmp -s "$out/same-arm64-setup.exe" "$in/allinonemediamanager-windows-arm64/nsis/same-setup.exe" || fail "renamed arm64 contents differ"

# Unsigned manual run without a version argument (also covers unversioned macOS DMG and Windows).
uns="$tmp/uns"
mkdir -p "$uns/universal/release" "$uns/bundle/dmg" "$uns/windows-x64/nsis" "$uns/windows-arm64/msi"
printf u64 > "$uns/universal/release/app-universal-arm64-v8a-release-unsigned.apk"
printf ux64 > "$uns/universal/release/app-universal-x86_64-release-unsigned.apk"
printf uu > "$uns/universal/release/app-universal-universal-release-unsigned.apk"
printf udmg > "$uns/bundle/dmg/All-in-One Media Manager_1.3.0_universal.dmg"
printf uexe > "$uns/windows-x64/nsis/All-in-One Media Manager_1.3.0_x64-setup.exe"
printf umsi > "$uns/windows-arm64/msi/All-in-One Media Manager_1.3.0_arm64_en-US.msi"
"$bash" "$script" "$uns" "$tmp/uns-out"
check_clean_names "$tmp/uns-out"
[ -f "$tmp/uns-out/AIOMM-Android-arm64-v8a-unsigned.apk" ] || fail "missing unsigned arm64 APK"
[ -f "$tmp/uns-out/AIOMM-Android-x64-unsigned.apk" ] || fail "missing unsigned x64 APK"
[ -f "$tmp/uns-out/AIOMM-macOS-universal.dmg" ] || fail "missing unversioned macOS DMG"
[ -f "$tmp/uns-out/AIOMM-Windows-x64-setup.exe" ] || fail "missing unversioned Windows x64 setup"
[ -f "$tmp/uns-out/AIOMM-Windows-ARM64.msi" ] || fail "missing unversioned Windows ARM64 msi"
if /usr/bin/find "$tmp/uns-out" -name '*universal*.apk' | grep -q .; then
  fail "unsigned universal APK was staged"
fi

empty="$tmp/empty"
mkdir -p "$empty"
if "$bash" "$script" "$empty" "$tmp/empty-out"; then
  fail "empty source should fail"
fi

junk="$tmp/junk"
mkdir -p "$junk/Foo.app/Contents" "$junk/nsis"
printf x > "$junk/Foo.app/Contents/Info.plist"
printf x > "$junk/nsis/a.exe.sig"
printf x > "$junk/nsis/installer.nsi"
if "$bash" "$script" "$junk" "$tmp/junk-out"; then
  fail "non-installers should fail"
fi

echo "collect-release-assets ok ($("$bash" --version | head -1))"
