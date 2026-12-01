// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * Material Web components (<md-*>) are real, keyboard-accessible controls with
 * an internal native button/input, but the Svelte compiler cannot know that.
 */
const mdFalsePositives = new Set(['a11y_click_events_have_key_events', 'a11y_no_static_element_interactions', 'a11y_label_has_associated_control']);

export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // N11: only suppressed for Material web components (<md-…>), not for every element.
    // The code frame of the warning shows the element and its first lines, which contain the <md-…> control.
    warningFilter: (w) => !(mdFalsePositives.has(w.code) && /<md-/.test(`${w.message ?? ''}\n${w.frame ?? ''}`)),
  },
};
