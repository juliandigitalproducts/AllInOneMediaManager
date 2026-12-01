<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { getFeatureAiMeta, type FeatureAiTier } from '../services/aiTier';
  import Icon from './Icon.svelte';
  import { t } from '../i18n/index.svelte';

  let {
    tool = '',
    tier,
    compact = false,
  }: {
    tool?: string;
    tier?: FeatureAiTier;
    compact?: boolean;
  } = $props();

  // label is an i18n key (ui.aiTag.*)
  const meta = $derived(tier ? { tier, label: `ui.aiTag.${tier}`, badgeClass: `ai-tag-${tier}`, icon: tier === 'none' ? 'code' : tier === 'enhanced' ? 'auto_awesome' : 'neurology' } : getFeatureAiMeta(tool));
</script>

<span class="ai-tag {meta.badgeClass}" class:compact title={t(meta.label)}>
  {#if !compact}
    <Icon name={meta.icon} size={14} />
  {/if}
  <span class="ai-tag-text">{t(meta.label)}</span>
</span>

<style>
  .ai-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    padding: 2px 7px;
    border-radius: 999px;
    white-space: nowrap;
    letter-spacing: 0.2px;
    vertical-align: middle;
  }

  .ai-tag.compact {
    padding: 1px 5px;
    font-size: 10px;
  }

  /* (ohne KI): Neutral, subtle, clean */
  .ai-tag-none {
    background: var(--md-sys-color-surface-variant, #e7e0ec);
    color: var(--md-sys-color-on-surface-variant, #49454f);
    border: 1px solid rgba(0, 0, 0, 0.08);
  }

  /* (KI verbessert): Primary / Tertiary Container, smart highlight */
  .ai-tag-enhanced {
    background: var(--md-sys-color-secondary-container, #e8def8);
    color: var(--md-sys-color-on-secondary-container, #1d192b);
    border: 1px solid rgba(103, 80, 164, 0.15);
  }

  /* (KI erforderlich): Vibrant, distinct accent */
  .ai-tag-required {
    background: var(--md-sys-color-primary-container, #ffd8e4);
    color: var(--md-sys-color-on-primary-container, #31111d);
    border: 1px solid rgba(125, 82, 96, 0.25);
  }

  :global([data-theme='dark']) .ai-tag-none {
    background: rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.7);
    border-color: rgba(255, 255, 255, 0.12);
  }

  :global([data-theme='dark']) .ai-tag-enhanced {
    background: rgba(208, 188, 255, 0.18);
    color: #e8def8;
    border-color: rgba(208, 188, 255, 0.25);
  }

  :global([data-theme='dark']) .ai-tag-required {
    background: rgba(255, 179, 200, 0.18);
    color: #ffd8e4;
    border-color: rgba(255, 179, 200, 0.25);
  }
</style>
