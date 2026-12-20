// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { t } from '../i18n/index.svelte';
import { toasts } from '../stores/toast.svelte';
import { api, type BatchResult } from './api';

export async function undoWithFeedback(batch: string) {
  try {
    const { ok, failed } = await api.undo(batch);
    const reason = failed.length ? ' · ' + failed[0][1] : '';
    toasts.show(t('common.undoneN', { n: ok }) + reason, failed.length ? 'error' : 'success');
  } catch (e) {
    toasts.error(e);
  }
}

/** Only offer an action when the journal has a restorable location. */
export async function showBatchResult({ batch, ok, failed }: BatchResult) {
  const canUndo = ok > 0 && await api.journal().then(rows => rows.some(b => b.batch === batch && b.undoable), () => false);
  const errors = failed.length ? ' · ' + t('common.failedN', { n: failed.length }) : '';
  toasts.show(t('common.doneN', { n: ok }) + errors, failed.length ? 'error' : 'success',
    canUndo ? { label: t('common.undo'), run: () => undoWithFeedback(batch) } : undefined);
}
