// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { moveFile } from './files';
import { db } from './store';
import type { Failed } from '../lib/services/batch';

type Move = { src: string; dst?: string | null };

/** Free overlapping names before a swap or chain. The index follows each file, including on rollback. */
export async function stageMoves(moves: Move[], failed: Failed) {
  const staged = new Map<string, string>();
  const media = new Map(Object.values(db.media).map(m => [m.path, m]));

  async function move(src: string, dst: string) {
    if (src === dst) return src;
    const actual = await moveFile(staged.get(src) ?? src, dst);
    staged.delete(src);
    const item = media.get(src);
    if (item) item.path = actual;
    return actual;
  }

  async function restore(src: string) {
    const tmp = staged.get(src);
    if (!tmp) return;
    try {
      const actual = await moveFile(tmp, src);
      const item = media.get(src);
      if (item) item.path = actual;
      if (actual !== src) failed.push([src, actual]);
    } catch (e) {
      failed.push([src, tmp + ': ' + String(e)]);
    }
    staged.delete(src);
  }

  const sources = new Set(moves.map(m => m.src));
  if (moves.some(m => m.dst && sources.has(m.dst))) {
    for (const { src } of moves) {
      try {
        const tmp = src.slice(0, src.lastIndexOf('/') + 1) + '.aiomm-tmp-' + crypto.randomUUID();
        const actual = await moveFile(src, tmp);
        staged.set(src, actual);
        const item = media.get(src);
        if (item) item.path = actual;
      } catch (e) {
        failed.push([src, String(e)]);
        for (const path of staged.keys()) await restore(path);
        break;
      }
    }
  }
  return { move, restore };
}
