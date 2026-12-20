<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { openDialog as dialogOpen, saveDialog as dialogSave } from '../services/dialog';
  import { api, type PlanItem, type Usage } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { blobToB64 } from '../services/blob';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import { aiPermissions } from '../services/route';
  import { mediaUrl } from '../services/media';
  import { review } from '../stores/review.svelte';
  import ReviewList from '../components/ReviewList.svelte';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import AiFlow from '../components/AiFlow.svelte';
  import MediaThumb from '../components/MediaThumb.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let prompt = $state('');
  let job = $state<string | null>(null);
  let plan = $state<{ title: string; items: PlanItem[]; usage: Usage } | null>(null);
  let music = $state<string | null>(null);
  const o = $derived(toolValues(settings.value, 'montage'));
  const total = $derived((plan?.items ?? []).reduce((a, i) => a + (i.end - i.start), 0));
  const useFfmpeg = $derived(platform.hasFfmpeg && o.renderer !== 'webview');

  async function makePlan() {
    if (!prompt.trim()) return toasts.show(t('montage.needPrompt'), 'error');
    const id = newJob('plan');
    job = id;
    try {
      const r = await indexSources(id, sources, { signatures: false });
      const items = await api.mediaList({ ids: r.ids });
      if (o.useAi && items.some((m) => !m.caption)) toasts.show(t('montage.tipAnalyse'));
      jobs.local(id, 'plan', 0, 0);
      plan = await withPermission(() =>
        api.call('ai_montage_plan', {
          options: {
            prompt,
            ids: items.map((m) => m.id),
            targetSeconds: o.targetSeconds,
            imageSeconds: o.imageSeconds,
            clipMaxSeconds: o.clipMaxSeconds,
            maxCandidates: o.maxCandidates,
            useAi: o.useAi,
            lang: settings.value.ai.language === 'auto' ? i18n.lang : settings.value.ai.language,
            chronological: o.chronological,
            ultraFast: o.ultraFast,
          },
        }),
      );
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  function move(i: number, d: number) {
    if (!plan) return;
    const j = i + d;
    if (j < 0 || j >= plan.items.length) return;
    [plan.items[i], plan.items[j]] = [plan.items[j], plan.items[i]];
  }

  async function pickMusic() {
    const f = await dialogOpen({ filters: [{ name: 'Audio', extensions: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus'] }] });
    if (f && !Array.isArray(f)) music = f;
  }

  async function render() {
    if (!plan?.items.length) return;
    const [w, h] = o.format.split('x').map(Number);
    const id = newJob('render');
    job = id;
    try {
      if (useFfmpeg) {
        const out = await dialogSave({ defaultPath: `${plan.title || 'All-in-One Media Manager'}.mp4`, filters: [{ name: 'MP4', extensions: ['mp4'] }] });
        if (!out) return;
        jobs.local(id, 'render', 0, 0, out);
        const output = await withPermission(() =>
          api.call<string>('montage_render', { job: id, items: plan!.items, options: { output: out, width: w, height: h, fps: o.fps, transition: o.transition, audio: o.audio, music, crf: o.crf } }),
        );
        if (output) review.file('montage', output, mediaUrl(output), 'video');
      } else {
        const { recordPlan } = await import('../services/recorder');
        const { blob, ext } = await recordPlan(plan.items, {
          width: w,
          height: h,
          fps: o.fps,
          transition: o.transition,
          withAudio: o.audio === 'original',
          title: plan.title,
          shouldStop: () => cancelled.has(id),
          onProgress: (d, tot) => jobs.local(id, 'record', Math.round(d), Math.round(tot)),
        });
        const dir = (sources[0] ?? platform.info?.roots[0]?.path ?? '').replace(/[\\/][^\\/]*\.[^\\/]+$/, '');
        const name = (plan.title || 'All-in-One Media Manager').replace(/[\\/:*?"<>|]/g, '_');
        review.blob('montage', `${dir}/${name}.${ext}`, blob, ext, '', 'video', async (b) =>
          withPermission(async () => api.call<string>('save_bytes', { path: `${dir}/${name}.${ext}`, b64: await blobToB64(b) })),
        );
      }
      toasts.show(t(settings.value.general?.confirmResults === false ? 'gen.done' : 'review.ready', { n: 1 }), 'success');
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }
</script>

<ToolPage tool="montage" icon="movie_edit">
  <section class="card primary" data-tour="prompt">
    <md-outlined-text-field
      type="textarea"
      rows="3"
      style="width: 100%"
      label={t('montage.prompt')}
      placeholder={t('montage.placeholder')}
      value={prompt}
      oninput={(e: Event) => (prompt = (e.target as any).value)}
    ></md-outlined-text-field>
  </section>
  <SourcePicker bind:sources tool="montage" onsamples={() => (prompt ||= t('montage.sampleBrief'))} />
  {#if o.useAi}<AiFlow stages={[{ stage: 'reason', sends: ['flow.send.prompt', 'flow.send.captions'] }]} />{/if}
  <PermissionGate perms={[...(o.useAi ? aiPermissions(settings.value.ai, [{ stage: 'reason' }]) : []), 'modifyFiles']} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={makePlan}><Icon slot="icon" name="auto_awesome" />{t('montage.plan')}</md-filled-button>
    <InfoTip key="montagePlan" />
    <span class="badge"><Icon name={useFfmpeg ? 'memory' : 'videocam'} />{useFfmpeg ? t('montage.ffmpeg') : t('montage.realtime')}</span>
  </div>
  <JobProgress {job} />

  {#if plan}
    <section class="card">
      <div class="card-head">
        <Icon name="movie" />
        <md-outlined-text-field class="grow" label={t('montage.title')} value={plan.title} oninput={(e: Event) => (plan!.title = (e.target as any).value)}></md-outlined-text-field>
        <span class="badge ok">{plan.items.length} · {i18n.duration(total)}</span>
      </div>
      {#if plan.usage.requests}<div class="notice info body-s"><Icon name="neurology" />{t('ai.usage', { req: plan.usage.requests, tin: plan.usage.tokensIn, tout: plan.usage.tokensOut, cached: plan.usage.cached })}</div>{/if}
      <div class="stack" style="margin-top: 12px">
        {#each plan.items as it, i (i + ':' + it.id)}
          <div class="row" style="flex-wrap: nowrap">
            <span class="badge ok">{i + 1}</span>
            <div style="width: 96px; flex: none"><MediaThumb path={it.path} kind={it.kind} /></div>
            <div class="grow">
              <div class="title-s ellipsis">{it.caption || it.path.split(/[\\/]/).pop()}</div>
              <div class="body-s muted">{it.kind === 'video' ? `${it.start.toFixed(1)}s → ${it.end.toFixed(1)}s` : `${(it.end - it.start).toFixed(1)}s`}</div>
            </div>
            <md-icon-button aria-label={t('common.up')} onclick={() => move(i, -1)}><Icon name="arrow_upward" /></md-icon-button>
            <md-icon-button aria-label={t('common.down')} onclick={() => move(i, 1)}><Icon name="arrow_downward" /></md-icon-button>
            <md-icon-button aria-label={t('common.remove')} onclick={() => plan!.items.splice(i, 1)}><Icon name="delete" /></md-icon-button>
          </div>
        {/each}
      </div>
      <div class="row end" style="margin-top: 12px">
        {#if o.audio === 'music' && useFfmpeg}<md-outlined-button onclick={pickMusic}><Icon slot="icon" name="music_note" />{music ? music.split(/[\\/]/).pop() : t('montage.music')}</md-outlined-button>{/if}
        <md-filled-button disabled={!!job} onclick={render}><Icon slot="icon" name="movie_creation" />{t('montage.render')}</md-filled-button>
      </div>
    </section>
  {/if}
  <ReviewList tool="montage" />
</ToolPage>
