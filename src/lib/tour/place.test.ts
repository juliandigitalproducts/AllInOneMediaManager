// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { placeBubble } from './place';

const phone = { width: 393, height: 851, insetTop: 24, insetBottom: 0 };
const bubble = { width: 369, height: 220 };
const inside = (p: { left: number; top: number }, v = phone, b = bubble) =>
  p.top >= v.insetTop && p.top + b.height <= v.height - v.insetBottom && p.left >= 0 && p.left + b.width <= v.width;

describe('placeBubble', () => {
  it('puts the bubble below a small target', () => {
    const p = placeBubble({ left: 16, top: 100, right: 200, bottom: 150 }, bubble, phone);
    expect(p.top).toBe(164);
    expect(inside(p)).toBe(true);
  });

  it('puts it above a target near the bottom', () => {
    const p = placeBubble({ left: 16, top: 700, right: 200, bottom: 760 }, bubble, phone);
    expect(p.top).toBe(700 - 14 - 220);
    expect(inside(p)).toBe(true);
  });

  it('keeps it on screen when the target is taller than the screen (home tool grid)', () => {
    // Emulator report A1: the bubble ended up at top:-219px.
    const p = placeBubble({ left: 16, top: -300, right: 377, bottom: 1400 }, bubble, phone);
    expect(inside(p)).toBe(true);
  });

  it('keeps it below the status bar and inside a small screen', () => {
    const small = { width: 360, height: 640, insetTop: 24, insetBottom: 48 };
    for (const target of [
      { left: 0, top: 0, right: 360, bottom: 30 },
      { left: 300, top: 590, right: 360, bottom: 640 },
      { left: 0, top: 10, right: 360, bottom: 630 },
    ]) {
      const p = placeBubble(target, { width: 336, height: 240 }, small);
      expect(inside(p, small, { width: 336, height: 240 })).toBe(true);
    }
  });

  it('clamps the left edge for targets at the right border', () => {
    const p = placeBubble({ left: 380, top: 100, right: 390, bottom: 120 }, bubble, phone);
    expect(p.left + bubble.width).toBeLessThanOrEqual(phone.width - 12);
  });
});
