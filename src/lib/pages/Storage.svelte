<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';

  interface Stats {
    totalFiles: number; totalBytes: number; byKind: Record<string, [number, number]>; byExt: Record<string, [number, number]>; byYear: Record<string, [number, number]>;
    byCategory: Record<string, number>; largest: MediaItem[]; withoutDate: number; withGps: number; analysed: number;
  }

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let s = $state<Stats | null>(null);

  async function run() {
    const id = newJob('stats');
    job = id;
    try {
      await indexSources(id, sources, { signatures: false });
      s = await api.call<Stats>('storage_stats', { roots: sources });
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }
  const sorted = (m: Record<string, [number, number]>) => Object.entries(m).sort((a, b) => b[1][1] - a[1][1]);
</script>

<ToolPage tool="storage" icon="pie_chart">
  <SourcePicker bind:sources tool="storage" />
  <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name="analytics" />{t('storage.run')}</md-filled-button>
    <InfoTip key="storageRun" />
  <JobProgress {job} />
  {#if s}
    <div class="row" style="gap: 24px">
      <div class="card filled"><div class="headline-s">{i18n.number(s.totalFiles)}</div><div class="body-s muted">{t('storage.files')}</div></div>
      <div class="card filled"><div class="headline-s">{i18n.bytes(s.totalBytes)}</div><div class="body-s muted">{t('storage.total')}</div></div>
      <div class="card filled"><div class="headline-s">{i18n.number(s.withoutDate)}</div><div class="body-s muted">{t('storage.noDate')}</div></div>
      <div class="card filled"><div class="headline-s">{i18n.number(s.withGps)}</div><div class="body-s muted">{t('storage.gps')}</div></div>
    </div>
    <div class="grid-2">
      {#each [['storage.byKind', s.byKind], ['storage.byYear', s.byYear], ['storage.byExt', s.byExt]] as [title, m] (title)}
        <section class="card">
          <h2>{t(String(title))}</h2>
          {#each sorted(m as Record<string, [number, number]>).slice(0, 12) as [k, [n, bytes]] (k)}
            <div class="stack" style="gap: 2px; margin-bottom: 8px">
              <div class="row between body-m"><span>{k}</span><span class="muted">{i18n.number(n)} · {i18n.bytes(bytes)}</span></div>
              <div class="bar"><div style="width: {(bytes / Math.max(1, s.totalBytes)) * 100}%"></div></div>
            </div>
          {/each}
        </section>
      {/each}
      <section class="card">
        <h2>{t('storage.largest')}</h2>
        {#each s.largest.slice(0, 15) as m (m.id)}
          <div class="row between body-m"><span class="ellipsis grow" title={m.path}>{m.path.split(/[\\/]/).pop()}</span><span class="muted">{i18n.bytes(m.size)}</span></div>
        {/each}
      </section>
    </div>
  {/if}
</ToolPage>
