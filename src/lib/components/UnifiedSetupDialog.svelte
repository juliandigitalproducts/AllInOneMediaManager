<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { tour } from '../tour/tourState.svelte';
  import { capabilities } from '../services/capabilities.svelte';
  import Icon from './Icon.svelte';
  import { t as tr } from '../i18n/index.svelte';
  import { STARTUP_AI_TIERS } from '../services/aiTier';

  let {
    open = $bindable(false),
  }: {
    open: boolean;
  } = $props();

  let selectedTier = $state<number>(1);
  let showTips = $state<boolean>(true);

  // One tier list for both dialogs (aiTier.ts), texts from i18n.
  const TIERS = STARTUP_AI_TIERS.map((x) => ({ ...x, id: x.tier, badgeClass: x.tier === 3 ? 'warn' : x.tier === 4 ? '' : 'ok' }));
  const status = $derived(capabilities.summary());

  function finish() {
    const item = TIERS.find((t) => t.id === selectedTier) || TIERS[0];
    settings.set('aiTier', selectedTier);
    settings.set('aiTierConfigured', true);
    settings.set('ai.mode', item.mode);
    settings.set('showTourHints', showTips);
    settings.set('onboarded', true);
    settings.save();

    if (!showTips) {
      tour.end();
    }

    open = false;
    toasts.show(tr('setup.welcomeToast', { tier: tr(item.titleKey) }), 'success');

    if (selectedTier === 2) {
      nav.go('ai');
    }
  }

  // Mandatory first-run setup: Back must not close it or navigate behind it.
  $effect(() => {
    if (open) return layers.push('dialog', () => {});
  });
</script>

{#if open}
  <div class="scrim" role="presentation">
    <div class="sheet unified-dialog" role="dialog" aria-modal="true" aria-labelledby="unified-dialog-title">
      <!-- Header -->
      <div class="dialog-header">
        <img src="icon.png" alt="AIOMM Logo" class="header-logo" />
        <div class="header-titles">
          <h2 id="unified-dialog-title">{tr('setup.welcomeTitle')}</h2>
          <p class="body-s muted">{tr('setup.welcomeIntro')}</p>
        </div>
      </div>

      <!-- AI Tiers Grid -->
      <div class="section-label">
        <Icon name="neurology" size={18} />
        <span>{tr('setup.chooseMode')}</span>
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
              <Icon name={selectedTier === t.id ? 'check_circle' : 'radio_button_unchecked'} size={18} />
              <span>{tr(selectedTier === t.id ? 'aiTier.selected' : 'aiTier.select')}</span>
            </div>
          </button>
        {/each}
      </div>

      <!-- System Capabilities Status -->
      <div class="system-bar">
        <div class="system-item">
          <Icon name="folder_open" size={16} />
          <span>{tr('setup.files')}: <b>{tr(status.files)}</b></span>
        </div>
        <div class="system-item">
          <Icon name="speed" size={16} />
          <span>{tr('setup.video')}: <b>{tr(status.video)}</b></span>
        </div>
        <div class="system-item">
          <Icon name="memory" size={16} />
          <span>{tr('setup.graphics')}: <b>{tr(status.graphics)}</b></span>
        </div>
      </div>

      <!-- Options & Actions Footer -->
      <div class="dialog-footer">
        <label class="tips-toggle">
          <md-switch
            selected={showTips}
            onchange={(e: Event) => (showTips = (e.target as any).selected)}
          ></md-switch>
          <span>{tr('setup.tips')}</span>
        </label>

        <span class="grow"></span>

        <md-filled-button onclick={finish}>
          <Icon slot="icon" name="rocket_launch" />
          {tr('setup.start')}
        </md-filled-button>
      </div>
    </div>
  </div>
{/if}

<style>
  .unified-dialog {
    max-width: 860px;
    width: 100%;
    overflow-wrap: anywhere;
    max-height: 90vh;
    display: flex;
    flex-direction: column;
    padding: 24px;
    border-radius: 20px;
    background: var(--md-sys-color-surface, #ffffff);
    color: var(--md-sys-color-on-surface, #1d1b20);
    box-shadow: 0 12px 48px rgba(0, 0, 0, 0.3);
    overflow-y: auto;
  }

  @media (max-width: 400px) {
    .unified-dialog { padding: 16px; }
    .dialog-header .header-logo { width: 40px; height: 40px; }
  }

  .dialog-header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
  }

  .header-logo {
    width: 56px;
    height: 56px;
    border-radius: 14px;
    flex-shrink: 0;
  }

  .header-titles h2 {
    margin: 0 0 4px;
    font-size: 22px;
    font-weight: 700;
  }

  .header-titles p {
    margin: 0;
  }

  .section-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--md-sys-color-primary, #6750a4);
    margin-bottom: 12px;
  }

  .tier-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }

  .tier-card {
    all: unset;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    padding: 16px;
    border-radius: 14px;
    border: 2px solid var(--md-sys-color-outline-variant, #cac4d0);
    background: var(--md-sys-color-surface-container-low, #f7f2fa);
    transition: all 0.15s ease;
    box-sizing: border-box;
    text-align: left;
  }

  .tier-card:hover {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-surface-container, #f3edf7);
  }

  .tier-card.selected {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-primary-container, #eaddff);
    color: var(--md-sys-color-on-primary-container, #21005d);
    box-shadow: 0 2px 10px rgba(103, 80, 164, 0.15);
  }

  .card-top {
    flex-wrap: wrap;
    gap: 6px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
  }

  .tier-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
  }

  .tier-title {
    margin: 0 0 2px;
    font-size: 16px;
    font-weight: 600;
  }

  .tier-sub {
    font-size: 12.5px;
    font-weight: 500;
    opacity: 0.8;
    margin-bottom: 6px;
  }

  .tier-desc {
    font-size: 12px;
    line-height: 1.4;
    margin: 0 0 12px;
    opacity: 0.85;
    flex-grow: 1;
  }

  .select-indicator {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    margin-top: auto;
  }

  .tier-card.selected .select-indicator {
    color: var(--md-sys-color-primary, #6750a4);
  }

  .system-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--md-sys-color-surface-container, #f3edf7);
    font-size: 12.5px;
    margin-bottom: 20px;
  }

  .system-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--md-sys-color-on-surface-variant, #49454f);
  }

  .dialog-footer {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding-top: 14px;
    border-top: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
  }

  .tips-toggle {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 13.5px;
    cursor: pointer;
    user-select: none;
  }

  .grow {
    flex-grow: 1;
  }
</style>
