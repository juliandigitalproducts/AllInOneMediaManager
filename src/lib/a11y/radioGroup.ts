// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Keyboard pattern for role="radiogroup" made of buttons (K33, WAI-ARIA radio group):
 * arrow keys move to the previous/next option and select it, Home/End jump to the ends.
 * Use with a roving tabindex: only the checked option (or the first one) has tabindex 0.
 */
export function radioGroupKeydown(e: KeyboardEvent): void {
  const step: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!(e.key in step) && e.key !== 'Home' && e.key !== 'End') return;
  const group = e.currentTarget as HTMLElement;
  const radios = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
  const idx = radios.indexOf(document.activeElement as HTMLElement);
  if (idx < 0 || radios.length === 0) return;
  e.preventDefault();
  const next =
    e.key === 'Home' ? 0 : e.key === 'End' ? radios.length - 1 : (idx + step[e.key] + radios.length) % radios.length;
  radios[next].focus();
  radios[next].click();
}

/** tabindex for option `i` of a roving radio group whose checked index is `checked` (-1 = none). */
export function radioTabIndex(i: number, checked: number): number {
  return i === (checked < 0 ? 0 : checked) ? 0 : -1;
}
