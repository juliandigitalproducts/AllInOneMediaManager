// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Web replacement for @tauri-apps/plugin-opener. */
export async function openUrl(url: string) {
  window.open(url, '_blank', 'noopener');
}

export async function revealItemInDir(_path: string) {
  /* Not possible from a web page. */
}
