<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { dialogs } from '../stores/dialog.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';
  import InfoTip from './InfoTip.svelte';

  let { compact = false }: { compact?: boolean } = $props();
  const simple = $derived(!!settings.value.simpleMode);
  const mode = $derived((settings.value.ai.mode || 'local') as 'local' | 'remote' | 'double' | 'off');
  const providers = $derived(settings.value.ai.providers as { id: string; name: string }[]);
  const name = (id: string) => providers.find((p) => p.id === id)?.name;
  const local = $derived(name(settings.value.ai.localProvider));
  const remote = $derived(name(settings.value.ai.remoteProvider));
  const missing = $derived(mode !== 'off' && ((mode !== 'remote' && !local) || (mode !== 'local' && !remote)));

  const MODES = [
    { id: 'local', icon: 'computer' },
    { id: 'remote', icon: 'cloud' },
    { id: 'double', icon: 'bolt' },
    { id: 'off', icon: 'power_settings_new' },
  ] as const;

  async function onSimple(e: Event) {
    const want = !!(e.target as { selected?: boolean }).selected;
    if (want === simple) return;
    if (!want) {
      settings.set('simpleMode', false);
      return;
    }
    (e.target as { selected?: boolean }).selected = false;
    const ok = await dialogs.ask({
      icon: 'auto_awesome',
      title: t('simple.warnTitle'),
      body: t('simple.warnBody'),
      confirm: t('simple.enable'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    settings.applySimpleMode();
  }
</script>

<section class="card simple-card" class:on={simple} data-tour="simple-mode" aria-label={t('simple.title')}>
  <div class="row between" style="gap: 16px; align-items: flex-start">
    <div class="grow">
      <div class="row"><Icon name="auto_awesome" fill /><h2 style="margin: 0">{t('simple.title')}</h2>{#if simple}<span class="badge ok"><Icon name="check" />{t('simple.on')}</span>{/if}</div>
      {#if !compact}<p class="body-m" style="margin: 8px 0 0">{t('simple.help')}</p>{/if}
    </div>
    <md-switch selected={simple} aria-label={t('simple.title')} onchange={onSimple}></md-switch>
  </div>
</section>

<section class="card primary" data-tour="mode" aria-label={t('mode.title')}>
  <div class="row between" style="margin-bottom: 12px">
    <div class="row"><Icon name="neurology" fill /><h2 style="margin: 0">{t('mode.title')} <InfoTip key="mode" /></h2></div>
    <md-text-button onclick={() => nav.go('ai')}><Icon slot="icon" name="settings" />{t('mode.configure')}</md-text-button>
  </div>
  <div class="segmented big" role="radiogroup" style="width: 100%">
    {#each MODES as m (m.id)}
      <button role="radio" aria-checked={mode === m.id} class:on={mode === m.id} onclick={() => settings.set('ai.mode', m.id)}>
        <Icon name={mode === m.id ? 'check' : m.icon} />{t(`mode.${m.id}`)}
      </button>
    {/each}
  </div>
  {#if !compact}
    <p class="body-m" style="margin: 12px 0 0">{t(`mode.${mode}Desc`)}</p>
    <div class="row" style="margin-top: 8px">
      {#if mode === 'off'}
        <span class="badge"><Icon name="power_settings_new" />{t('mode.off')} – {t('ui.misc.offLocal')}</span>
      {:else}
        {#if mode !== 'remote'}<span class="badge ok"><Icon name="computer" />{local ?? t('mode.noLocal')}</span>{/if}
        {#if mode !== 'local'}<span class="badge"><Icon name="cloud" />{remote ?? t('mode.noRemote')}</span>{/if}
        {#if missing}<md-filled-button onclick={() => nav.go('ai')}><Icon slot="icon" name="add_link" />{t('mode.connectNow')}</md-filled-button>{/if}
      {/if}
    </div>
  {/if}
</section>

<style>
  .simple-card {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
  }
  .simple-card.on {
    background: var(--md-sys-color-tertiary-container);
    color: var(--md-sys-color-on-tertiary-container);
  }
  .simple-card h2 { font-size: 22px; line-height: 28px; }
</style>
