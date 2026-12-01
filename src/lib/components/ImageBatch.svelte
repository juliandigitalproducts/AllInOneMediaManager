<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';
  import { api } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { yieldUI } from '../services/media';
  import { toCanvas } from '../services/imaging';
  import type { RunCtx } from '../services/genTools';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { review } from '../stores/review.svelte';
  import { t } from '../i18n/index.svelte';
  import SourcePicker from './SourcePicker.svelte';
  import JobProgress from './JobProgress.svelte';
  import ReviewList from './ReviewList.svelte';
  import Icon from './Icon.svelte';
  import InfoTip from './InfoTip.svelte';

  /**
   * Shared batch runner for the image tools: pick photos, process one after the
   * other with a live preview and show every result as it arrives, to keep or
   * discard (cancelling keeps everything finished so far for review).
   */
  let {
    tool,
    runIcon,
    process,
    extra,
    gate,
  }: {
    tool: string;
    runIcon: string;
    process: (path: string, img: HTMLCanvasElement, ctx: RunCtx & { job: string; onCanvas?: (c: HTMLCanvasElement) => void }) => Promise<{ blob: Blob; ext: string; suffix: string; kind: 'image' | 'video' }>;
    extra?: Snippet;
    gate?: Snippet;
  } = $props();

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  onDestroy(() => {
    // Leaving the page stops the batch; finished results stay in the review list.
    if (job) jobs.cancel(job);
  });

  async function run() {
    const id = newJob(tool);
    job = id;
    let failed = 0;
    let made = 0;
    let firstError = '';
    try {
      const r = await indexSources(id, sources, { signatures: false, recursive: settings.value.scan.recursive });
      const items = (await api.mediaList({ ids: r.ids })).filter((m) => m.kind === 'image');
      if (!items.length) toasts.show(t('gen.noImages'), 'info');
      for (const [k, m] of items.entries()) {
        await yieldUI();
        if (cancelled.has(id)) break;
        jobs.local(id, tool, k, items.length, m.path, m.path);
        try {
          const img = await toCanvas(m.path);
          const out = await process(m.path, img, {
            job: id,
            shouldStop: () => cancelled.has(id),
            // Sub-progress of the current photo (e.g. finished tiles) moves the bar smoothly.
            onStatus: (msg, f) => jobs.local(id, tool, k + Math.min(0.99, f ?? 0), items.length, msg, m.path),
            onPreview: (c) => jobs.preview(id, c),
            onCanvas: (c) => jobs.preview(id, c),
          });
          review.blob(tool, m.path, out.blob, out.ext, out.suffix, out.kind);
          made++;
        } catch (e) {
          if (cancelled.has(id)) break;
          failed++;
          firstError ||= `${m.path.split(/[\\/]/).pop()}: ${String((e as Error)?.message ?? e)}`;
        }
      }
      if (failed) toasts.show(t('gen.failed', { n: failed, error: firstError }), 'error');
      else if (made && !cancelled.has(id)) toasts.show(t(settings.value.general?.confirmResults === false ? 'gen.done' : 'review.ready', { n: made }), 'success');
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }
</script>

<SourcePicker bind:sources {tool} />
{@render gate?.()}
<div class="row">
  <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name={runIcon} />{t(`${tool}.run`)}</md-filled-button>
  <InfoTip key={`${tool}Run`} />
  {@render extra?.()}
</div>
<JobProgress {job} />

<ReviewList {tool} />
