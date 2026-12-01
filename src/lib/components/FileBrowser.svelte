<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { api } from '../services/api';
  import { platform } from '../stores/platform.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';
  import StorageAccessState from './StorageAccessState.svelte';
  import { storageAccess } from '../stores/storageAccess.svelte';
  import { isPermissionError } from '../stores/storageAccess';

  let { mode, onpick, onclose, extensions }: { mode: 'folders' | 'files'; onpick: (paths: string[]) => void; onclose: () => void; extensions?: string[] } = $props();

  type Entry = Awaited<ReturnType<typeof api.fsList>>[number];
  let cwd = $state<string | null>(null);
  let entries = $state<Entry[]>([]);
  let chosen = $state<string[]>([]);
  let error = $state('');

  let denied = $state<{ path: string; error: string } | null>(null);
  const blocked = $derived(!storageAccess.granted || !!denied);

  async function open(path: string) {
    try {
      entries = await api.fsList(path, false, extensions);
      cwd = path;
      error = '';
      denied = null;
    } catch (e) {
      // V5: a missing permission is a state with a way out, not a raw error line.
      if (isPermissionError(e)) denied = { path, error: String(e) };
      else error = String(e);
    }
  }

  function retry() {
    if (denied) open(denied.path);
  }

  // Coming back from the settings with access: load what was refused.
  $effect(() => {
    if (storageAccess.granted && denied) retry();
  });

  async function up() {
    if (!cwd) return;
    const isRoot = platform.info?.roots.some((r) => r.path === cwd);
    const parent = isRoot ? null : await api.fsParent(cwd);
    if (parent) await open(parent);
    else cwd = null;
  }

  function toggle(p: string) {
    chosen = chosen.includes(p) ? chosen.filter((x) => x !== p) : [...chosen, p];
  }

  // V2: Back closes the file browser (after any dialog or menu on top of it).
  $effect(() => layers.push('browser', () => onclose()));
</script>

<div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="sheet large" role="dialog" aria-modal="true" aria-label={t('browser.title')}>
    <div class="row">
      <md-icon-button aria-label={t('common.up')} disabled={!cwd} onclick={up}><Icon name="arrow_upward" /></md-icon-button>
      <h2 class="grow ellipsis" style="font-size: 18px">{cwd ?? t('browser.locations')}</h2>
      {#if mode === 'folders' && cwd}
        <md-filled-tonal-button onclick={() => toggle(cwd!)}>
          <Icon slot="icon" name={chosen.includes(cwd) ? 'check' : 'add'} />{t('browser.thisFolder')}
        </md-filled-tonal-button>
      {/if}
    </div>
    {#if error && !blocked}<div class="notice warn"><Icon name="error" /><span>{error}</span></div>{/if}
    {#if blocked}
      <StorageAccessState error={denied?.error} onretry={retry} />
    {:else}
    <div class="list" style="min-height: 280px; max-height: 50vh; overflow: auto">
      {#if !cwd}
        {#each platform.info?.roots ?? [] as r (r.path)}
          <div class="list-item clickable" role="button" tabindex="0" onclick={() => open(r.path)} onkeydown={(e) => e.key === 'Enter' && open(r.path)}>
            <span class="lead"><Icon name={r.label === 'drive' || r.label === 'sdcard' ? 'hard_drive' : 'folder_special'} /></span>
            <div class="grow"><div class="title-s">{t(`browser.root.${r.label}`)}</div><div class="body-s muted ellipsis">{r.path}</div></div>
          </div>
        {/each}
      {:else}
        {#each entries as e (e.path)}
          <div class="list-item clickable" role="button" tabindex="0"
            onclick={() => (e.isDir ? open(e.path) : mode === 'files' && toggle(e.path))}
            onkeydown={(k) => k.key === 'Enter' && (e.isDir ? open(e.path) : mode === 'files' && toggle(e.path))}>
            {#if (mode === 'folders' && e.isDir) || (mode === 'files' && !e.isDir)}
              <md-checkbox aria-label={e.name} checked={chosen.includes(e.path)} onclick={(ev: Event) => (ev.stopPropagation(), toggle(e.path))}></md-checkbox>
            {/if}
            <Icon name={e.isDir ? 'folder' : e.kind === 'video' ? 'movie' : e.kind === 'model' ? 'neurology' : 'image'} />
            <span class="grow ellipsis">{e.name}</span>
            {#if e.isDir}<Icon name="chevron_right" />{/if}
          </div>
        {:else}
          <div class="empty"><Icon name="folder_off" /><span>{t('browser.empty')}</span></div>
        {/each}
      {/if}
    </div>
    {/if}
    <div class="actions">
      <span class="grow body-s muted">{t('browser.selected', { n: chosen.length })}</span>
      <md-text-button onclick={onclose}>{t('common.cancel')}</md-text-button>
      <md-filled-button disabled={!chosen.length} onclick={() => onpick(chosen)}>{t('common.apply')}</md-filled-button>
    </div>
  </div>
</div>
