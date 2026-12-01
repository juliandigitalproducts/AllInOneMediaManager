// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { longpress } from './longpress';

// Node has EventTarget/Event but no DOM: a minimal element and pointer events are enough for the action.
const ev = (type: string, init: Record<string, unknown> = {}) => Object.assign(new Event(type, { cancelable: true }), init);
const node = () => new EventTarget() as unknown as HTMLElement;

describe('long-press / right-click action (V3 context menu)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const el = node();
    const handler = vi.fn();
    const clicked = vi.fn();
    const action = longpress(el, handler);
    el.addEventListener('click', clicked);
    return { el, handler, clicked, action };
  }

  it('touch: 500 ms opens the menu once and swallows the following click', () => {
    const { el, handler, clicked } = setup();
    el.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 20 }));
    vi.advanceTimersByTime(499);
    expect(handler).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(handler).toHaveBeenCalledWith(10, 20);
    el.dispatchEvent(ev('pointerup'));
    el.dispatchEvent(ev('click'));
    expect(clicked).not.toHaveBeenCalled();
    // The next normal tap is a click again.
    el.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 20 }));
    el.dispatchEvent(ev('pointerup'));
    el.dispatchEvent(ev('click'));
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('Android web view: contextmenu after the long-press does not open a second menu, the click is still swallowed', () => {
    const { el, handler, clicked } = setup();
    el.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 5, clientY: 5 }));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(ev('contextmenu', { clientX: 5, clientY: 5 }));
    el.dispatchEvent(ev('pointerup'));
    el.dispatchEvent(ev('click'));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('web view that fires contextmenu before the timer: one menu, no click', () => {
    const { el, handler, clicked } = setup();
    el.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 1, clientY: 2 }));
    vi.advanceTimersByTime(400);
    el.dispatchEvent(ev('contextmenu', { clientX: 1, clientY: 2 }));
    vi.advanceTimersByTime(500);
    el.dispatchEvent(ev('click'));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('moving the finger (scrolling) cancels the long-press', () => {
    const { el, handler } = setup();
    el.dispatchEvent(ev('pointerdown', { pointerType: 'touch', clientX: 0, clientY: 0 }));
    el.dispatchEvent(ev('pointermove', { clientX: 0, clientY: 30 }));
    vi.advanceTimersByTime(600);
    expect(handler).not.toHaveBeenCalled();
  });

  it('mouse: right-click opens the menu, a left click afterwards is a normal click', () => {
    const { el, handler, clicked } = setup();
    const menu = ev('contextmenu', { clientX: 7, clientY: 8 });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(handler).toHaveBeenCalledWith(7, 8);
    el.dispatchEvent(ev('pointerdown', { pointerType: 'mouse' }));
    el.dispatchEvent(ev('click'));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('destroy removes the listeners', () => {
    const { el, handler, action } = setup();
    action.destroy();
    el.dispatchEvent(ev('contextmenu', { clientX: 1, clientY: 1 }));
    expect(handler).not.toHaveBeenCalled();
  });
});
