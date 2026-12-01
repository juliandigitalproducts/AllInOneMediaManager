#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
# Core harness: runs scan, duplicates, quality, rename (+ undo, conflicts, > 500 files), trash (+ undo), metadata,
# categorize/persons with manual precedence (local mock AI) and the video cover end to end on a generated temporary
# media folder and checks the files on disk and the index. See src-tauri/src/harness.rs.
#
#   scripts/harness.sh               # run
#   AIOMM_HARNESS_KEEP=1 scripts/harness.sh   # keep the temporary folder for inspection
#
# Needs a Rust toolchain (Linux or macOS). ffmpeg on PATH enables the video steps; without it they are skipped.
set -euo pipefail
cd "$(dirname "$0")/../src-tauri"
exec cargo test --lib harness -- --nocapture --test-threads=1
