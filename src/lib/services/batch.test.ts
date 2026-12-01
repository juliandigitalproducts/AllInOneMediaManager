// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { removedIds } from './batch';
import { localAiProbePorts } from './aiProbe';

describe('files that failed to move stay in the list (Quality, Duplicates)', () => {
  const sent = [
    { media: { id: 1, path: '/a.jpg' } },
    { media: { id: 2, path: '/ro/b.jpg' } },
    { media: { id: 3, path: '/c.jpg' } },
  ];
  const ids = (failed: [string, string][]) => [...removedIds(sent, failed, (x) => x.media.path, (x) => x.media.id)].sort();

  it('removes only what was really moved', () => {
    expect(ids([['/ro/b.jpg', 'Permission denied (os error 13)']])).toEqual([1, 3]);
  });
  it('all moved', () => expect(ids([])).toEqual([1, 2, 3]));
  it('all failed', () => expect(ids(sent.map((x) => [x.media.path, 'x'] as [string, string]))).toEqual([]));
});

describe('capability check probes local AI ports only when allowed', () => {
  it('browser version with network access: probes', () => expect(localAiProbePorts(false, true)).toEqual([11434, 1060, 1234]));
  it('browser version, network off (the default): no requests', () => {
    expect(localAiProbePorts(false, false)).toEqual([]);
    expect(localAiProbePorts(false, undefined)).toEqual([]);
  });
  it('native app: never (the Rust core discovers, the CSP blocks it)', () => expect(localAiProbePorts(true, true)).toEqual([]));
});
