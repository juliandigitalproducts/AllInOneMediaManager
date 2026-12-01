<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { openDialog } from '../services/dialog';
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';
  import InfoTip from './InfoTip.svelte';
  import FileBrowser from './FileBrowser.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { api } from '../services/api';
  import { loadSamples, SAMPLE_FOLDER } from '../services/samples';

  /** Sources are shared across tools: pick once, use everywhere. */
  let { sources = $bindable(), tool, onsamples }: { sources: string[]; tool?: string; onsamples?: () => void } = $props();
  let loadingSamples = $state(false);

  /** Adds the example files that fit this tool (see services/samples.ts) as a source. */
  async function useSamples() {
    loadingSamples = true;
    try {
      const r = await loadSamples(tool);
      const others = allSources.filter((s) => s.includes(SAMPLE_FOLDER));
      allSources = allSources.filter((s) => !others.includes(s));
      sources = sources.filter((s) => !others.includes(s));
      add([r.path]);
      toasts.show(t('sources.samplesLoaded', { n: r.count }), 'info');
      onsamples?.();
    } catch (e) {
      toasts.show(t('sources.samplesFailed', { error: String((e as Error)?.message ?? e) }), 'error');
    } finally {
      loadingSamples = false;
    }
  }
  let allSources = $state<string[]>([...sources]);
  let browser = $state<'folders' | 'files' | null>(null);
  let dragging = $state(false);

  const EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'avif', 'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'mts', 'm2ts', '3gp', 'mpg', 'mpeg'];

  $effect(() => {
    for (const s of sources) {
      if (!allSources.includes(s)) allSources.push(s);
    }
  });

  function add(paths: string[]) {
    allSources = [...new Set([...allSources, ...paths])];
    sources = [...new Set([...sources, ...paths])];
    settings.set('lastSources', sources);
  }

  function remove(p: string) {
    sources = sources.filter((s) => s !== p);
    allSources = allSources.filter((s) => s !== p);
    settings.set('lastSources', sources);
    api.revokePath(p).catch(() => {});
  }

  function toggle(s: string) {
    if (sources.includes(s)) {
      sources = sources.filter((x) => x !== s);
    } else {
      sources = [...sources, s];
    }
    settings.set('lastSources', sources);
  }

  function toggleAll() {
    if (sources.length === allSources.length) {
      sources = [];
    } else {
      sources = [...allSources];
    }
    settings.set('lastSources', sources);
  }

  function clearAll() {
    for (const s of allSources) {
      api.revokePath(s).catch(() => {});
    }
    sources = [];
    allSources = [];
    settings.set('lastSources', []);
  }

  /** Opens the folder picker (used by empty states such as "Choose folder"). */
  export function pickFolders() {
    return pick('folders');
  }

  async function pick(kind: 'folders' | 'files') {
    if (platform.mobile && platform.info?.os !== 'web') {
      browser = kind;
      return;
    }
    try {
      const r = await openDialog(
        kind === 'folders'
          ? { directory: true, multiple: true, title: t('sources.pickFolders') }
          : { multiple: true, title: t('sources.pickFiles'), filters: [{ name: t('sources.media'), extensions: EXT }] },
      );
      if (r) add(Array.isArray(r) ? r : [r]);
    } catch (e) {
      toasts.show((e as Error)?.message ?? String(e), 'error');
    }
  }

  $effect(() => {
    if (platform.mobile && platform.info?.os !== 'web') return;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        if (e.payload.type === 'over' || e.payload.type === 'enter') dragging = true;
        else if (e.payload.type === 'drop') {
          dragging = false;
          add(e.payload.paths);
        } else dragging = false;
      })
      .then((u) => (unlisten = u))
      .catch(() => {});
    return () => unlisten?.();
  });

  const isFile = (p: string) => {
    const clean = p.replace(/~[a-f0-9]{6}/gi, '');
    const last = clean.split(/[\\/]/).filter(Boolean).pop() ?? '';
    const ext = last.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    return !!ext && (EXT.includes(ext) || ext.length <= 5);
  };

  const short = (p: string) => {
    if (!p) return '';
    const clean = p.replace(/~[a-f0-9]{6}/gi, '');
    const parts = clean.split(/[\\/]/).filter(Boolean);
    if (!parts.length) return clean;
    const last = parts[parts.length - 1];
    if (isFile(p)) return last;
    return parts.slice(-2).join('/') || last;
  };
</script>

<div class="card outlined" data-tour="sources" style:border-style={dragging ? 'dashed' : undefined} style:border-color={dragging ? 'var(--md-sys-color-primary)' : undefined}>
  <div class="card-head">
    <Icon name="perm_media" />
    <h2>{t('sources.title')} <InfoTip key="sources" /></h2>
    {#if allSources.length}
      <md-text-button onclick={toggleAll}>
        <Icon slot="icon" name={sources.length === allSources.length ? 'deselect' : 'select_all'} />
        {sources.length === allSources.length ? t('common.deselectAll') : t('common.selectAll')}
      </md-text-button>
      <md-text-button onclick={clearAll}>{t('sources.clear')}</md-text-button>
    {/if}
  </div>
  <div class="row" style="margin-bottom: 12px">
    {#each allSources as s (s)}
      <span
        role="button"
        tabindex="0"
        class="chip"
        class:tonal={sources.includes(s)}
        style:cursor="pointer"
        style:opacity={sources.includes(s) ? 1 : 0.6}
        onclick={() => toggle(s)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle(s);
          }
        }}
        title={s}
      >
        <Icon name={sources.includes(s) ? (isFile(s) ? 'photo' : 'folder') : 'check_box_outline_blank'} size={16} />
        <span>{short(s)}</span>
        <button
          aria-label={t('common.remove')}
          onclick={(e) => {
            e.stopPropagation();
            remove(s);
          }}
        >
          <Icon name="close" size={16} />
        </button>
      </span>
    {:else}
      <span class="body-m muted">{platform.mobile ? t('sources.emptyMobile') : t('sources.empty')}</span>
    {/each}
  </div>
  <div class="row">
    <md-filled-tonal-button onclick={() => pick('folders')}><Icon slot="icon" name="create_new_folder" />{t('sources.addFolders')}</md-filled-tonal-button>
    <md-outlined-button onclick={() => pick('files')}><Icon slot="icon" name="add_photo_alternate" />{t('sources.addFiles')}</md-outlined-button>
    {#if !platform.mobile && platform.info?.os !== 'web'}
      <md-text-button onclick={() => (browser = 'folders')}><Icon slot="icon" name="folder_open" />{t('sources.browse')}</md-text-button>
    {/if}
    <md-text-button data-samples disabled={loadingSamples} onclick={useSamples} title={t('sources.samplesHint')}>
      <Icon slot="icon" name={loadingSamples ? 'hourglass_top' : 'science'} />{t('sources.samples')}
    </md-text-button>
  </div>
</div>

{#if browser}
  <FileBrowser mode={browser} onclose={() => (browser = null)} onpick={(p) => ((browser = null), add(p))} />
{/if}
