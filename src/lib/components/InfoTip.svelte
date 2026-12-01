<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { t } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';

  /** Small "i" next to a control; tap/click toggles a plain-language explanation. */
  let { key }: { key: string } = $props();
  let open = $state(false);
</script>

<span class="infotip">
  <button class="info-btn" aria-expanded={open} aria-label={t('common.info')} onclick={(e) => (e.stopPropagation(), (open = !open))}>
    <Icon name="info" size={18} />
  </button>
  {#if open}
    <span class="info-pop body-s" role="note">{t(`info.${key}`)}</span>
  {/if}
</span>

<style>
  .infotip { position: relative; display: inline-flex; vertical-align: middle; }
  .info-btn {
    all: unset;
    cursor: pointer;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: var(--md-sys-color-primary);
  }
  .info-btn:hover { background: color-mix(in srgb, var(--md-sys-color-primary) 12%, transparent); }
  .info-btn:focus-visible { outline: 2px solid var(--md-sys-color-primary); }
  .info-pop {
    position: absolute;
    z-index: 40;
    top: 30px;
    inset-inline-start: -8px;
    width: min(340px, 80vw);
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--md-sys-color-inverse-surface);
    color: var(--md-sys-color-inverse-on-surface);
    box-shadow: 0 4px 14px rgb(0 0 0 / 0.25);
    white-space: normal;
    font-weight: 400;
  }
</style>
