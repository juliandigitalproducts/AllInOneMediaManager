<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /** V3: "Change category" for one or several files. `null` removes the category (hands it back to auto). */
  let { count, categories, current, onpick, onclose }: { count: number; categories: string[]; current?: string | null; onpick: (category: string | null) => void; onclose: () => void } = $props();

  let query = $state('');
  const q = $derived(query.trim());
  const shown = $derived(categories.filter((c) => c.toLowerCase().includes(q.toLowerCase())));
  const isNew = $derived(!!q && !categories.some((c) => c.toLowerCase() === q.toLowerCase()));

  $effect(() => layers.push('dialog', () => onclose(), () => isNew));
</script>

<div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="cp-title">
    <h2 id="cp-title">{count > 1 ? t('library.changeCategoryN', { n: count }) : t('library.changeCategory')}</h2>
    <md-outlined-text-field label={t('library.categorySearch')} value={query} oninput={(e: Event) => (query = (e.target as any).value)} onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && q && onpick(isNew ? q : (shown[0] ?? q))}>
      <span slot="leading-icon" class="material-symbols-rounded">search</span>
    </md-outlined-text-field>
    <div class="list" role="listbox" aria-labelledby="cp-title">
      {#if isNew}
        <button class="row-btn" onclick={() => onpick(q)}><Icon name="add" /><span class="body-l">{t('library.newCategory', { name: q })}</span></button>
      {/if}
      {#each shown as c (c)}
        <button class="row-btn" role="option" aria-selected={c === current} onclick={() => onpick(c)}>
          <Icon name={c === current ? 'radio_button_checked' : 'radio_button_unchecked'} />
          <span class="body-l grow ellipsis">{c}</span>
        </button>
      {/each}
      {#if current}
        <button class="row-btn" onclick={() => onpick(null)}><Icon name="label_off" /><span class="body-l">{t('library.removeCategory')}</span></button>
      {/if}
    </div>
    <div class="actions"><md-text-button onclick={onclose}>{t('common.cancel')}</md-text-button></div>
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; max-height: 50vh; overflow: auto; margin: 0 -8px; }
  .row-btn { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 8px; border-radius: 12px; cursor: pointer; }
  .row-btn:hover, .row-btn:focus-visible { background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent); }
</style>
