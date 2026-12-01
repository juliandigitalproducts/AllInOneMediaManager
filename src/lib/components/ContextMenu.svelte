<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts" module>
  export interface MenuItem {
    label: string;
    icon: string;
    run: () => void;
  }
</script>

<script lang="ts">
  import { layers } from '../stores/layers';
  import Icon from './Icon.svelte';

  let { x, y, items, onclose }: { x: number; y: number; items: MenuItem[]; onclose: () => void } = $props();
  let el = $state<HTMLElement>();

  $effect(() => layers.push('dialog', () => onclose()));
  $effect(() => el?.querySelector<HTMLElement>('button')?.focus());

  // Keep the menu on screen.
  const left = $derived(Math.max(8, Math.min(x, (typeof innerWidth === 'number' ? innerWidth : 360) - 248)));
  const top = $derived(Math.max(8, Math.min(y, (typeof innerHeight === 'number' ? innerHeight : 640) - 8 - items.length * 48)));
</script>

<div class="menu-scrim" role="presentation" onclick={onclose} oncontextmenu={(e) => (e.preventDefault(), onclose())}></div>
<div class="context-menu" role="menu" bind:this={el} style:left="{left}px" style:top="{top}px">
  {#each items as it (it.label)}
    <button role="menuitem" class="body-l" onclick={() => (it.run(), onclose())}><Icon name={it.icon} size={20} /><span>{it.label}</span></button>
  {/each}
</div>

<style>
  .menu-scrim { position: fixed; inset: 0; z-index: 54; }
  .context-menu {
    position: fixed;
    z-index: 55;
    min-width: 200px;
    max-width: 240px;
    padding: 8px 0;
    border-radius: var(--md-sys-shape-corner-small, 8px);
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
  }
  .context-menu button {
    all: unset;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    cursor: pointer;
  }
  .context-menu button:hover,
  .context-menu button:focus-visible { background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent); }
</style>
