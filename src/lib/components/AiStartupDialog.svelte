<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { toasts } from '../stores/toast.svelte';
  import Icon from './Icon.svelte';
  import { t as tr } from '../i18n/index.svelte';
  import { STARTUP_AI_TIERS } from '../services/aiTier';

  let {
    open = $bindable(false),
  }: {
    open: boolean;
  } = $props();

  const currentMode = $derived(settings.value?.ai?.mode ?? 'local');
  const storedTier = $derived(Number(settings.value?.aiTier ?? (currentMode === 'off' ? 4 : currentMode === 'remote' ? 3 : 1)));

  let selectedTier = $state<number>(1);

  $effect(() => {
    if (open) {
      selectedTier = storedTier;
    }
  });

  // One tier list for both dialogs (aiTier.ts), texts from i18n.
  const TIERS = STARTUP_AI_TIERS.map((x) => ({ ...x, id: x.tier, badgeClass: x.tier === 3 ? 'warn' : x.tier === 4 ? '' : 'ok' }));

  function applyTier(tier: number) {
    selectedTier = tier;
    const item = TIERS.find((t) => t.id === tier);
    if (!item) return;

    settings.set('aiTier', tier);
    settings.set('aiTierConfigured', true);
    settings.set('ai.mode', item.mode);
    settings.save();

    toasts.show(tr('aiTier.applied', { tier: tr(item.titleKey) }), 'success');
    open = false;

    if (tier === 2) {
      nav.go('ai');
    }
  }

  function openAdvanced() {
    open = false;
    nav.go('ai');
  }

  $effect(() => {
    if (open) return layers.push('dialog', () => (open = false));
  });
</script>

{#if open}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && (open = false)}>
    <div class="sheet tier-dialog" role="dialog" aria-modal="true" aria-labelledby="tier-dialog-title">
      <div class="header-row">
        <div class="header-icon">
          <Icon name="neurology" size={32} />
        </div>
        <div class="header-text">
          <h2 id="tier-dialog-title">{tr('aiTier.title')}</h2>
          <p class="body-s muted">{tr('aiTier.intro')}</p>
        </div>
        <md-icon-button aria-label={tr('common.close')} onclick={() => (open = false)}>
          <Icon name="close" />
        </md-icon-button>
      </div>

      <div class="tier-grid">
        {#each TIERS as t (t.id)}
          <button
            type="button"
            class="tier-card"
            class:selected={selectedTier === t.id}
            onclick={() => (selectedTier = t.id)}
          >
            <div class="card-top">
              <span class="tier-pill"><Icon name={t.icon} size={18} /> {tr('aiTier.pill', { n: t.id })}</span>
              <span class="badge {t.badgeClass}">{tr(t.badgeKey)}</span>
            </div>
            <h3 class="tier-title">{tr(t.titleKey).split(': ')[1] ?? tr(t.titleKey)}</h3>
            <div class="tier-sub">{tr(t.subtitleKey)}</div>
            <p class="tier-desc">{tr(t.descKey)}</p>
            <div class="select-indicator">
              <Icon name={selectedTier === t.id ? 'check_circle' : 'radio_button_unchecked'} size={20} />
              <span>{tr(selectedTier === t.id ? 'aiTier.selected' : 'aiTier.select')}</span>
            </div>
          </button>
        {/each}
      </div>

      <div class="footer-row">
        <md-text-button onclick={openAdvanced}>
          <Icon slot="icon" name="tune" />
          {tr('aiTier.advanced')}
        </md-text-button>
        <span class="grow"></span>
        <md-outlined-button onclick={() => (open = false)}>{tr('common.cancel')}</md-outlined-button>
        <md-filled-button onclick={() => applyTier(selectedTier)}>
          <Icon slot="icon" name="check" />
          {tr('aiTier.applySelection')}
        </md-filled-button>
      </div>
    </div>
  </div>
{/if}

<style>
  .tier-dialog {
    max-width: 820px;
    width: 95vw;
    padding: 24px;
    border-radius: 20px;
    background: var(--md-sys-color-surface, #fff);
  }

  .header-row {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 20px;
  }

  .header-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    background: var(--md-sys-color-primary-container, #eaddff);
    color: var(--md-sys-color-on-primary-container, #21005d);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .header-text {
    flex: 1;
  }

  .header-text h2 {
    margin: 0 0 4px;
    font-size: 22px;
    font-weight: 600;
  }

  .header-text p {
    margin: 0;
  }

  .tier-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
    gap: 16px;
    margin-bottom: 24px;
    max-height: 60vh;
    overflow-y: auto;
    padding: 4px;
  }

  .tier-card {
    all: unset;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    padding: 18px;
    border-radius: 16px;
    border: 2px solid var(--md-sys-color-outline-variant, #cac4d0);
    background: var(--md-sys-color-surface-container-low, #f7f2fa);
    transition: all 0.2s ease;
    box-sizing: border-box;
    text-align: left;
  }

  .tier-card:hover {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-surface-container, #f3edf7);
    transform: translateY(-2px);
  }

  .tier-card.selected {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-primary-container, #eaddff);
    color: var(--md-sys-color-on-primary-container, #21005d);
    box-shadow: 0 4px 12px rgba(103, 80, 164, 0.15);
  }

  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
    gap: 8px;
  }

  .tier-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .tier-title {
    margin: 0 0 2px;
    font-size: 17px;
    font-weight: 600;
  }

  .tier-sub {
    font-size: 13px;
    font-weight: 500;
    opacity: 0.8;
    margin-bottom: 8px;
  }

  .tier-desc {
    font-size: 13px;
    line-height: 1.45;
    margin: 0 0 16px;
    opacity: 0.85;
    flex-grow: 1;
  }

  .select-indicator {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    margin-top: auto;
  }

  .tier-card.selected .select-indicator {
    color: var(--md-sys-color-primary, #6750a4);
  }

  .footer-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
  }

  .grow {
    flex-grow: 1;
  }
</style>
