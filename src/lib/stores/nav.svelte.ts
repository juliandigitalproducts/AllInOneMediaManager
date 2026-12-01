// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Hash-based navigation so the Android back button / browser history work naturally. */

export type Page =
  | 'home'
  | 'duplicates'
  | 'sort'
  | 'persons'
  | 'intro'
  | 'montage'
  | 'maintenance'
  | 'quality'
  | 'rename'
  | 'privacy'
  | 'storage'
  | 'library'
  | 'redact'
  | 'bgremove'
  | 'upscale'
  | 'img2video'
  | 'editor'
  | 'cover'
  | 'videoeditor'
  | 'settings'
  | 'ai'
  | 'permissions'
  | 'transfers'
  | 'imprint'
  | 'privacyPolicy'
  | 'licenses'
  | 'about';

function parse(): { page: Page; tab: string } {
  const [page, tab] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: (page || 'home') as Page, tab: tab ?? '' };
}

class Nav {
  page = $state<Page>(parse().page);
  tab = $state(parse().tab);

  constructor() {
    window.addEventListener('hashchange', () => {
      const p = parse();
      this.page = p.page;
      this.tab = p.tab;
      document.querySelector('main')?.scrollTo({ top: 0 });
    });
  }

  #depth = 0;

  go(page: Page, tab = '') {
    this.#depth++;
    location.hash = `/${page}${tab ? `/${tab}` : ''}`;
  }

  /** Back to the previous page inside the app, or to the overview if there is none. */
  back() {
    if (this.#depth > 0) {
      this.#depth--;
      history.back();
    } else this.go('home');
  }
}

export const nav = new Nav();
