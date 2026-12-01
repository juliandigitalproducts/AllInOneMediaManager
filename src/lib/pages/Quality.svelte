<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { removedIds } from '../services/batch';
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import MediaThumb from '../components/MediaThumb.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let hits = $state<{ media: MediaItem; reasons: string[] }[] | null>(null);
  let sel = $state<Record<number, boolean>>({});
  const o = $derived(toolValues(settings.value, 'quality'));
  const chosen = $derived((hits ?? []).filter((h) => sel[h.media.id]));

  async function run() {
    const id = newJob('quality');
    job = id;
    try {
      await indexSources(id, sources, { kinds: ['image'] });
      hits = await api.call('quality_find', { options: { roots: sources, sharpnessMax: o.sharpnessMax, darkMax: o.darkMax, brightMin: o.brightMin, minPixels: Math.round(o.minMegapixels * 1e6) } });
      sel = {};
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function trash() {
    const ok = await dialogs.ask({ icon: 'delete', title: t('dup.confirmTrashTitle', { n: chosen.length }), body: t('quality.trashBody'), confirm: t('dup.trash'), cancel: t('common.cancel') });
    if (!ok) return;
    try {
      const res = await withPermission(() => api.filesApply(chosen.map((h) => ({ op: 'trash' as const, src: h.media.path }))));
      toasts.show(t('common.doneN', { n: res.ok }) + (res.failed.length ? ` · ${t('common.failedN', { n: res.failed.length })}` : ''), res.failed.length ? 'error' : 'success', {
        label: t('common.undo'),
        run: () => api.undo(res.batch).then((u) => toasts.show(t('common.undoneN', { n: u.ok }), 'success')),
      });
      // Files that could not be moved to the trash stay in the list.
      const gone = removedIds(chosen, res.failed, (h) => h.media.path, (h) => h.media.id);
      hits = hits!.filter((h) => !gone.has(h.media.id));
    } catch (e) {
      toasts.error(e);
    }
  }
</script>

<ToolPage tool="quality" icon="blur_on">
  <SourcePicker bind:sources tool="quality" />
  <PermissionGate perms={['deleteFiles']} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name="search" />{t('quality.run')}</md-filled-button>
    <InfoTip key="qualityRun" />
    {#if chosen.length}<md-filled-tonal-button onclick={trash}><Icon slot="icon" name="delete" />{t('dup.trash')} ({chosen.length})</md-filled-tonal-button>{/if}
  </div>
  <JobProgress {job} />
  {#if hits}
    <div class="thumbs">
      {#each hits as h (h.media.id)}
        <MediaThumb path={h.media.path} kind="image" selected={!!sel[h.media.id]} onclick={() => (sel[h.media.id] = !sel[h.media.id])}>
          {#snippet corner()}{#each h.reasons as r (r)}<span class="badge warn">{t(`quality.reason.${r}`)}</span>{/each}{/snippet}
          {t('quality.sharpness')}: {i18n.number(h.media.sharpness ?? 0)}
        </MediaThumb>
      {:else}
        <div class="empty"><Icon name="verified" /><span>{t('quality.none')}</span></div>
      {/each}
    </div>
  {/if}
</ToolPage>
