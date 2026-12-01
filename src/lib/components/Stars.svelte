<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { t, i18n } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /** Material five-star rating (read-only) with half stars. */
  let { value, label, icon }: { value: number; label: string; icon: string } = $props();
  const kinds = $derived([1, 2, 3, 4, 5].map((i) => (value >= i ? 'full' : value >= i - 0.5 ? 'half' : 'empty')));
</script>

<span class="stars" role="img" aria-label={t('advisor.starsAria', { label, n: i18n.number(value, 1) })} title={`${label}: ${value} / 5`}>
  <Icon name={icon} size={16} />
  <span class="label-s s-label">{label}</span>
  <span class="row-stars" aria-hidden="true">
    {#each kinds as k, i (i)}<span class="s" class:off={k === 'empty'} style:--i={i}><Icon name={k === 'half' ? 'star_half' : 'star'} size={16} fill={k !== 'empty'} /></span>{/each}
  </span>
</span>

<style>
  .stars { display: inline-flex; align-items: center; gap: 4px; color: var(--md-sys-color-on-surface-variant); }
  .s-label { min-width: 72px; }
  .row-stars { display: inline-flex; color: var(--md-sys-color-primary); }
  .s { display: inline-flex; animation: pop 360ms var(--ease-emph) both; animation-delay: calc(var(--i) * 40ms); }
  .s.off { color: var(--md-sys-color-outline-variant); }
</style>
