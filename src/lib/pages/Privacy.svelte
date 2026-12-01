<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { mediaUrl } from '../services/media';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let items = $state<MediaItem[] | null>(null);
  let onlyGps = $state(true);
  let selected = $state<Set<number>>(new Set());
  let detailItem = $state<MediaItem | null>(null);

  const o = $derived(toolValues(settings.value, 'privacy'));
  const shown = $derived((items ?? []).filter((m) => m.kind === 'image' && (!onlyGps || m.gpsLat != null)));
  const allSelected = $derived(shown.length > 0 && shown.every((m) => selected.has(m.id)));
  const someSelected = $derived(shown.some((m) => selected.has(m.id)) && !allSelected);

  function toggleSelectAll(enable?: boolean) {
    const next = enable ?? !allSelected;
    if (next) {
      selected = new Set(shown.map((m) => m.id));
    } else {
      selected = new Set();
    }
  }

  function toggleItem(id: number, val: boolean) {
    const s = new Set(selected);
    if (val) s.add(id);
    else s.delete(id);
    selected = s;
  }

  async function load() {
    const id = newJob('meta');
    job = id;
    try {
      const r = await indexSources(id, sources, { kinds: ['image'], signatures: false });
      items = await api.mediaList({ ids: r.ids });
      selected = new Set((items ?? []).filter((m) => m.kind === 'image' && (!onlyGps || m.gpsLat != null)).map((m) => m.id));
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function strip() {
    const idsToStrip = Array.from(selected);
    if (!idsToStrip.length) {
      toasts.show(t('privacy.noneSelected'), 'info');
      return;
    }
    if (!o.asCopy) {
      const ok = await dialogs.ask({
        icon: 'warning',
        title: t('privacy.confirmOverwriteTitle', { n: idsToStrip.length }),
        body: t('privacy.confirmOverwriteBody'),
        confirm: t('common.apply'),
        cancel: t('common.cancel'),
      });
      if (!ok) return;
    }
    try {
      const res = await withPermission(() =>
        api.call<{ ok: boolean; savedBytes: number; error?: string }[]>('privacy_strip', {
          options: { ids: idsToStrip, keepIcc: o.keepIcc, gpsOnly: onlyGps, asCopy: o.asCopy },
        }),
      );
      const ok = res.filter((r) => r.ok);
      toasts.show(t('privacy.done', { n: ok.length, size: i18n.bytes(ok.reduce((a, r) => a + r.savedBytes, 0)) }) + (ok.length < res.length ? ` · ${res.find((r) => !r.ok)?.error}` : ''), ok.length < res.length ? 'error' : 'success');
      await load();
    } catch (e) {
      toasts.error(e);
    }
  }

  $effect(() => {
    if (detailItem) return layers.push('dialog', () => (detailItem = null));
  });
</script>

<ToolPage tool="privacy" icon="location_off">
  <SourcePicker bind:sources tool="privacy" />
  <PermissionGate perms={['modifyFiles']} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={load}><Icon slot="icon" name="manage_search" />{t('privacy.scan')}</md-filled-button>
    <InfoTip key="privacyRun" />
    {#if shown.length}
      <md-filled-tonal-button disabled={!selected.size} onclick={strip}>
        <Icon slot="icon" name="cleaning_services" />{t('privacy.strip', { n: selected.size })}
      </md-filled-tonal-button>
    {/if}
    <label class="row body-m"><md-switch selected={onlyGps} onchange={(e: Event) => (onlyGps = (e.target as any).selected)}></md-switch>{t('privacy.onlyGps')}</label>
  </div>
  <JobProgress {job} />

  {#if items}
    <section class="card">
      <div class="row between" style="margin-bottom: 12px; align-items: center">
        <span class="body-m muted">{shown.length} {t('common.file')} ({t('browser.selected', { n: selected.size })})</span>
        <div class="row" style="gap: 8px">
          <md-outlined-button onclick={() => toggleSelectAll(true)}>
            <Icon slot="icon" name="select_all" />{t('common.selectAll')}
          </md-outlined-button>
          <md-outlined-button onclick={() => toggleSelectAll(false)}>
            <Icon slot="icon" name="deselect" />{t('common.deselectAll')}
          </md-outlined-button>
        </div>
      </div>

      <div style="overflow-x: auto">
        <table class="data">
          <thead>
            <tr>
              <th style="width: 48px">
                <md-checkbox
                  aria-label={t('common.selectAll')}
                  checked={allSelected}
                  indeterminate={someSelected}
                  onchange={(e: Event) => toggleSelectAll((e.target as any).checked)}
                ></md-checkbox>
              </th>
              <th>{t('common.file')}</th>
              <th>{t('common.dimensions')}</th>
              <th>{t('privacy.camera')}</th>
              <th>{t('privacy.lens')}</th>
              <th>{t('privacy.date')}</th>
              <th>GPS</th>
              <th>{t('privacy.software')}</th>
              <th>{t('privacy.copyright')}</th>
              <th style="width: 48px"></th>
            </tr>
          </thead>
          <tbody>
            {#each shown.slice(0, 500) as m (m.id)}
              <tr class="row-clickable" onclick={() => (detailItem = m)}>
                <td onclick={(e) => e.stopPropagation()}>
                  <md-checkbox
                    aria-label="Select"
                    checked={selected.has(m.id)}
                    onchange={(e: Event) => toggleItem(m.id, (e.target as any).checked)}
                  ></md-checkbox>
                </td>
                <td class="ellipsis" style="max-width: 200px" title={m.path}>{m.path.split(/[\\/]/).pop()}</td>
                <td>{m.width && m.height ? `${m.width} × ${m.height}` : '–'}</td>
                <td class="ellipsis" style="max-width: 140px" title={m.camera ?? ''}>{m.camera ?? '–'}</td>
                <td class="ellipsis" style="max-width: 140px" title={m.lens ?? ''}>{m.lens ?? '–'}</td>
                <td>{i18n.takenDate(m.takenAt)}</td>
                <td class="ellipsis" style="max-width: 130px" title={m.gpsLat != null ? `${m.gpsLat.toFixed(4)}, ${m.gpsLon?.toFixed(4)}` : ''}>
                  {m.gpsLat != null ? `${m.gpsLat.toFixed(4)}, ${m.gpsLon?.toFixed(4)}` : '–'}
                </td>
                <td class="ellipsis" style="max-width: 140px" title={[m.software, m.creator].filter(Boolean).join(' / ')}>
                  {[m.software, m.creator].filter(Boolean).join(' / ') || '–'}
                </td>
                <td class="ellipsis" style="max-width: 120px" title={m.copyright ?? ''}>{m.copyright ?? '–'}</td>
                <td onclick={(e) => e.stopPropagation()}>
                  <md-icon-button aria-label={t('privacy.inspect')} onclick={() => (detailItem = m)}>
                    <Icon name="info" />
                  </md-icon-button>
                </td>
              </tr>
            {:else}
              <tr><td colspan="10" class="muted">{t('privacy.none')}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</ToolPage>

{#if detailItem}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && (detailItem = null)}>
    <div class="sheet large rise" role="dialog" aria-modal="true" aria-label={t('privacy.details')}>
      <div class="row between" style="align-items: center; margin-bottom: 8px">
        <h2 class="title-l ellipsis" style="margin: 0">{detailItem.path.split(/[\\/]/).pop()}</h2>
        <md-icon-button aria-label={t('common.close')} onclick={() => (detailItem = null)}>
          <Icon name="close" />
        </md-icon-button>
      </div>

      <div class="detail-grid">
        <div class="detail-preview">
          <img src={mediaUrl(detailItem.path)} alt={detailItem.path} style="max-width: 100%; max-height: 280px; object-fit: contain; border-radius: 12px; background: var(--checker)" />
        </div>
        <div class="detail-table-wrap">
          <table class="data">
            <tbody>
              <tr><th>{t('common.file')}</th><td class="mono" style="word-break: break-all">{detailItem.path}</td></tr>
              <tr><th>{t('privacy.date')}</th><td>{i18n.takenDate(detailItem.takenAt)}</td></tr>
              <tr><th>{t('common.dimensions')}</th><td>{detailItem.width && detailItem.height ? `${detailItem.width} × ${detailItem.height} px` : '–'}</td></tr>
              <tr><th>{t('library.size')}</th><td>{i18n.bytes(detailItem.size)}</td></tr>
              <tr><th>{t('privacy.camera')}</th><td>{detailItem.camera ?? '–'}</td></tr>
              <tr><th>{t('privacy.lens')}</th><td>{detailItem.lens ?? '–'}</td></tr>
              <tr><th>GPS</th><td>{detailItem.gpsLat != null ? `${detailItem.gpsLat.toFixed(6)}, ${detailItem.gpsLon?.toFixed(6)}` : '–'}</td></tr>
              {#if detailItem.place}<tr><th>{t('library.place')}</th><td>{detailItem.place}</td></tr>{/if}
              <tr><th>{t('privacy.software')}</th><td>{detailItem.software ?? '–'}</td></tr>
              <tr><th>{t('privacy.creator')}</th><td>{detailItem.creator ?? '–'}</td></tr>
              <tr><th>{t('privacy.copyright')}</th><td>{detailItem.copyright ?? '–'}</td></tr>
              {#if detailItem.iso}<tr><th>ISO</th><td>{detailItem.iso}</td></tr>{/if}
              {#if detailItem.fNumber}<tr><th>{t('privacy.aperture')}</th><td>f/{detailItem.fNumber}</td></tr>{/if}
              {#if detailItem.exposureTime}<tr><th>{t('privacy.exposure')}</th><td>{detailItem.exposureTime}</td></tr>{/if}
              {#if detailItem.focalLength}<tr><th>{t('privacy.focalLength')}</th><td>{detailItem.focalLength} mm</td></tr>{/if}
            </tbody>
          </table>
        </div>
      </div>

      <div class="actions" style="margin-top: 16px">
        <md-filled-button onclick={() => (detailItem = null)}>{t('common.close')}</md-filled-button>
      </div>
    </div>
  </div>
{/if}

<style>
  .row-clickable { cursor: pointer; transition: background-color 0.15s; }
  .row-clickable:hover { background-color: var(--md-sys-color-surface-container-high); }
  .detail-grid { display: grid; grid-template-columns: minmax(200px, 280px) 1fr; gap: 16px; align-items: start; }
  .detail-preview { display: flex; justify-content: center; align-items: center; background: var(--checker); border-radius: 12px; padding: 8px; }
  .detail-table-wrap { overflow-y: auto; max-height: 50vh; }
  @media (max-width: 680px) {
    .detail-grid { grid-template-columns: 1fr; }
  }
</style>