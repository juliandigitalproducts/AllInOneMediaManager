// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * V2: one back stack for Android "Back" and desktop "Esc". Overlays register while they are open; Back always
 * closes the topmost one – dialog / bottom sheet, then menu (drawer), then file browser – before it goes to the
 * previous page, and only on the overview the system takes over (no "really exit?").
 * Back never cancels running jobs: it only closes overlays and navigates.
 */
export type LayerKind = 'dialog' | 'drawer' | 'browser';

const PRIORITY: Record<LayerKind, number> = { dialog: 3, drawer: 2, browser: 1 };

export interface Layer {
  kind: LayerKind;
  close: () => void;
  /** True while the overlay holds unsaved input – Back asks before discarding it. */
  dirty?: () => boolean;
  seq: number;
}

export type BackResult = 'layer' | 'page' | 'exit';

export class Layers {
  #items: Layer[] = [];
  #seq = 0;

  /** Registers an open overlay; returns the function that removes it again (use as `$effect` cleanup). */
  push(kind: LayerKind, close: () => void, dirty?: () => boolean): () => void {
    const layer: Layer = { kind, close, dirty, seq: ++this.#seq };
    this.#items.push(layer);
    return () => {
      this.#items = this.#items.filter((l) => l !== layer);
    };
  }

  /** Highest kind first; within a kind the most recently opened. */
  top(): Layer | undefined {
    return this.#items.reduce<Layer | undefined>((best, l) => (!best || PRIORITY[l.kind] > PRIORITY[best.kind] || (PRIORITY[l.kind] === PRIORITY[best.kind] && l.seq > best.seq) ? l : best), undefined);
  }

  get size() {
    return this.#items.length;
  }
}

export interface BackDeps {
  layers: Layers;
  page: () => string;
  back: () => void;
  /** "Discard changes?" – resolves true for "Discard". */
  confirmDiscard: () => Promise<boolean>;
}

/**
 * Handles one Back / Esc press. Synchronous on purpose: Android needs to know right away whether the app
 * consumed it ('layer', 'page') or the system should handle it ('exit').
 */
export function handleBack(d: BackDeps): BackResult {
  const top = d.layers.top();
  if (top) {
    if (top.dirty?.()) void d.confirmDiscard().then((ok) => ok && top.close());
    else top.close();
    return 'layer';
  }
  if (d.page() !== 'home') {
    d.back();
    return 'page';
  }
  return 'exit';
}

export const layers = new Layers();
