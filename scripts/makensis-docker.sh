#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Runs makensis inside a Debian container (works around crashes of some native
# macOS makensis builds). Paths are mounted 1:1 so Tauri's generated script works.
#   ./scripts/makensis-docker.sh /abs/path/installer.nsi
set -euo pipefail
nsi="$1"
docker run --rm -v "$HOME:$HOME" -w "$(dirname "$nsi")" debian:stable-slim \
  sh -c "apt-get update -qq >/dev/null && apt-get install -y -qq nsis >/dev/null && makensis -V2 -INPUTCHARSET UTF8 '$nsi'"
