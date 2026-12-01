// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
  action?: { label: string; run: () => void };
}

class Toasts {
  items = $state<Toast[]>([]);
  #n = 0;

  show(text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], ms = 5000) {
    const id = ++this.#n;
    this.items.push({ id, text, kind, action });
    setTimeout(() => this.dismiss(id), action ? ms * 2 : ms);
  }

  error(e: unknown) {
    this.show(String((e as any)?.message ?? e), 'error');
  }

  dismiss(id: number) {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
