// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Coach-mark tours per page. `target` is a `[data-tour]` id; text comes from `tour.<page>.<id>`. */
export const TOURS: Record<string, string[]> = {
  home: ['mode', 'tiles', 'studio', 'library-stats', 'nav'],
  duplicates: ['tool-settings', 'sources', 'dataflow', 'run', 'results'],
  sort: ['tool-settings', 'sources', 'dataflow', 'categories', 'run'],
  persons: ['tool-settings', 'sources', 'dataflow', 'run', 'people'],
  intro: ['legal', 'tool-settings', 'sources', 'run'],
  montage: ['prompt', 'tool-settings', 'sources', 'dataflow', 'run'],
  maintenance: ['tool-settings', 'sources', 'run'],
  quality: ['tool-settings', 'sources', 'run'],
  rename: ['tool-settings', 'sources', 'run'],
  privacy: ['tool-settings', 'sources', 'run'],
  storage: ['sources', 'run'],
  library: ['search', 'filters'],
  settings: ['mode', 'sections'],
  ai: ['mode', 'discover', 'advisor', 'providers', 'roles', 'efficiency'],
  bgremove: ['tool-settings', 'sources', 'run'],
  upscale: ['tool-settings', 'sources', 'run'],
  img2video: ['tool-settings', 'sources', 'run'],
  editor: ['tool-settings', 'sources'],
  cover: ['tool-settings', 'sources', 'run'],
  permissions: ['permissions'],
  transfers: ['log'],
};
