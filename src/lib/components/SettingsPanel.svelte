<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { t } from '../i18n/index.svelte';
  import { isVisible, type SettingDef } from '../settings/schema';
  import SettingField from './SettingField.svelte';

  let {
    defs,
    title,
    showAdvancedToggle = true,
    forceAdvanced = false,
    includeCustom = true,
  }: { defs: SettingDef[]; title?: string; showAdvancedToggle?: boolean; forceAdvanced?: boolean; includeCustom?: boolean } = $props();
  let advancedToggle = $state(false);
  const advanced = $derived(forceAdvanced || advancedToggle);

  const visible = $derived(
    defs.filter((d) => {
      if (d.hidden) return false;
      if (d.advanced && !advanced) return false;
      if (d.custom && !includeCustom) return false;
      return isVisible(d);
    }),
  );
  const hasAdvanced = $derived(defs.some((d) => d.advanced));
</script>

<div class="stack" style="gap: 0">
  {#if title || (showAdvancedToggle && hasAdvanced && !forceAdvanced)}
    <div class="row between" style="margin-bottom: 4px">
      {#if title}<h3 class="title-s">{title}</h3>{:else}<span></span>{/if}
      {#if showAdvancedToggle && hasAdvanced && !forceAdvanced}
        <label class="row label-m muted" style="cursor: pointer">
          {t('common.advanced')}
          <md-switch selected={advancedToggle} onchange={(e: Event) => (advancedToggle = (e.target as any).selected)}></md-switch>
        </label>
      {/if}
    </div>
  {/if}
  {#each visible as def (def.path)}
    <SettingField {def} />
  {/each}
</div>
