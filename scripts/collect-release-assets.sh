#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Copy release installers into one flat directory with unique, clean file names ([A-Za-z0-9._-] only, no spaces).
# Keeps .dmg, .msi, *-setup.exe and .apk. Skips .app bundles, debug/ and intermediates.
# Naming:
#   macOS:   AIOMM-macOS-universal[-<version>].dmg
#   Android: AIOMM-Android-<abi>[-<version>][-unsigned].apk (x86_64 -> x64; no universal APK)
#   Windows: AIOMM-Windows-<x64|ARM64>-setup[-<version>].exe, AIOMM-Windows-<x64|ARM64>[-<version>].msi
# macOS runners use bash 3.2, so this script stays within that version:
# no associative arrays, no empty-array expansions under `set -u`.
# Usage: collect-release-assets.sh <source-dir> <dest-dir> [<version>]
set -eu
set -o pipefail

export LC_ALL=C

src=${1:?source directory}
dest=${2:?destination directory}
version=${3:-}

if [ ! -d "$src" ]; then
  echo "Source directory not found: $src" >&2
  exit 1
fi
mkdir -p "$dest"

rel_path() {
  local f="$1"
  echo "${f#"$src"}"
}

sanitize_name() {
  local s="$1"
  s=$(printf '%s' "$s" | sed 's/[^A-Za-z0-9._-]/-/g; s/--*/-/g; s/^[.-][.-]*//; s/--*\././g; s/x86_64/x64/g')
  echo "$s"
}

suffix_for() {
  local p="$1"
  case "$p" in
    *allinonemediamanager-windows-x64*|*x86_64-pc-windows-msvc*) echo x64 ;;
    *allinonemediamanager-windows-arm64*|*aarch64-pc-windows-msvc*) echo arm64 ;;
    *allinonemediamanager-macos-universal*|*universal-apple-darwin*) echo universal ;;
    *armeabi-v7a*|*armv7*) echo armv7 ;;
    *arm64-v8a*) echo arm64 ;;
    *x86_64*) echo x64 ;;
    *universal*) echo universal ;;
    */x86/*|*i686*) echo x86 ;;
    *) echo extra ;;
  esac
}

with_suffix() {
  local base="$1" suffix="$2"
  if [[ $base == *-setup.exe ]]; then
    echo "${base%-setup.exe}-${suffix}-setup.exe"
  elif [[ $base == *.dmg ]]; then
    echo "${base%.dmg}-${suffix}.dmg"
  elif [[ $base == *.msi ]]; then
    echo "${base%.msi}-${suffix}.msi"
  elif [[ $base == *.apk ]]; then
    echo "${base%.apk}-${suffix}.apk"
  else
    echo "${base}.${suffix}"
  fi
}

list=$(mktemp)
filtered=$(mktemp)
trap 'rm -f "$list" "$filtered"' EXIT

/usr/bin/find "$src" -type f \( -name '*.dmg' -o -name '*.msi' -o -name '*.apk' -o -name '*-setup.exe' \) -print0 > "$list"

while IFS= read -r -d '' f; do
  case "$f" in
    *.app/*|*/debug/*) continue ;;
    *-universal-release.apk|*-universal-release-unsigned.apk)
      echo "Skipping universal APK $(basename "$f")" >&2
      continue ;;
  esac
  printf '%s\0' "$f" >> "$filtered"
done < "$list"

if [ ! -s "$filtered" ]; then
  echo "No installers found under $src" >&2
  exit 1
fi

# Gradle's ABI split name -> AIOMM-Android-<abi>[-<version>][-unsigned].apk; other APKs keep their sanitized name.
android_name() {
  local b="$1" abi unsigned=""
  case "$b" in
    *-release-unsigned.apk) unsigned="-unsigned" ;;
    *-release.apk) ;;
    *) echo "$b"; return 0 ;;
  esac
  case "$b" in
    *-arm64-v8a-release*) abi=arm64-v8a ;;
    *-armeabi-v7a-release*) abi=armeabi-v7a ;;
    *-x86_64-release*) abi=x64 ;;
    *-x86-release*) abi=x86 ;;
    *) echo "$b"; return 0 ;;
  esac
  if [ -n "$version" ]; then
    echo "AIOMM-Android-${abi}-${version}${unsigned}.apk"
  else
    echo "AIOMM-Android-${abi}${unsigned}.apk"
  fi
}

macos_name() {
  local f="$1" rel arch="universal"
  rel=$(rel_path "$f")
  case "$rel" in
    *universal*|*universal-apple-darwin*) arch=universal ;;
    *aarch64*|*arm64*) arch=arm64 ;;
    *x86_64*|*x64*) arch=x64 ;;
  esac
  if [ -n "$version" ]; then
    echo "AIOMM-macOS-${arch}-${version}.dmg"
  else
    echo "AIOMM-macOS-${arch}.dmg"
  fi
}

windows_arch() {
  local p="$1"
  case "$p" in
    *arm64*|*ARM64*|*aarch64*) echo ARM64 ;;
    *x86_64*|*x64*) echo x64 ;;
    *i686*|*_x86_*|*_x86-*|*-x86-*|*/x86/*) echo x86 ;;
    *) echo "" ;;
  esac
}

windows_exe_name() {
  local f="$1" b rel arch
  b=$(basename "$f")
  rel=$(rel_path "$f")
  case "$b" in
    "All-in-One Media Manager"*|All-in-One_Media_Manager*|All-in-One-Media-Manager*|AIOMM-Windows-*)
      arch=$(windows_arch "$rel")
      if [ -z "$arch" ]; then
        arch=$(windows_arch "$f")
      fi
      if [ -n "$arch" ]; then
        if [ -n "$version" ]; then
          echo "AIOMM-Windows-${arch}-setup-${version}.exe"
        else
          echo "AIOMM-Windows-${arch}-setup.exe"
        fi
        return 0
      fi
      ;;
  esac
  echo "$b"
}

windows_msi_name() {
  local f="$1" b rel arch
  b=$(basename "$f")
  rel=$(rel_path "$f")
  case "$b" in
    "All-in-One Media Manager"*|All-in-One_Media_Manager*|All-in-One-Media-Manager*|AIOMM-Windows-*)
      arch=$(windows_arch "$rel")
      if [ -z "$arch" ]; then
        arch=$(windows_arch "$f")
      fi
      if [ -n "$arch" ]; then
        if [ -n "$version" ]; then
          echo "AIOMM-Windows-${arch}-${version}.msi"
        else
          echo "AIOMM-Windows-${arch}.msi"
        fi
        return 0
      fi
      ;;
  esac
  echo "$b"
}

target_name() {
  local f="$1" b
  b=$(basename "$f")
  case "$b" in
    *.apk) b=$(android_name "$b") ;;
    *.dmg) b=$(macos_name "$f") ;;
    *-setup.exe) b=$(windows_exe_name "$f") ;;
    *.msi) b=$(windows_msi_name "$f") ;;
  esac
  sanitize_name "$b"
}

# How many kept files map to this target name. Always returns 0 so `set -e`
# does not treat the final read-at-EOF as a failure.
count_of() {
  local want="$1" n=0 f t
  while IFS= read -r -d '' f; do
    t=$(target_name "$f")
    if [ "$t" = "$want" ]; then
      n=$((n + 1))
    fi
  done < "$filtered"
  echo "$n"
  return 0
}

while IFS= read -r -d '' f; do
  b=$(target_name "$f")
  n=$(count_of "$b")
  if [ "$n" -gt 1 ]; then
    b=$(with_suffix "$b" "$(suffix_for "$(rel_path "$f")")")
    b=$(sanitize_name "$b")
  fi
  case "$b" in
    ""|.*|*[!A-Za-z0-9._-]*)
      echo "Refusing invalid staged filename '$b' (from $f)" >&2
      exit 1
      ;;
  esac
  if [ -e "$dest/$b" ]; then
    echo "Refusing to overwrite $b (from $f)" >&2
    exit 1
  fi
  cp -p "$f" "$dest/$b"
  echo "$b"
done < "$filtered"
exit 0
