// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { planRenames } from './renamePlan';

const item = (id: number, name: string) => ({ id, path: `/p/${name}.jpg`, ext: 'jpg' });
const names = (plan: ReturnType<typeof planRenames>) => plan.map((p) => [p.dst.split('/').pop(), !!p.conflict]);

describe('rename plan of the browser version (same rules as the desktop app)', () => {
  it('skips a name that exists outside the batch', () => {
    const items = [item(1, 'a'), item(2, 'b'), item(3, 'c')];
    const existing = new Set([...items.map((m) => m.path), '/p/x_002.jpg']);
    expect(names(planRenames(items, ['x_001', 'x_002', 'x_003'], existing))).toEqual([
      ['x_001.jpg', false],
      ['b.jpg', true],
      ['x_003.jpg', false],
    ]);
  });

  it('never plans a file onto the name of a file that is skipped and stays', () => {
    // a → x2, x2 → x3; x3 exists outside the batch, so x2 stays – a must not take its name.
    const items = [item(1, 'a'), item(2, 'x2')];
    const existing = new Set([...items.map((m) => m.path), '/p/x3.jpg']);
    const plan = planRenames(items, ['x2', 'x3'], existing);
    expect(names(plan)).toEqual([
      ['a.jpg', true],
      ['x2.jpg', true],
    ]);
    const targets = plan.filter((p) => p.src !== p.dst).map((p) => p.dst);
    expect(targets).toEqual([]);
  });

  it('numbers the same target inside the batch', () => {
    const items = [item(1, 'a'), item(2, 'b'), item(3, 'c')];
    const plan = planRenames(items, ['same', 'same', 'same'], new Set(items.map((m) => m.path)));
    expect(plan.map((p) => p.dst.split('/').pop())).toEqual(['same.jpg', 'same_2.jpg', 'same_3.jpg']);
  });

  it('swapped names stay possible (apply stages them)', () => {
    const items = [item(1, 'a'), item(2, 'b')];
    const plan = planRenames(items, ['b', 'a'], new Set(items.map((m) => m.path)));
    expect(names(plan)).toEqual([
      ['b.jpg', false],
      ['a.jpg', false],
    ]);
  });
});
