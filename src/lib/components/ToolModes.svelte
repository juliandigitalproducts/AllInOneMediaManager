<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import { QUALITY_PRESETS, TOOL_PRESETS, TOOL_SETTINGS, TOOL_USE_PRESETS, getPath, isVisible, type UsePreset } from '../settings/schema';
  import { DEFAULT_MODELS, WORKFLOWS } from '../services/workflows';
  import SettingsPanel from './SettingsPanel.svelte';
  import SettingField from './SettingField.svelte';
  import Icon from './Icon.svelte';
  import { radioGroupKeydown, radioTabIndex } from '../a11y/radioGroup';

  /**
   * Three ways to configure a generative tool:
   *  • simple   – four quality presets (fast → best) plus the few everyday options;
   *  • advanced – every technical value of the tool;
   *  • custom   – additionally engine internals: model ids, ComfyUI workflow, raw parameters.
   * The other tools have no engine internals: simple offers ready-made setups
   * named after their purpose (TOOL_USE_PRESETS), advanced every value.
   */
  let { tool }: { tool: string } = $props();
  const ALL_MODES = ['simple', 'advanced', 'custom'] as const;
  const MODES = $derived(TOOL_PRESETS[tool] ? ALL_MODES : ALL_MODES.slice(0, 2));
  const MODE_ICON = { simple: 'auto_awesome', advanced: 'tune', custom: 'code' } as const;
  const PRESET_ICON = { fast: 'bolt', balanced: 'balance', quality: 'high_quality', max: 'diamond' } as const;
  const defs = $derived(TOOL_SETTINGS[tool] ?? []);
  const mode = $derived.by(() => {
    const m = (settings.value.toolModes?.[tool] ?? 'simple') as (typeof ALL_MODES)[number];
    return MODES.includes(m) ? m : 'advanced';
  });
  const usePresets = $derived(TOOL_USE_PRESETS[tool]);
  const activeUse = $derived(usePresets?.find((p) => Object.entries(p.values).every(([k, v]) => vals[k] === v)));
  const presets = $derived(TOOL_PRESETS[tool]);
  const vals = $derived(settings.value.tools?.[tool] ?? {});
  const active = $derived(QUALITY_PRESETS.find((p) => Object.entries(presets?.[p] ?? {}).every(([k, v]) => vals[k] === v)));
  const engine = $derived(String(vals.engine ?? ''));
  const defaults = $derived(DEFAULT_MODELS[tool]?.[engine]);

  function setMode(m: (typeof ALL_MODES)[number]) {
    settings.value.toolModes = { ...(settings.value.toolModes ?? {}), [tool]: m };
    settings.noteManual();
    settings.save();
  }

  function applyPreset(p: (typeof QUALITY_PRESETS)[number]) {
    for (const [k, v] of Object.entries(presets[p])) settings.set(`tools.${tool}.${k}`, v);
  }

  function applyUse(p: UsePreset) {
    for (const [k, v] of Object.entries(p.values)) settings.set(`tools.${tool}.${k}`, v);
  }

  function loadWorkflow() {
    const wf = WORKFLOWS[tool];
    if (wf) settings.set(`tools.${tool}.workflow`, JSON.stringify(wf, null, 2));
  }
</script>

<div class="segmented" role="radiogroup" tabindex="-1" aria-label={t('modes.title')} style="width: 100%; margin-bottom: 12px" onkeydown={radioGroupKeydown}>
  {#each MODES as m, i (m)}
    <button role="radio" aria-checked={mode === m} tabindex={radioTabIndex(i, MODES.indexOf(mode))} class:on={mode === m} onclick={() => setMode(m)}><Icon name={MODE_ICON[m]} size={18} />{t(`modes.${m}`)}</button>
  {/each}
</div>
<p class="body-s muted" style="margin: 0 0 12px">{t(usePresets && mode === 'simple' ? 'modes.useDesc' : `modes.${mode}Desc`)}</p>

{#if mode === 'simple'}
  {#if presets}
    <div class="row between body-s muted"><span>{t('ai.profile.fastEnd')}</span><span>{t('ai.profile.qualityEnd')}</span></div>
    <div class="preset-grid" role="radiogroup" tabindex="-1" aria-label={t('modes.presets')} onkeydown={radioGroupKeydown}>
      {#each QUALITY_PRESETS as p, i (p)}
        <button class="preset rise" style:--i={i} role="radio" aria-checked={active === p} tabindex={radioTabIndex(i, active ? QUALITY_PRESETS.indexOf(active) : -1)} class:on={active === p} onclick={() => applyPreset(p)}>
          <Icon name={PRESET_ICON[p]} fill={active === p} />
          <span class="title-s">{t(`modes.preset.${p}`)}</span>
          <span class="body-s">{t(`presets.${tool}.${p}`)}</span>
        </button>
      {/each}
    </div>
    {#if !active}<p class="body-s muted"><Icon name="tune" size={16} /> {t('modes.customised')}</p>{/if}
  {:else if usePresets}
    <div class="preset-grid" role="radiogroup" tabindex="-1" aria-label={t('modes.usePresets')} onkeydown={radioGroupKeydown}>
      {#each usePresets as p, i (p.id)}
        <button class="preset rise" style:--i={i} role="radio" aria-checked={activeUse === p} tabindex={radioTabIndex(i, activeUse ? usePresets.indexOf(activeUse) : -1)} class:on={activeUse === p} onclick={() => applyUse(p)}>
          <span class="row" style="gap: 6px; align-items: center">
            <Icon name={p.icon} fill={activeUse === p} />
            {#if p.recommended}<span class="label-s badge">{t('modes.recommended')}</span>{/if}
          </span>
          <span class="title-s">{t(`presets.${tool}.${p.id}.title`)}</span>
          <span class="body-s">{t(`presets.${tool}.${p.id}.desc`)}</span>
        </button>
      {/each}
    </div>
    {#if !activeUse}<p class="body-s muted"><Icon name="tune" size={16} /> {t('modes.customisedUse')}</p>{/if}
  {/if}
  <div class="stack" style="gap: 0; margin-top: 8px">
    {#each defs.filter((d) => d.basic && isVisible(d)) as def (def.path)}<SettingField {def} />{/each}
  </div>
{:else}
  <SettingsPanel defs={defs} forceAdvanced showAdvancedToggle={false} includeCustom={mode === 'custom'} />
  {#if mode === 'custom'}
    {#if defaults}
      <div class="notice info body-s" style="margin-top: 8px">
        <Icon name="lightbulb" />
        <span>{t('modes.defaultModel', { model: defaults.model || '–', field: defaults.imageField || '–' })}</span>
      </div>
    {/if}
    {#if engine === 'comfyui' && WORKFLOWS[tool]}
      <div class="row" style="margin-top: 8px">
        <md-outlined-button onclick={loadWorkflow}><Icon slot="icon" name="account_tree" />{t('modes.loadWorkflow')}</md-outlined-button>
        {#if getPath(settings.value, `tools.${tool}.workflow`)}<md-text-button onclick={() => settings.set(`tools.${tool}.workflow`, '')}>{t('modes.useBuiltIn')}</md-text-button>{/if}
      </div>
    {/if}
    <p class="body-s muted">{t('modes.placeholders')}</p>
  {/if}
{/if}

<style>
  .preset-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
    gap: 8px;
    margin-top: 6px;
  }
  .preset {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 16px;
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface);
    transition: background-color 0.2s, transform 0.2s var(--ease-emph), box-shadow 0.2s;
  }
  .preset:hover { transform: translateY(-2px); box-shadow: var(--shadow-1); }
  .preset:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
  .preset.on {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
  }
  .preset .body-s { opacity: 0.85; }
  .badge {
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--md-sys-color-tertiary-container);
    color: var(--md-sys-color-on-tertiary-container);
  }
</style>
