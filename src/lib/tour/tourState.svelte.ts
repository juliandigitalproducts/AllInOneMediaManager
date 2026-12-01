// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { settings } from '../stores/settings.svelte';
import { TOURS } from './steps';

const currentPage = () => location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';

class Tour {
  page = $state<string | null>(null);
  index = $state(0);

  get steps(): string[] {
    return this.page ? (TOURS[this.page] ?? []).filter((s) => document.querySelector(`[data-tour="${s}"]`)) : [];
  }

  start(page: string) {
    if (!TOURS[page]) return;
    this.page = page;
    this.index = 0;
    if (!this.steps.length) this.page = null;
  }

  maybeAutoStart(page: string) {
    if (settings.value.showTourHints === false || !settings.value.onboarded || settings.value.tourSeen?.[page]) return;
    // Only start if the user is still on that page when the delay elapses.
    setTimeout(() => currentPage() === page && this.start(page), 700);
  }

  next() {
    if (this.index < this.steps.length - 1) this.index++;
    else this.end();
  }

  prev() {
    if (this.index > 0) this.index--;
  }

  end() {
    if (this.page) settings.set(`tourSeen.${this.page}`, true);
    this.page = null;
  }
}

export const tour = new Tour();
