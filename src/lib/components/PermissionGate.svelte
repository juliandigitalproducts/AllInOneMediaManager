<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /**
   * Shown next to an action: lists the permissions it needs and lets the user
   * switch each one on right here. Nothing is enabled without the user's tap.
   */
  let { perms }: { perms: string[] } = $props();
  const unique = $derived([...new Set(perms)]);
  const missing = $derived(unique.filter((p) => !settings.value.permissions[p]));
</script>

{#if unique.length}
  <div class="notice" class:warn={missing.length > 0} class:info={missing.length === 0} role="group" aria-label={t('perm.needed')}>
    <Icon name={missing.length ? 'shield_lock' : 'verified_user'} />
    <div class="grow stack" style="gap: 4px">
      <span class="title-s">{missing.length ? t('perm.needed') : t('perm.allGranted')}</span>
      {#each unique as p (p)}
        <label class="row body-m" style="justify-content: space-between; flex-wrap: nowrap; cursor: pointer">
          <span><b>{t(`perm.${p}.label`)}</b> – <span class="body-s">{t(`perm.${p}.help`)}</span></span>
          <md-switch aria-label={t(`perm.${p}.label`)} selected={!!settings.value.permissions[p]} onchange={(e: Event) => settings.set(`permissions.${p}`, (e.target as any).selected)}></md-switch>
        </label>
      {/each}
    </div>
  </div>
{/if}
