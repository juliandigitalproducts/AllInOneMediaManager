<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { tour } from './tourState.svelte';
  import { t } from '../i18n/index.svelte';
  import Icon from '../components/Icon.svelte';
  import { placeBubble } from './place';

  let rect = $state<DOMRect | null>(null);
  let bubbleW = $state(360);
  let bubbleH = $state(220);
  let insetTop = $state(0);
  let insetBottom = $state(0);
  let vw = $state(typeof innerWidth === 'number' ? innerWidth : 360);
  let vh = $state(typeof innerHeight === 'number' ? innerHeight : 640);
  const step = $derived(tour.page ? tour.steps[tour.index] : null);

  // Real-time tracking: follows the highlighted element while the page scrolls,
  // resizes or re-renders, so the explanation always sits next to the live control.
  $effect(() => {
    if (!step) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step}"]`);
    if (!el) return;
    // A target taller than the screen (the home tool grid on a phone) is scrolled to its top, not its middle.
    el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.6 ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    let raf = 0;
    const loop = () => {
      const next = el.getBoundingClientRect();
      if (!rect || next.x !== rect.x || next.y !== rect.y || next.width !== rect.width || next.height !== rect.height) rect = next;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // Interacting with the highlighted control counts as "got it".
    const advance = () => setTimeout(() => tour.next(), 150);
    el.addEventListener('click', advance);
    return () => (cancelAnimationFrame(raf), el.removeEventListener('click', advance));
  });

  const pos = $derived(rect ? placeBubble(rect, { width: bubbleW, height: bubbleH }, { width: vw, height: vh, insetTop, insetBottom }) : null);

  $effect(() => {
    if (tour.page) return layers.push('dialog', () => tour.end());
  });
</script>

<!-- Esc ends the tour through the shared back stack (App). -->
<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} onkeydown={(e) => tour.page && (e.key === 'ArrowRight' ? tour.next() : e.key === 'ArrowLeft' ? tour.prev() : null)} />

<!-- Measures the safe-area insets (status bar, gesture bar) the bubble has to stay clear of. -->
<div class="tour-inset top" aria-hidden="true" bind:clientHeight={insetTop}></div>
<div class="tour-inset bottom" aria-hidden="true" bind:clientHeight={insetBottom}></div>

{#if step && rect && pos}
  <div class="tour-hole" style="left:{rect.left - 6}px; top:{rect.top - 6}px; width:{rect.width + 12}px; height:{rect.height + 12}px"></div>
  <div
    class="tour-bubble"
    role="dialog"
    aria-live="polite"
    aria-label={t('tour.title')}
    style="left:{pos.left}px; top:{pos.top}px"
    bind:offsetWidth={bubbleW}
    bind:offsetHeight={bubbleH}
  >
    <div class="row between">
      <span class="label-m" style="color: var(--md-sys-color-primary)">{t('tour.step', { n: tour.index + 1, total: tour.steps.length })}</span>
      <md-icon-button aria-label={t('tour.skip')} onclick={() => tour.end()}><Icon name="close" /></md-icon-button>
    </div>
    <h3 class="title-m">{t(`tour.${tour.page}.${step}.title`)}</h3>
    <p class="body-m" style="margin: 4px 0 12px">{t(`tour.${tour.page}.${step}.text`)}</p>
    <div class="row end">
      {#if tour.index > 0}<md-text-button onclick={() => tour.prev()}>{t('tour.back')}</md-text-button>{/if}
      <md-filled-button onclick={() => tour.next()}>
        {tour.index === tour.steps.length - 1 ? t('tour.done') : t('tour.next')}
      </md-filled-button>
    </div>
  </div>
{/if}

<style>
  .tour-hole {
    position: fixed;
    z-index: 70;
    border-radius: 16px;
    box-shadow: 0 0 0 9999px color-mix(in srgb, var(--md-sys-color-scrim) 55%, transparent);
    outline: 2px solid var(--md-sys-color-primary);
    pointer-events: none;
    transition: opacity 180ms var(--ease);
  }
  .tour-bubble {
    position: fixed;
    z-index: 71;
    width: min(360px, calc(100vw - 24px));
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface);
    border-radius: 20px;
    padding: 12px 16px 16px;
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.3);
    max-height: calc(100dvh - var(--safe-top, 0px) - var(--safe-bottom, 0px) - 24px);
    overflow-y: auto;
  }
  .tour-inset {
    position: fixed;
    left: 0;
    width: 0;
    visibility: hidden;
    pointer-events: none;
  }
  .tour-inset.top { top: 0; height: var(--safe-top, 0px); }
  .tour-inset.bottom { bottom: 0; height: var(--safe-bottom, 0px); }
</style>
