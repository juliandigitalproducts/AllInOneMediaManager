// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { PREVIEW_LIMIT, renameSummary } from './renameSummary';

const plan = (n: number, opts: { same?: number; conflicts?: number } = {}) =>
  Array.from({ length: n }, (_, i) => {
    const src = `/p/IMG_${i}.jpg`;
    if (i < (opts.conflicts ?? 0)) return { id: i, src, dst: src, conflict: true };
    if (i < (opts.conflicts ?? 0) + (opts.same ?? 0)) return { id: i, src, dst: src };
    return { id: i, src, dst: `/p/2024_${i}.jpg` };
  });

describe('rename confirm counts (V4/V6)', () => {
  it('counts only files that really get a new name', () => {
    const s = renameSummary(plan(10, { same: 2, conflicts: 3 }));
    expect(s.total).toBe(10);
    expect(s.n).toBe(5);
    expect(s.conflicts).toBe(3);
    expect(s.rest).toBe(2);
    expect(s.sample).toEqual([
      { from: 'IMG_5.jpg', to: '2024_5.jpg' },
      { from: 'IMG_6.jpg', to: '2024_6.jpg' },
      { from: 'IMG_7.jpg', to: '2024_7.jpg' },
    ]);
  });

  it('few files: no "and … more", no banner', () => {
    const s = renameSummary(plan(2));
    expect([s.n, s.rest, s.truncated, s.conflicts]).toEqual([2, 0, false, 0]);
  });

  it('over 500 files: the preview is cut, the batch is not', () => {
    const s = renameSummary(plan(1234));
    expect(s.truncated).toBe(true);
    expect(s.shown).toBe(PREVIEW_LIMIT);
    expect(s.n).toBe(1234);
    expect(s.changed).toHaveLength(1234);
  });

  it('empty folder: nothing to rename', () => {
    const s = renameSummary([]);
    expect([s.total, s.n, s.truncated]).toEqual([0, 0, false]);
  });
});
