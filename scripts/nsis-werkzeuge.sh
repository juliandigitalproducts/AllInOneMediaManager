#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Puts the NSIS files that tauri-bundler 2.10.x (tauri CLI 2.12.x) expects into its tools directory, so
# `tauri build --bundles nsis` on macOS/Linux downloads nothing from GitHub.
#
# Why: on a non-Windows host tauri-bundler 2.10.4 checks <tools>/NSIS/NSIS.exe (SHA-1 6d45d4e8…) although it never
# uses it. The file is never there, so every bundle deletes <tools>/NSIS and downloads nsis_tauri_utils.dll again
# (CI log: "NSIS.exe is missing. Recreating it." + "Downloading …/nsis_tauri_utils.dll", once per architecture).
# Two parallel Windows jobs would also delete each other's directory. With both files in place (hashes as pinned in
# tauri-bundler) the bundler only checks the hashes and starts makensis.
#
# Sources (no network):
#   NSIS.exe              from the local NSIS installation (Homebrew makensis 3.13: share/nsis/NSIS.exe)
#   nsis_tauri_utils.dll  NSIS_TAURI_UTILS_DLL, default ~/forgejo-runner/tools/nsis_tauri_utils-v0.5.3.dll
#                         (copied once by hand from a checked download; the hash is checked here every time)
# Target: TAURI_TOOLS_DIR, default the directory tauri-bundler uses (macOS ~/Library/Caches/tauri, Linux
#   ${XDG_CACHE_HOME:-~/.cache}/tauri). Files are written via a temporary file + mv (safe for parallel jobs).
# A new tauri CLI with a different bundler changes the pinned hashes or the layout: then this script fails loudly
# instead of letting the bundler download (CI additionally points GitHub downloads to an unreachable mirror).
set -euo pipefail

NSIS_EXE_SHA1=6d45d4e8ccf18fe1fdac9164058f356102a2ecf2
DLL_SHA1=75197fee3c6a814fe035788d1c34ead39349b860

sha1() { shasum -a 1 "$1" | cut -d' ' -f1; }
fail() { echo "nsis-werkzeuge: $*" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) default_tools="$HOME/Library/Caches/tauri" ;;
  *) default_tools="${XDG_CACHE_HOME:-$HOME/.cache}/tauri" ;;
esac
tools=${TAURI_TOOLS_DIR:-$default_tools}

makensis=$(command -v makensis) || fail "makensis not found"
nsis_exe=""
for d in "$(dirname "$(readlink -f "$makensis")")/../share/nsis" /usr/share/nsis /usr/local/share/nsis; do
  if [ -f "$d/NSIS.exe" ]; then nsis_exe="$d/NSIS.exe"; break; fi
done
[ -n "$nsis_exe" ] || fail "NSIS.exe not found next to $makensis (share/nsis)"
[ "$(sha1 "$nsis_exe")" = "$NSIS_EXE_SHA1" ] || fail "$nsis_exe has SHA-1 $(sha1 "$nsis_exe"), tauri-bundler expects $NSIS_EXE_SHA1 (NSIS 3.13)"

dll=${NSIS_TAURI_UTILS_DLL:-$HOME/forgejo-runner/tools/nsis_tauri_utils-v0.5.3.dll}
[ -f "$dll" ] || fail "$dll missing (one-time: copy a checked nsis_tauri_utils.dll v0.5.3 there, SHA-1 $DLL_SHA1)"
[ "$(sha1 "$dll")" = "$DLL_SHA1" ] || fail "$dll has SHA-1 $(sha1 "$dll"), expected $DLL_SHA1"

put() { # put SOURCE TARGET SHA1 – only rewrites a missing or different file
  local src=$1 dst=$2 want=$3
  if [ -f "$dst" ] && [ "$(sha1 "$dst")" = "$want" ]; then return 0; fi
  mkdir -p "$(dirname "$dst")"
  local tmp
  tmp=$(mktemp "$dst.XXXXXX")
  cp "$src" "$tmp" && chmod 644 "$tmp" && mv -f "$tmp" "$dst"
}
put "$nsis_exe" "$tools/NSIS/NSIS.exe" "$NSIS_EXE_SHA1"
put "$dll" "$tools/NSIS/Plugins/x86-unicode/additional/nsis_tauri_utils.dll" "$DLL_SHA1"
echo "nsis-werkzeuge: ok ($tools/NSIS: NSIS.exe + nsis_tauri_utils.dll v0.5.3, no download needed)"
