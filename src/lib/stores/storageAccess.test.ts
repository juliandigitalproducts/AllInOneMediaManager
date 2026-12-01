// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it, vi } from 'vitest';
import { hasAccess, isPermissionError, onForeground, openSettings } from './storageAccess';

describe('storage permission state (V5)', () => {
  it('desktop and web never show the permission state', () => {
    expect(hasAccess(undefined)).toBe(true);
    expect(hasAccess(null)).toBe(true);
  });

  it('Android: follows the bridge, prefers the combined check', () => {
    expect(hasAccess({ hasStorageAccess: () => false, hasAllFilesAccess: () => true })).toBe(false);
    expect(hasAccess({ hasStorageAccess: () => true })).toBe(true);
    // Older app shell without the new method.
    expect(hasAccess({ hasAllFilesAccess: () => false })).toBe(false);
    // A throwing bridge must not lock the user out.
    expect(hasAccess({ hasStorageAccess: () => { throw new Error('x'); } })).toBe(true);
  });

  it('re-check after coming back flips the state', () => {
    let granted = false;
    const b = { hasStorageAccess: () => granted };
    expect(hasAccess(b)).toBe(false);
    granted = true;
    expect(hasAccess(b)).toBe(true);
  });

  it('"Open permissions" uses the settings page, falls back to the old request', () => {
    const open = vi.fn();
    const old = vi.fn();
    openSettings({ openStorageSettings: open, requestAllFilesAccess: old });
    expect(open).toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
    openSettings({ requestAllFilesAccess: old });
    expect(old).toHaveBeenCalled();
    expect(() => openSettings(undefined)).not.toThrow();
  });

  it('recognises OS permission errors, not app permission switches', () => {
    expect(isPermissionError('Permission denied (os error 13)')).toBe(true);
    expect(isPermissionError(new Error('EACCES: permission denied, scandir'))).toBe(true);
    expect(isPermissionError('No such file or directory (os error 2)')).toBe(false);
    // The app's own permission switches (withPermission) are a different dialog.
    expect(isPermissionError('Permission denied: modifyFiles')).toBe(false);
  });

  it('re-checks when the app comes back to the foreground, until stopped', () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' as DocumentVisibilityState });
    const win = new EventTarget();
    const cb = vi.fn();
    const stop = onForeground(cb, doc as any, win as any);
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(cb).not.toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('focus'));
    expect(cb).toHaveBeenCalledTimes(2);
    stop();
    win.dispatchEvent(new Event('focus'));
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
