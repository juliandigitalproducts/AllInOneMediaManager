// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Results waiting for the user's decision. Every tool that creates files shows
 * its output first; "Keep" writes (or keeps) the file, "Discard" drops it.
 * Results live here – not in the page – so they survive switching pages.
 * With `general.confirmResults` off, results are kept straight away.
 */
import { api } from '../services/api';
import { saveResult } from '../services/genTools';
import { withPermission } from './dialog.svelte';
import { settings } from './settings.svelte';
import { toasts } from './toast.svelte';
import { t } from '../i18n/index.svelte';

export type ReviewState = 'pending' | 'busy' | 'kept';

export interface ReviewItem {
  id: string;
  tool: string;
  /** Source file the result was made from (before image). */
  src?: string;
  /** Preview of the result (object URL or media URL). */
  url: string;
  kind: 'image' | 'video';
  name: string;
  state: ReviewState;
  /** Where the kept result was written. */
  path?: string;
  keep: () => Promise<string | undefined>;
  discard: () => Promise<void>;
}

let seq = 0;
const items = $state<ReviewItem[]>([]);

function add(item: Omit<ReviewItem, 'id' | 'state'>): ReviewItem {
  const it: ReviewItem = { ...item, id: `r${++seq}`, state: 'pending' };
  items.unshift(it);
  const r = items[0];
  if (settings.value.general?.confirmResults === false) void review.keep(r);
  return r;
}

export const review = {
  get items() {
    return items;
  },
  of: (tool: string) => items.filter((i) => i.tool === tool),
  pending: (tool: string) => items.filter((i) => i.tool === tool && i.state === 'pending'),

  /** A result that is not written yet: kept = saved next to the source. */
  blob(tool: string, src: string, blob: Blob, ext: string, suffix: string, kind: 'image' | 'video', save?: (b: Blob) => Promise<string>) {
    const url = URL.createObjectURL(blob);
    return add({
      tool,
      src,
      url,
      kind,
      name: `${(src.split(/[\\/]/).pop() ?? '').replace(/\.[^.]+$/, '')}${suffix}.${ext}`,
      keep: () => (save ? save(blob) : saveResult(src, suffix, ext, blob)),
      discard: async () => URL.revokeObjectURL(url),
    });
  },

  /** A result an external process already wrote (e.g. ffmpeg): discard = move to trash. */
  file(tool: string, path: string, url: string, kind: 'image' | 'video', src?: string) {
    return add({
      tool,
      src,
      url,
      kind,
      name: path.split(/[\\/]/).pop() ?? path,
      keep: async () => path,
      discard: async () => {
        const r = await withPermission(() => api.filesApply([{ op: 'trash', src: path }]));
        if (r?.failed?.length) throw new Error(r.failed[0][1]);
      },
    });
  },

  async keep(it: ReviewItem) {
    if (it.state !== 'pending') return;
    it.state = 'busy';
    try {
      it.path = (await it.keep()) ?? it.path;
      it.state = 'kept';
    } catch (e) {
      it.state = 'pending';
      toasts.error(e);
    }
  },

  async discard(it: ReviewItem) {
    if (it.state === 'busy') return;
    it.state = 'busy';
    try {
      await it.discard();
      if (it.url.startsWith('blob:')) URL.revokeObjectURL(it.url);
      items.splice(items.indexOf(it), 1);
    } catch (e) {
      it.state = 'pending';
      toasts.error(e);
    }
  },

  async keepAll(tool: string) {
    const list = review.pending(tool);
    for (const it of list) await review.keep(it);
    const kept = list.filter((i) => i.state === 'kept').length;
    if (kept) toasts.show(t('review.keptN', { n: kept }), 'success');
  },

  async discardAll(tool: string) {
    for (const it of review.pending(tool)) await review.discard(it);
  },

  /** Removes kept results from the list (their files stay). */
  clearKept(tool: string) {
    for (const it of items.filter((i) => i.tool === tool && i.state === 'kept')) {
      if (it.url.startsWith('blob:')) URL.revokeObjectURL(it.url);
      items.splice(items.indexOf(it), 1);
    }
  },
};
