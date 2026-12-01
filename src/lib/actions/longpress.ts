// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Long-press (touch, ~500 ms) and right-click (mouse) both call `handler` with the pointer position – the context
 * menu gesture of Android and desktop. A long-press suppresses the click that follows it.
 */
export function longpress(node: HTMLElement, handler: (x: number, y: number) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;
  let fired = false;
  let fn = handler;

  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  const down = (e: PointerEvent) => {
    fired = false;
    if (e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      fired = true;
      if (start) fn(start.x, start.y);
      start = null;
    }, 500);
  };
  const move = (e: PointerEvent) => start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10 && cancel();
  const menu = (e: MouseEvent) => {
    e.preventDefault();
    // Android web views also fire contextmenu on a long-press – open the menu only once. `fired` stays set until the
    // next press, so the click that may still follow the long-press does not also select the item.
    if (!fired) fn(e.clientX, e.clientY);
    fired = true;
    cancel();
  };
  const click = (e: MouseEvent) => {
    if (fired) {
      e.preventDefault();
      e.stopImmediatePropagation();
      fired = false;
    }
  };
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', cancel);
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('contextmenu', menu);
  node.addEventListener('click', click, true);
  return {
    update(h: (x: number, y: number) => void) {
      fn = h;
    },
    destroy() {
      cancel();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', cancel);
      node.removeEventListener('pointercancel', cancel);
      node.removeEventListener('contextmenu', menu);
      node.removeEventListener('click', click, true);
    },
  };
}
