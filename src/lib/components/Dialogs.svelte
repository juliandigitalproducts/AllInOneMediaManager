<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { dialogs } from '../stores/dialog.svelte';
  import Icon from './Icon.svelte';
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';

  let acknowledged = $state(false);
  $effect(() => {
    if (dialogs.current) acknowledged = false;
  });

  $effect(() => {
    if (dialogs.current) return layers.push('dialog', () => dialogs.close(false));
  });
</script>

{#if dialogs.current}
  {@const d = dialogs.current}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && dialogs.close(false)}>
    <div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title">
      {#if d.icon}<div style="text-align: center; color: var(--md-sys-color-secondary)"><Icon name={d.icon} size={28} /></div>{/if}
      <h2 id="dlg-title" style="text-align: center">{d.title}</h2>
      <div class="body-m muted" style="white-space: pre-line">{d.body}</div>
      {#if d.permission}
        <label class="card filled row" style="justify-content: space-between; flex-wrap: nowrap; cursor: pointer">
          <span class="title-s">{t(`perm.${d.permission}.label`)}</span>
          <md-switch selected={!!settings.value.permissions[d.permission]} onchange={(e: Event) => settings.set(`permissions.${d.permission}`, (e.target as any).selected)}></md-switch>
        </label>
      {/if}
      {#if d.acknowledge}
        <label class="row" style="cursor: pointer; align-items: flex-start; flex-wrap: nowrap">
          <md-checkbox checked={acknowledged} onchange={(e: Event) => (acknowledged = (e.target as any).checked)}></md-checkbox>
          <span class="body-m">{d.acknowledge}</span>
        </label>
      {/if}
      <div class="actions">
        {#if d.cancel}<md-text-button onclick={() => dialogs.close(false)}>{d.cancel}</md-text-button>{/if}
        <md-filled-button disabled={(!!d.acknowledge && !acknowledged) || (!!d.permission && !settings.value.permissions[d.permission])} onclick={() => dialogs.close(true)}>{d.confirm}</md-filled-button>
      </div>
    </div>
  </div>
{/if}
