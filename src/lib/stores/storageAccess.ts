// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * V5: missing storage permission (Android) is a state of the page, not a toast. The check is repeated when the
 * app comes back to the foreground (e.g. from the system settings) and the content then loads by itself.
 */
export interface StorageBridge {
  hasStorageAccess?: () => boolean;
  hasAllFilesAccess?: () => boolean;
  openStorageSettings?: () => void;
  requestAllFilesAccess?: () => void;
}

/** Errors that mean "no permission to read this", as the OS reports them (Rust io::Error, browser). */
export function isPermissionError(e: unknown): boolean {
  const s = String((e as any)?.message ?? e);
  return /permission denied|os error 13\b|\bEACCES\b|operation not permitted|os error 1\)|NotAllowedError|SecurityException/i.test(s) && !/^(?:Error: )?Permission denied: \w+$/.test(s);
}

/** Without the Android bridge (desktop, web) access is never the problem. */
export function hasAccess(bridge: StorageBridge | undefined | null): boolean {
  if (!bridge) return true;
  try {
    if (bridge.hasStorageAccess) return !!bridge.hasStorageAccess();
    if (bridge.hasAllFilesAccess) return !!bridge.hasAllFilesAccess();
  } catch {
    /* bridge not ready – do not block */
  }
  return true;
}

export function openSettings(bridge: StorageBridge | undefined | null) {
  if (bridge?.openStorageSettings) bridge.openStorageSettings();
  else bridge?.requestAllFilesAccess?.();
}

/**
 * Calls `cb` whenever the app comes back to the foreground (e.g. from the system settings page). Returns the function
 * that stops listening.
 */
export function onForeground(cb: () => void, doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document, win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const run = () => doc.visibilityState === 'visible' && cb();
  doc.addEventListener('visibilitychange', run);
  win.addEventListener('focus', run);
  return () => {
    doc.removeEventListener('visibilitychange', run);
    win.removeEventListener('focus', run);
  };
}
