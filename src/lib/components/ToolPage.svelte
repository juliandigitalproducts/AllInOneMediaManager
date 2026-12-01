<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { t } from '../i18n/index.svelte';
  import { TOOL_PRESETS, TOOL_SETTINGS, TOOL_USE_PRESETS, ULTRA_FAST } from '../settings/schema';
  import { nav } from '../stores/nav.svelte';
  import Icon from './Icon.svelte';
  import AiTag from './AiTag.svelte';
  import SettingsPanel from './SettingsPanel.svelte';
  import ToolModes from './ToolModes.svelte';
  import UltraFast from './UltraFast.svelte';
  import StorageAccessState from './StorageAccessState.svelte';
  import { storageAccess } from '../stores/storageAccess.svelte';

  let {
    tool,
    icon,
    intro,
    children,
    attribution,
  }: { tool: string; icon: string; intro?: Snippet; children: Snippet; attribution?: string } = $props();
  // Tools with presets open with them visible – picking a setup is part of using the tool.
  const hasPresets = $derived(!!(TOOL_PRESETS[tool] || TOOL_USE_PRESETS[tool]));
  let showSettings = $state(untrack(() => !!(TOOL_PRESETS[tool] || TOOL_USE_PRESETS[tool])));
</script>

<div class="page">
  <header class="card tertiary">
    <div class="row" style="flex-wrap: nowrap; align-items: flex-start">
      <div class="tile-icon" style="width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; background: var(--md-sys-color-tertiary); color: var(--md-sys-color-on-tertiary); flex: none">
        <Icon name={icon} fill size={28} />
      </div>
      <div class="grow">
        <div class="row" style="gap: 8px; align-items: center; flex-wrap: wrap">
          <h2 class="title-l" style="margin: 0">{t(`tools.${tool}.title`)}</h2>
          <AiTag {tool} />
        </div>
        <p class="body-m" style="margin: 4px 0 0">{t(`tools.${tool}.how`)}</p>
      </div>
    </div>
    {@render intro?.()}
  </header>

  <!-- V5: without access to the user's files (Android) the tool shows how to grant it instead of failing. -->
  {#if !storageAccess.granted}
    <StorageAccessState />
  {:else}
  {#if tool in ULTRA_FAST}<UltraFast {tool} />{/if}

  {#if TOOL_SETTINGS[tool]}
    <section class="card" data-tour="tool-settings">
      <button class="row" style="all: unset; cursor: pointer; display: flex; width: 100%; align-items: center; gap: 8px" aria-expanded={showSettings} onclick={() => (showSettings = !showSettings)}>
        <Icon name="tune" />
        <span class="title-m grow">{t('bridge.toolSettings')}</span>
        <Icon name={showSettings ? 'expand_less' : 'expand_more'} />
      </button>
      {#if showSettings}
        <div class="notice info body-s" style="margin: 12px 0">
          <Icon name="account_tree" />
          <span>{t('bridge.explain')} <a href="#/settings" onclick={(e) => (e.preventDefault(), nav.go('settings'))}>{t('bridge.openGlobal')}</a></span>
        </div>
        {#if hasPresets}<ToolModes {tool} />{:else}<SettingsPanel defs={TOOL_SETTINGS[tool]} />{/if}
      {/if}
    </section>
  {/if}

  {@render children()}
  {/if}

  {#if attribution}<p class="attribution">{attribution}</p>{/if}
</div>
