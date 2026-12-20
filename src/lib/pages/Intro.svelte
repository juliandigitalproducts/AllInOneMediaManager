<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { api } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { loadVideo, mediaUrl, seek, thumbRgb, yieldUI } from '../services/media';
  import { blobToB64 } from '../services/blob';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';
  import ReviewList from '../components/ReviewList.svelte';
  import { review } from '../stores/review.svelte';

  interface Res { id: number; path: string; duration?: number; start: number; end: number; confidence: number; support: number; found: boolean; use?: boolean }

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let results = $state<Res[]>([]);
  let preview = $state<Res | null>(null);
  const o = $derived(toolValues(settings.value, 'intro'));
  // UltraFast: a coarser frame grid (≥ 2 s) over a shorter window – boundaries are less exact.
  const interval = $derived(o.ultraFast ? Math.max(2, o.interval * 2) : o.interval);
  const scanWindow = $derived(o.ultraFast ? Math.min(o.window, Math.max(90, o.maxIntro + 30)) : o.window);

  function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function selectAll(val: boolean) {
    results = results.map((r) => {
      if (!val) return { ...r, use: false };
      const end = r.end > r.start ? r.end : r.start + 5;
      return { ...r, end, use: true };
    });
  }

  async function detect() {
    const id = newJob('intro');
    job = id;
    try {
      const r = await indexSources(id, sources, { kinds: ['video'], signatures: false });
      const vids = (await api.mediaList({ ids: r.ids })).filter((m) => m.kind === 'video');
      let unreadable = 0;
      for (const [k, m] of vids.entries()) {
        await yieldUI();
        if (cancelled.has(id)) break;
        jobs.local(id, 'timeline', k, vids.length, m.path);
        const ok = await api.call<boolean>('intro_timeline', { id: m.id, window: scanWindow, interval });
        if (ok) continue;
        let v: HTMLVideoElement | undefined;
        try {
          v = await loadVideo(m.path);
          const frames = [];
          for (let tt = 0; tt < Math.min(scanWindow, v.duration); tt += interval) {
            await yieldUI();
            if (cancelled.has(id)) break;
            await seek(v, tt);
            frames.push({ t: tt, rgb: thumbRgb(v) });
          }
          if (cancelled.has(id)) break;
          if (!frames.length) {
            unreadable++;
            continue;
          }
          await api.call('intro_submit_frames', { id: m.id, window: scanWindow, interval, frames });
        } catch (e) {
          console.warn(m.path, e);
          unreadable++;
        } finally {
          v?.removeAttribute('src');
          v?.load();
        }
      }
      if (cancelled.has(id)) return;
      if (unreadable) toasts.error(t('dup.missing', { n: unreadable }));
      const res = await api.call<Res[]>('intro_detect', {
        options: {
          ids: vids.map((m) => m.id),
          window: scanWindow,
          interval,
          maxDistance: o.maxDistance,
          minIntro: o.minIntro,
          maxIntro: o.maxIntro,
          minSupport: o.minSupport / 100,
          mode: o.mode,
          blackLuma: o.blackLuma,
        },
      });
      results = res.map((x) => ({ ...x, use: x.found && x.end > x.start }));
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function cut() {
    const chosen = results.filter((r) => r.use && r.end > r.start);
    if (!chosen.length) return;
    const ok = await dialogs.ask({
      icon: 'gavel',
      title: t('intro.legalTitle'),
      body: t('intro.legalBody'),
      acknowledge: t('intro.legalAck'),
      confirm: t('intro.cut', { n: chosen.length }),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    const id = newJob('cut');
    job = id;
    try {
      if (platform.hasFfmpeg) {
        const out = await withPermission(() =>
          api.call<{ id: number; output?: string; error?: string }[]>('intro_cut', {
            job: id,
            items: chosen.map((c) => ({ id: c.id, start: c.start, end: c.end })),
            options: { mode: o.cutMode, suffix: o.suffix, outputDir: null, crf: o.crf, rightsConfirmed: true },
          }),
        );
        for (const x of out) {
          if (x.output) {
            review.file('intro', x.output, mediaUrl(x.output), 'video');
            const a = document.createElement('a');
            a.href = mediaUrl(x.output);
            a.download = x.output.split(/[\\/]/).pop() ?? 'video.mp4';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          }
        }
        const failed = out.filter((x) => x.error);
        toasts.show(t('common.doneN', { n: out.length - failed.length }) + (failed.length ? ` · ${failed[0].error}` : ''), failed.length ? 'error' : 'success');
      } else {
        // Real-time fallback (web / mobile / no ffmpeg): plays the parts before and
        // after the intro and records them into one new video.
        const { recordPlan, recordTrim } = await import('../services/recorder');
        for (const [k, c] of chosen.entries()) {
          await yieldUI();
          if (cancelled.has(id)) return;
          const onProgress = (d: number, tot: number) => jobs.local(id, 'record', k * 100 + Math.round((d / tot) * 100), chosen.length * 100, c.path);
          let rec: { blob: Blob; ext: string };
          if (c.start > 0.1) {
            const v = await loadVideo(c.path);
            const [w, h, dur] = [v.videoWidth || 1280, v.videoHeight || 720, c.duration ?? v.duration];
            v.removeAttribute('src');
            v.load();
            const part = (start: number, end: number) => ({ id: c.id, path: c.path, kind: 'video', start, end, caption: '' });
            rec = await recordPlan([part(0, c.start), part(c.end, dur)], { width: w - (w % 2), height: h - (h % 2), fps: 30, transition: 0, withAudio: true, shouldStop: () => cancelled.has(id), onProgress });
          } else rec = await recordTrim(c.path, c.end, undefined, () => cancelled.has(id), onProgress);
          const { blob, ext } = rec;
          const stem = c.path.replace(/\.[^.\\/]+$/, '');
          const filename = `${stem.split(/[\\/]/).pop() ?? 'video'}${o.suffix}.${ext}`;
          downloadBlob(blob, filename);
          review.blob('intro', c.path, blob, ext, o.suffix, 'video', async (b) => withPermission(async () => api.call<string>('save_bytes', { path: `${stem}${o.suffix}.${ext}`, b64: await blobToB64(b) })));
        }
        toasts.show(t('common.doneN', { n: chosen.length }), 'success');
      }
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  $effect(() => {
    if (preview) return layers.push('dialog', () => (preview = null));
  });
</script>

<ToolPage tool="intro" icon="content_cut">
  {#snippet intro()}
    <div class="notice warn body-m" style="margin-top: 12px" data-tour="legal"><Icon name="gavel" /><span>{t('intro.legalShort')}</span></div>
  {/snippet}
  <SourcePicker bind:sources tool="intro" />
  <PermissionGate perms={['modifyFiles']} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={detect}><Icon slot="icon" name="manage_search" />{t('intro.detect')}</md-filled-button>
    <InfoTip key="introDetect" />
    {#if results.some((r) => r.use)}<md-filled-tonal-button disabled={!!job} onclick={cut}><Icon slot="icon" name="content_cut" />{t('intro.cut', { n: results.filter((r) => r.use).length })}</md-filled-tonal-button>{/if}
    {#if !platform.hasFfmpeg}<span class="badge"><Icon name="info" />{t('intro.realtimeHint')}</span>{/if}
  </div>
  <JobProgress {job} />

  {#if results.length}
    <section class="card">
      <div class="row between" style="margin-bottom: 12px; align-items: center">
        <span class="body-m muted">{results.length} {t('common.file')}</span>
        <div class="row" style="gap: 8px">
          <md-outlined-button onclick={() => selectAll(true)}>
            <Icon slot="icon" name="select_all" />{t('common.selectAll')}
          </md-outlined-button>
          <md-outlined-button onclick={() => selectAll(false)}>
            <Icon slot="icon" name="deselect" />{t('common.deselectAll')}
          </md-outlined-button>
        </div>
      </div>
      <table class="data">
        <thead>
          <tr>
            <th>
              <md-checkbox
                aria-label={t('common.selectAll')}
                checked={results.length > 0 && results.every((r) => r.use)}
                indeterminate={results.some((r) => r.use) && !results.every((r) => r.use)}
                onchange={(e: Event) => selectAll((e.target as any).checked)}
              ></md-checkbox>
            </th>
            <th>{t('common.file')}</th>
            <th>{t('intro.start')}</th>
            <th>{t('intro.end')}</th>
            <th>{t('intro.confidence')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each results as r (r.id)}
            <tr>
              <td><md-checkbox aria-label={t('intro.include')} checked={r.use} onchange={(e: Event) => (r.use = (e.target as any).checked)}></md-checkbox></td>
              <td class="ellipsis" style="max-width: 260px" title={r.path}>{r.path.split(/[\\/]/).pop()}</td>
              <td><md-outlined-text-field type="number" step="0.1" style="width: 96px" suffix-text="s" value={String(r.start.toFixed(1))} onchange={(e: Event) => (r.start = Number((e.target as any).value))}></md-outlined-text-field></td>
              <td><md-outlined-text-field type="number" step="0.1" style="width: 96px" suffix-text="s" value={String(r.end.toFixed(1))} onchange={(e: Event) => ((r.end = Number((e.target as any).value)), (r.use = r.end > r.start))}></md-outlined-text-field></td>
              <td>{r.found ? `${i18n.number(r.confidence * 100)} %` : t('intro.notFound')}</td>
              <td><md-icon-button aria-label={t('intro.preview')} onclick={() => (preview = r)}><Icon name="play_circle" /></md-icon-button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}
  <ReviewList tool="intro" />
</ToolPage>

{#if preview}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && (preview = null)}>
    <div class="sheet large" role="dialog" aria-modal="true" aria-label={t('intro.preview')}>
      <h2 class="ellipsis">{preview.path.split(/[\\/]/).pop()}</h2>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video src="{mediaUrl(preview.path)}#t={Math.max(0, preview.end - 2)}" controls autoplay style="width: 100%; border-radius: 12px; background: #000"></video>
      <p class="body-s muted">{t('intro.previewHint', { end: preview.end.toFixed(1) })}</p>
      <div class="actions"><md-filled-button onclick={() => (preview = null)}>{t('common.close')}</md-filled-button></div>
    </div>
  </div>
{/if}
