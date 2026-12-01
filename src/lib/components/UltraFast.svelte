<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import { ULTRA_FAST, getPath } from '../settings/schema';
  import Icon from './Icon.svelte';

  /** UltraFast switch of a tool: algorithmic fast path with a per-tool recommendation. */
  let { tool }: { tool: string } = $props();
  const path = $derived(`tools.${tool}.ultraFast`);
  const on = $derived(!!getPath(settings.value, path));
  const rec = $derived(ULTRA_FAST[tool]);
</script>

<section class="card ultra" class:on data-tour="ultrafast">
  <div class="row" style="flex-wrap: nowrap; align-items: flex-start">
    <div class="u-icon" aria-hidden="true"><Icon name="bolt" fill={on} /></div>
    <div class="grow" style="min-width: 0">
      <div class="row" style="gap: 8px">
        <label class="title-m" for="uf-{tool}">{t('ultra.title')}</label>
        <span class="badge" class:ok={on === rec} title={t(`ultra.${tool}.why`)}>
          <Icon name="recommend" size={16} />{t('ultra.recommended', { value: rec ? t('common.on') : t('common.off') })}
        </span>
      </div>
      <p class="body-s" style="margin: 4px 0 0">{t(`ultra.${tool}.desc`)}</p>
      {#if on !== rec}
        <p class="body-s muted" style="margin: 4px 0 0">
          {t(`ultra.${tool}.why`)}
          <button class="link" onclick={() => settings.set(path, rec)}>{t('ultra.useRecommended')}</button>
        </p>
      {/if}
    </div>
    <md-switch id="uf-{tool}" icons selected={on} aria-label={t('ultra.title')} onchange={(e: Event) => settings.set(path, (e.target as any).selected)}></md-switch>
  </div>
</section>

<style>
  .ultra { transition: background-color 0.25s var(--ease), box-shadow 0.25s; }
  .ultra.on { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
  .u-icon {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-surface-container-highest);
    color: var(--md-sys-color-primary);
    transition: background-color 0.25s, color 0.25s, transform 0.3s var(--ease-emph);
  }
  .ultra.on .u-icon { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); transform: rotate(-8deg) scale(1.05); }
  .link {
    all: unset;
    cursor: pointer;
    color: var(--md-sys-color-primary);
    font-weight: 500;
    text-decoration: underline;
  }
  .link:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; border-radius: 4px; }
</style>
