<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onForeground } from '../stores/storageAccess';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t } from '../i18n/index.svelte';
  import { PERMISSIONS } from '../settings/schema';
  import Icon from '../components/Icon.svelte';

  const ICON: Record<string, string> = {
    network: 'wifi', remoteAi: 'cloud', lanDiscovery: 'lan', sendImages: 'image', sendAudio: 'mic', sendFilenames: 'text_snippet',
    sendGps: 'location_on', internetLookup: 'travel_explore', modifyFiles: 'edit_document', deleteFiles: 'delete',
  };
  const STORED = ['index', 'faces', 'aiCache', 'log', 'settings', 'keys', 'journal'];
  const android = $derived(platform.info?.os === 'android');
  const bridge = (window as any).AllInOneMediaManagerAndroid;
  // The bridge reports whether "All files access" is on. Read again when the user returns from the system settings page.
  const readAllFiles = (): boolean | null => {
    try {
      return typeof bridge?.hasAllFilesAccess === 'function' ? !!bridge.hasAllFilesAccess() : null;
    } catch {
      return null;
    }
  };
  const readSelected = () => bridge?.hasSelectedMediaAccess?.() === true;
  let selectedOnly = $state(readSelected());
  let allFiles = $state<boolean | null>(readAllFiles());
  $effect(() => {
    if (bridge) return onForeground(() => {
      allFiles = readAllFiles();
      selectedOnly = readSelected();
    });
  });
</script>

<div class="page">
  <div class="notice info"><Icon name="shield_lock" /><span class="body-m">{t('perm.intro')}</span></div>

  <section class="card" data-tour="permissions">
    <div class="card-head"><Icon name="shield" /><h2>{t('perm.title')}</h2></div>
    {#each PERMISSIONS as p (p)}
      <div class="setting">
        <div class="s-label"><Icon name={ICON[p]} size={20} />{t(`perm.${p}.label`)}</div>
        <div class="s-control"><md-switch aria-label={t(`perm.${p}.label`)} selected={settings.value.permissions[p]} onchange={(e: Event) => settings.set(`permissions.${p}`, (e.target as any).selected)}></md-switch></div>
        <div class="s-help"><Icon name="info" /><span>{t(`perm.${p}.help`)}</span></div>
      </div>
    {/each}
  </section>

  {#if android && bridge}
    <section class="card">
      <div class="card-head"><Icon name="android" /><h2>{t('perm.android.title')}</h2></div>
      <p class="body-m">{t('perm.android.text')}</p>
      <div class="row">
        <md-filled-tonal-button onclick={() => bridge.requestMediaPermissions()}><Icon slot="icon" name="perm_media" />{t('perm.android.media')}</md-filled-tonal-button>
        <md-outlined-button onclick={() => bridge.requestAllFilesAccess()}><Icon slot="icon" name="folder_managed" />{t('perm.android.allFiles')}</md-outlined-button>
      </div>
      {#if selectedOnly}
        <p class="body-s" role="status">{t('perm.android.selected')}</p>
      {/if}
      {#if allFiles !== null}
        <p class="body-s" style="margin: 12px 0 0">
          <span class="badge" class:ok={allFiles} class:warn={!allFiles}><Icon name={allFiles ? 'check' : 'warning'} size={14} />{t(allFiles ? 'perm.android.allFilesOn' : 'perm.android.allFilesOff')}</span>
        </p>
      {/if}
    </section>
  {/if}

  <section class="card">
    <div class="card-head"><Icon name="inventory_2" /><h2>{t('perm.storedTitle')}</h2></div>
    <table class="data">
      <thead><tr><th>{t('perm.what')}</th><th>{t('perm.whereKept')}</th><th>{t('perm.leaves')}</th></tr></thead>
      <tbody>
        {#each STORED as s (s)}
          <tr><td><b>{t(`perm.stored.${s}.what`)}</b><div class="body-s muted">{t(`perm.stored.${s}.detail`)}</div></td><td>{t(`perm.stored.${s}.where`)}</td><td>{t(`perm.stored.${s}.leaves`)}</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
</div>
