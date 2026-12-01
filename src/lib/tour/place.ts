// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Where the tour bubble goes for a highlighted element. Pure, so it can be tested without a browser. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface View {
  width: number;
  height: number;
  /** Safe-area insets (status bar, gesture bar). */
  insetTop: number;
  insetBottom: number;
}

const GAP = 14;
const MARGIN = 12;

/**
 * Below the target if it fits, else above it, else (the target is taller than the free space, e.g. the whole tool
 * grid on a phone) pinned to the bottom edge over the target. The result always lies inside the visible area, so the
 * Next/Back buttons stay reachable; a bubble taller than the screen starts at the top and scrolls inside (CSS).
 */
export function placeBubble(target: Box, bubble: { width: number; height: number }, view: View): { left: number; top: number } {
  const minTop = view.insetTop + MARGIN;
  const maxTop = Math.max(minTop, view.height - view.insetBottom - MARGIN - bubble.height);
  let top: number;
  if (target.bottom + GAP + bubble.height <= view.height - view.insetBottom - MARGIN && target.bottom + GAP >= minTop) top = target.bottom + GAP;
  else if (target.top - GAP - bubble.height >= minTop && target.top - GAP <= view.height) top = target.top - GAP - bubble.height;
  else top = maxTop;
  top = Math.min(Math.max(top, minTop), maxTop);
  const left = Math.min(Math.max(target.left, MARGIN), Math.max(MARGIN, view.width - MARGIN - bubble.width));
  return { left, top };
}
