<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { mediaUrl } from '../services/media';
  import Icon from './Icon.svelte';
  import type { Snippet } from 'svelte';

  let {
    path,
    kind,
    selected = false,
    onclick,
    children,
    corner,
  }: { path: string; kind: string; selected?: boolean; onclick?: () => void; children?: Snippet; corner?: Snippet } = $props();

  let el: HTMLElement;
  let visible = $state(false);
  let failed = $state(false);

  $effect(() => {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        visible = true;
        io.disconnect();
      }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="thumb"
  class:selected
  bind:this={el}
  role={onclick ? 'button' : 'img'}
  aria-pressed={onclick ? selected : undefined}
  tabindex={onclick ? 0 : undefined}
  {onclick}
  onkeydown={(e) => onclick && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onclick())}
>
  {#if visible && !failed}
    {#if kind === 'video'}
      <video src="{mediaUrl(path)}#t=1" preload="metadata" muted playsinline onerror={() => (failed = true)}></video>
    {:else}
      <img src={mediaUrl(path)} alt="" loading="lazy" decoding="async" onerror={() => (failed = true)} />
    {/if}
  {:else}
    <div class="ph"><Icon name={kind === 'video' ? 'movie' : failed ? 'broken_image' : 'image'} size={32} /></div>
  {/if}
  {#if kind === 'video'}<div class="corner"><span class="badge"><Icon name="play_arrow" size={14} /></span>{@render corner?.()}</div>
  {:else if corner}<div class="corner">{@render corner()}</div>{/if}
  {#if children}<div class="overlay">{@render children()}</div>{/if}
</div>
