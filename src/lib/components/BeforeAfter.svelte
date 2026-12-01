<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /** Draggable before/after comparison; the checkerboard shows transparency. */
  let { before, after, alt = '' }: { before: string; after: string; alt?: string } = $props();
  let pos = $state(50);
  let box: HTMLDivElement;

  function move(e: PointerEvent) {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return;
    const r = box.getBoundingClientRect();
    pos = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
  }
</script>

<div
  class="ba"
  bind:this={box}
  role="slider"
  tabindex="0"
  aria-label={t('compare.label')}
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={Math.round(pos)}
  onpointerdown={(e) => (box.setPointerCapture(e.pointerId), move(e))}
  onpointermove={move}
  onkeydown={(e) => (e.key === 'ArrowLeft' ? (pos = Math.max(0, pos - 5)) : e.key === 'ArrowRight' ? (pos = Math.min(100, pos + 5)) : null)}
>
  <img src={after} {alt} draggable="false" />
  <img class="before" src={before} alt="" draggable="false" style:clip-path={`inset(0 ${100 - pos}% 0 0)`} />
  <span class="handle" style:left={`${pos}%`}><span class="knob"><Icon name="compare_arrows" size={18} /></span></span>
  <span class="tag left label-m">{t('compare.before')}</span>
  <span class="tag right label-m">{t('compare.after')}</span>
</div>

<style>
  .ba {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: 16px;
    overflow: hidden;
    background: var(--checker);
    touch-action: none;
    cursor: ew-resize;
    user-select: none;
  }
  .ba:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .handle { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--md-sys-color-on-primary); box-shadow: 0 0 0 1px var(--md-sys-color-primary); transform: translateX(-1px); }
  .knob {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    box-shadow: var(--shadow-1);
  }
  .tag { position: absolute; top: 8px; padding: 2px 8px; border-radius: 8px; background: color-mix(in srgb, var(--md-sys-color-scrim) 55%, transparent); color: #fff; }
  .tag.left { left: 8px; }
  .tag.right { right: 8px; }
</style>
