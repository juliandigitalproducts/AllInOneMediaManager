// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import 'material-symbols/rounded.css';
import './app.css';
import '@material/web/button/filled-button.js';
import '@material/web/button/filled-tonal-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/iconbutton/icon-button.js';
import '@material/web/iconbutton/filled-tonal-icon-button.js';
import '@material/web/switch/switch.js';
import '@material/web/slider/slider.js';
import '@material/web/checkbox/checkbox.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/progress/linear-progress.js';
import '@material/web/progress/circular-progress.js';
import '@material/web/tabs/tabs.js';
import '@material/web/tabs/primary-tab.js';
import { mount } from 'svelte';
import App from './App.svelte';
import { toasts } from './lib/stores/toast.svelte';
import { t } from './lib/i18n/index.svelte';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    console.error('[AIOMM] Unhandled Promise Rejection:', event.reason);
    const msg = (event.reason?.message || String(event.reason || t('ui.misc.unknownError'))).trim();
    if (msg.includes('aborted') || msg.includes('AbortError')) return;
    toasts.show(t('ui.misc.notice', { msg }), 'error');
  });

  window.addEventListener('error', (event) => {
    console.error('[AIOMM] Window Error:', event.error || event.message);
    if (event.message?.includes('ResizeObserver') || event.message?.includes('Script error')) return;
    toasts.show(t('ui.misc.error', { msg: event.message }), 'error');
  });
}

async function start() {
  if (import.meta.env.DEV && !import.meta.env.VITE_WEB && !('__TAURI_INTERNALS__' in window)) (await import('./dev/mock')).installMock();
  mount(App, { target: document.getElementById('app')! });
}
start();
