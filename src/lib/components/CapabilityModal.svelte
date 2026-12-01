<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { capabilities } from '../services/capabilities.svelte';
  import { nav } from '../stores/nav.svelte';
  import Icon from './Icon.svelte';
  import { t } from '../i18n/index.svelte';

  function close() {
    capabilities.missingModalOpen = false;
    capabilities.missingCapability = null;
    capabilities.missingTool = null;
  }

  function proceedAnyway() {
    const tool = capabilities.missingTool;
    close();
    if (tool) nav.go(tool as any);
  }

  function openSettings() {
    close();
    nav.go('settings', 'general');
  }

  function openAi() {
    close();
    nav.go('ai');
  }

  $effect(() => {
    if (capabilities.missingModalOpen && capabilities.missingCapability) return layers.push('dialog', () => close());
  });
</script>

{#if capabilities.missingModalOpen && capabilities.missingCapability}
  {@const cap = capabilities.missingCapability}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="cap-title">
      <div class="modal-header">
        <div class="icon-wrap" class:error={cap.status === 'error'} class:warn={cap.status === 'warn'}>
          <Icon name={cap.status === 'error' ? 'error' : 'warning'} size={32} />
        </div>
        <div>
          <h2 id="cap-title">{cap.name}</h2>
          <span class="badge" class:warn={cap.status === 'warn'} class:error={cap.status === 'error'}>
            {cap.status === 'error' ? t('ui.caps.unavailable') : t('ui.caps.limited')}
          </span>
        </div>
      </div>

      <div class="modal-body">
        <p class="body-m primary-text">{cap.message}</p>
        <div class="notice info body-s">
          <Icon name="lightbulb" />
          <span><b>{t('ui.caps.solution')}</b> {cap.recommendation}</span>
        </div>
      </div>

      <div class="modal-actions">
        {#if cap.id === 'aiRequired'}
          <md-filled-button onclick={openAi}>
            <Icon slot="icon" name="neurology" />
            {t('ui.caps.openAi')}
          </md-filled-button>
        {:else}
          <md-outlined-button onclick={openSettings}>
            <Icon slot="icon" name="settings" />
            {t('page.settings')}
          </md-outlined-button>
        {/if}
        <md-text-button onclick={proceedAnyway}>{t('ui.caps.proceed')}</md-text-button>
        <md-filled-tonal-button onclick={close}>{t('common.close')}</md-filled-tonal-button>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 16px;
  }

  .icon-wrap {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-surface-variant);
    color: var(--md-sys-color-on-surface-variant);
    flex-shrink: 0;
  }

  .icon-wrap.warn {
    background: var(--md-sys-color-tertiary-container);
    color: var(--md-sys-color-on-tertiary-container);
  }

  .icon-wrap.error {
    background: var(--md-sys-color-error-container);
    color: var(--md-sys-color-on-error-container);
  }

  .modal-header h2 {
    margin: 0 0 4px;
    font-size: 20px;
  }

  .primary-text {
    margin: 0 0 16px;
    line-height: 1.5;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    margin-top: 24px;
    flex-wrap: wrap;
  }
</style>
