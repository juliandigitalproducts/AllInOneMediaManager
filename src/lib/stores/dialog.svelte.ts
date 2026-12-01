// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Promise-based app dialogs (confirm / permission request). */
import { settings } from './settings.svelte';
import { t } from '../i18n/index.svelte';

export interface DialogRequest {
  title: string;
  body: string;
  icon?: string;
  confirm: string;
  cancel?: string;
  /** Text of a checkbox the user must tick before confirming (legal notices). */
  acknowledge?: string;
  /** Permission key: the dialog shows a switch and confirms once it is on. */
  permission?: string;
  resolve: (ok: boolean) => void;
}

class Dialogs {
  current = $state<DialogRequest | null>(null);

  ask(d: Omit<DialogRequest, 'resolve'>): Promise<boolean> {
    return new Promise((resolve) => {
      this.current = { ...d, resolve };
    });
  }

  close(ok: boolean) {
    this.current?.resolve(ok);
    this.current = null;
  }
}

export const dialogs = new Dialogs();

/**
 * Runs `fn`; if the backend refuses because a permission is off, asks the user
 * to grant exactly that permission and retries once. Nothing is granted silently.
 */
export async function withPermission<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    // Desktop errors arrive as strings, browser errors as Error objects ("Error: Permission denied: …").
    const m = /^(?:Error: )?Permission denied: (\w+)/.exec(e instanceof Error ? e.message : String(e));
    if (!m) throw e;
    const perm = m[1];
    const ok = await dialogs.ask({
      icon: 'shield_lock',
      title: t('perm.requestTitle'),
      body: t(`perm.${perm}.help`),
      permission: perm,
      confirm: t('common.apply'),
      cancel: t('common.cancel'),
    });
    if (!ok || !settings.value.permissions[perm]) throw new Error(t('perm.denied'));
    await settings.flush();
    return withPermission(fn);
  }
}
