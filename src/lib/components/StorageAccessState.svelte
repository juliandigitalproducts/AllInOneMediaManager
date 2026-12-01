<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { storageAccess } from '../stores/storageAccess.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /** V5: replaces the content while the app may not read the user's files. The raw error only under "Details". */
  let { error = '', onretry }: { error?: string; onretry?: () => void } = $props();

  $effect(() => {
    if (error) console.warn('[storage access]', error);
  });

  function retry() {
    storageAccess.check();
    onretry?.();
  }
</script>

<section class="access" role="status" aria-labelledby="access-title">
  <div class="art" aria-hidden="true"><Icon name="folder" size={56} fill /><span class="lock"><Icon name="lock" size={22} fill /></span></div>
  <h2 id="access-title" class="title-l">{t('access.title')}</h2>
  <p class="body-m">{t('access.text')}</p>
  <div class="row" style="justify-content: center">
    <md-filled-button onclick={() => storageAccess.open()}><Icon slot="icon" name="settings" />{t('access.open')}</md-filled-button>
    <md-outlined-button onclick={retry}><Icon slot="icon" name="refresh" />{t('access.retry')}</md-outlined-button>
  </div>
  {#if error}
    <details class="body-s muted">
      <summary>{t('access.details')}</summary>
      <code class="mono">{error}</code>
    </details>
  {/if}
</section>

<style>
  .access { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 12px; padding: 40px 16px; min-height: 50vh; }
  .access h2 { margin: 0; }
  .access p { margin: 0; max-width: 440px; color: var(--md-sys-color-on-surface-variant); }
  .art { position: relative; color: var(--md-sys-color-primary); }
  .lock { position: absolute; right: -6px; bottom: 2px; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: var(--md-sys-color-surface); color: var(--md-sys-color-tertiary); }
  details { max-width: 480px; text-align: start; }
  details code { display: block; white-space: pre-wrap; word-break: break-all; margin-top: 4px; }
</style>
