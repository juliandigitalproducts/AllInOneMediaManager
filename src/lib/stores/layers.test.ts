// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it, vi } from 'vitest';
import { handleBack, Layers } from './layers';

function setup(page = 'rename') {
  const layers = new Layers();
  const back = vi.fn();
  const confirmDiscard = vi.fn(async () => true);
  const press = () => handleBack({ layers, page: () => page, back, confirmDiscard });
  return { layers, back, confirmDiscard, press };
}

describe('back stack (V2)', () => {
  it('closes dialog, then drawer, then file browser, then goes back a page', () => {
    const { layers, back, press } = setup();
    const order: string[] = [];
    const reg = (kind: 'dialog' | 'drawer' | 'browser') => {
      const off = layers.push(kind, () => (order.push(kind), off()));
    };
    // Registered in "wrong" order on purpose: priority decides, not the order of opening.
    reg('browser');
    reg('dialog');
    reg('drawer');
    expect([press(), press(), press()]).toEqual(['layer', 'layer', 'layer']);
    expect(order).toEqual(['dialog', 'drawer', 'browser']);
    expect(back).not.toHaveBeenCalled();
    expect(press()).toBe('page');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('closes the most recent of two dialogs first', () => {
    const { layers, press } = setup();
    const closed: string[] = [];
    const a = layers.push('dialog', () => (closed.push('a'), a()));
    const b = layers.push('dialog', () => (closed.push('b'), b()));
    press();
    expect(closed).toEqual(['b']);
  });

  it('on the overview hands Back to the system without asking', () => {
    const { press, back, confirmDiscard } = setup('home');
    expect(press()).toBe('exit');
    expect(back).not.toHaveBeenCalled();
    expect(confirmDiscard).not.toHaveBeenCalled();
  });

  it('asks before discarding unsaved input and keeps the dialog on "keep editing"', async () => {
    const { layers, confirmDiscard, press } = setup();
    const close = vi.fn();
    layers.push('dialog', close, () => true);
    confirmDiscard.mockResolvedValueOnce(false);
    expect(press()).toBe('layer');
    await Promise.resolve();
    await Promise.resolve();
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    confirmDiscard.mockResolvedValueOnce(true);
    press();
    await Promise.resolve();
    await Promise.resolve();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a clean dialog closes without asking', () => {
    const { layers, confirmDiscard, press } = setup();
    const close = vi.fn();
    layers.push('dialog', close, () => false);
    press();
    expect(close).toHaveBeenCalled();
    expect(confirmDiscard).not.toHaveBeenCalled();
  });

  it('removing a layer twice is harmless', () => {
    const { layers } = setup();
    const off = layers.push('drawer', () => {});
    off();
    off();
    expect(layers.size).toBe(0);
  });
});
