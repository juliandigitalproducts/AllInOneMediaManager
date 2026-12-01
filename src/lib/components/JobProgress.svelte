<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { jobs } from '../stores/jobs.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { mediaUrl } from '../services/media';
  import Icon from './Icon.svelte';

  /**
   * Progress card with a live look at the work: the file currently processed,
   * intermediate results (e.g. upscaled tiles) and a time estimate.
   */
  let { job, label }: { job: string | null; label?: string } = $props();
  const p = $derived(job ? jobs.progress[job] : undefined);
  const frac = $derived(p && p.total > 0 ? Math.min(1, p.done / p.total) : undefined);

  const IMG = /\.(jpe?g|png|gif|webp|bmp|avif|heic|heif|tiff?)$/i;
  const VID = /\.(mp4|m4v|mov|mkv|webm|avi|wmv|mts|m2ts|3gp|mpe?g)$/i;
  const currentPath = $derived(p?.current ?? (p?.message && (IMG.test(p.message) || VID.test(p.message)) ? p.message : undefined));
  const fileName = $derived(currentPath?.split(/[\\/]/).pop());

  let now = $state(Date.now());
  $effect(() => {
    if (!job) return;
    now = Date.now();
    const i = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(i);
  });
  const elapsed = $derived(p?.started ? Math.max(0, (now - p.started) / 1000) : 0);
  const eta = $derived(frac && frac > 0.02 && elapsed > 3 ? (elapsed / frac) * (1 - frac) : undefined);
  const fmt = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

  /** Mirrors a live canvas into the card without moving it out of its owner. */
  function mirror(node: HTMLCanvasElement, src: HTMLCanvasElement) {
    let raf = 0;
    const draw = (s: HTMLCanvasElement) => {
      const scale = Math.min(1, 480 / Math.max(s.width, s.height));
      node.width = Math.max(1, Math.round(s.width * scale));
      node.height = Math.max(1, Math.round(s.height * scale));
      node.getContext('2d')!.drawImage(s, 0, 0, node.width, node.height);
    };
    // Large intermediate canvases are mirrored at ~8 fps to keep the UI fluid.
    let last = 0;
    const loop = (t = 0) => {
      if (t - last > 120) {
        draw(src);
        last = t;
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return {
      update(s: HTMLCanvasElement) {
        src = s;
      },
      destroy: () => cancelAnimationFrame(raf),
    };
  }
</script>

{#if job}
  <div class="card filled job" aria-live="polite">
    <div class="job-body">
      {#if p?.preview || currentPath}
        <div class="job-preview" aria-hidden="true">
          {#key currentPath}
            {#if p?.preview instanceof HTMLCanvasElement}
              <canvas use:mirror={p.preview} class="pop"></canvas>
            {:else if p?.preview}
              <img src={p.preview} alt="" class="pop" />
            {:else if currentPath && IMG.test(currentPath)}
              <img src={mediaUrl(currentPath)} alt="" class="pop" />
            {:else if currentPath}
              <video src={mediaUrl(currentPath)} muted playsinline preload="metadata" class="pop"></video>
            {/if}
          {/key}
          <span class="scan"></span>
        </div>
      {/if}
      <div class="grow stack" style="gap: 6px; min-width: 0">
        <div class="row" style="flex-wrap: nowrap">
          <md-circular-progress indeterminate style="--md-circular-progress-size: 28px; flex: none"></md-circular-progress>
          <div class="grow" style="min-width: 0">
            <div class="title-s ellipsis">{label ?? t('job.working')} – {p ? t(`phase.${p.phase}`) : t('phase.start')}</div>
            <div class="body-s muted ellipsis">{fileName ?? p?.message ?? ''}</div>
          </div>
          {#if frac !== undefined}<span class="title-m pct">{Math.round(frac * 100)} %</span>{/if}
        </div>
        <div class="bar" class:indeterminate={frac === undefined}><span style:width={frac !== undefined ? `${frac * 100}%` : undefined}></span></div>
        <div class="row between body-s muted">
          <span>{[p && p.total > 0 ? `${i18n.number(Math.floor(p.done))} / ${i18n.number(p.total)}` : '', p?.message && fileName && p.message !== currentPath ? p.message : ''].filter(Boolean).join(' · ')}</span>
          <span>{fmt(elapsed)}{#if eta !== undefined} · {t('job.eta', { time: fmt(eta) })}{/if}</span>
        </div>
      </div>
    </div>
    <div class="row end" style="margin-top: 8px">
      <md-outlined-button onclick={() => jobs.cancel(job!)}><Icon slot="icon" name="stop" />{t('common.cancel')}</md-outlined-button>
    </div>
  </div>
{/if}

<style>
  .job { animation: page-in 240ms var(--ease); }
  .job-body { display: flex; gap: 16px; align-items: center; }
  .job-preview {
    position: relative;
    flex: none;
    width: 168px;
    height: 126px;
    border-radius: 16px;
    overflow: hidden;
    background: var(--checker);
    display: grid;
    place-items: center;
  }
  .job-preview > :is(img, video, canvas) { width: 100%; height: 100%; object-fit: contain; }
  .scan {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--md-sys-color-primary) 28%, transparent) 50%, transparent 100%);
    background-size: 100% 40%;
    background-repeat: no-repeat;
    animation: scan 1.8s var(--ease) infinite;
    pointer-events: none;
  }
  @keyframes scan { from { background-position: 0 -60%; } to { background-position: 0 160%; } }
  .pct { font-variant-numeric: tabular-nums; color: var(--md-sys-color-primary); }
  .bar {
    position: relative;
    height: 8px;
    border-radius: 4px;
    overflow: hidden;
    background: var(--md-sys-color-surface-container-highest);
  }
  .bar > span {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: 4px;
    background: linear-gradient(90deg, var(--md-sys-color-primary), var(--md-sys-color-tertiary), var(--md-sys-color-primary));
    background-size: 200% 100%;
    animation: flow 2s linear infinite;
    transition: width 300ms var(--ease);
  }
  .bar.indeterminate > span { width: 35%; animation: flow 2s linear infinite, slide 1.4s var(--ease) infinite; }
  @keyframes flow { to { background-position: -200% 0; } }
  @keyframes slide { from { left: -35%; } to { left: 100%; } }
  @media (max-width: 520px) {
    .job-body { flex-direction: column; align-items: stretch; }
    .job-preview { width: 100%; height: 180px; }
  }
</style>
