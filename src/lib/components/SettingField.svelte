<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { t } from '../i18n/index.svelte';
  import { getPath, type SettingDef } from '../settings/schema';
  import Icon from './Icon.svelte';
  import type { ProviderConfig } from '../settings/schema';

  let { def }: { def: SettingDef } = $props();

  const inherited = $derived(!!def.inherits && !settings.isOverridden(def));
  const value = $derived(settings.eff(def));
  const showHelp = $derived(settings.value.general?.explanations !== false);
  const label = $derived(t(`set.${def.id}.label`));
  let listDraft = $state('');
  // Providers matching the engine chosen in the linked setting (e.g. only ComfyUI servers).
  const providers = $derived(
    def.type === 'provider'
      ? (settings.value.ai.providers as ProviderConfig[]).filter((p) => !def.engineFrom || p.kind === getPath(settings.value, def.engineFrom))
      : [],
  );
  const engine = $derived(def.engineFrom ? String(getPath(settings.value, def.engineFrom)) : '');

  function set(v: unknown) {
    if (inherited) return;
    settings.set(def.path, v);
  }

  function display(v: unknown): string {
    if (typeof v === 'boolean') return v ? t('common.on') : t('common.off');
    if (Array.isArray(v)) return v.length ? v.join(', ') : '–';
    if (def.type === 'select') return t(`opt.${v}`);
    return `${v}${def.unit ? ' ' + def.unit : ''}`;
  }

  function move(i: number, dir: number) {
    const arr = [...(value as string[])];
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set(arr);
  }
</script>

<div class="setting" class:inherited class:wide={def.type === 'list' || def.type === 'order' || def.type === 'text' || def.type === 'code'} data-setting={def.path}>
  <div class="s-label">
    <span>{label}</span>
    {#if def.inherits}
      {#if inherited}
        <button class="chip" title={t('bridge.followsGlobal')} onclick={() => nav.go('settings', def.inherits!.split('.')[0])}>
          <Icon name="public" size={16} /><span>{t('bridge.global')}: {display(getPath(settings.value, def.inherits))}</span>
        </button>
      {:else}
        <span class="chip tonal"><Icon name="tune" size={16} /><span>{t('bridge.override')}</span></span>
      {/if}
    {/if}
  </div>
  <div class="s-control">
    {#if def.inherits}
      <md-text-button
        role="button"
        tabindex="0"
        onclick={() => settings.setOverride(def, inherited)}
        onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && settings.setOverride(def, inherited)}
      >
        {inherited ? t('bridge.customize') : t('bridge.reset')}
      </md-text-button>
    {/if}
    {#if def.type === 'bool'}
      <md-switch aria-label={label} selected={!!value} disabled={inherited} onchange={(e: Event) => set((e.target as any).selected)}></md-switch>
    {:else if def.type === 'int' || def.type === 'float'}
      <md-slider
        aria-label={label}
        labeled
        min={def.min}
        max={def.max}
        step={def.step}
        value={Number(value)}
        disabled={inherited}
        onchange={(e: Event) => set(Number((e.target as any).value))}
      ></md-slider>
      <md-outlined-text-field
        style="width: 108px"
        type="number"
        aria-label={label}
        min={def.min}
        max={def.max}
        step={def.step}
        suffix-text={def.unit ?? ''}
        value={String(value)}
        disabled={inherited}
        onchange={(e: Event) => {
          const n = Number((e.target as any).value);
          if (!Number.isNaN(n)) set(Math.min(def.max ?? n, Math.max(def.min ?? n, def.type === 'int' ? Math.round(n) : n)));
        }}
      ></md-outlined-text-field>
    {:else if def.type === 'select'}
      <md-outlined-select aria-label={label} value={String(value)} disabled={inherited} onchange={(e: Event) => set((e.target as any).value)}>
        {#each def.options ?? [] as o (o.value)}
          <md-select-option value={o.value} selected={o.value === value}><div slot="headline">{t(o.label ?? `opt.${o.value}`)}</div></md-select-option>
        {/each}
      </md-outlined-select>
    {:else if def.type === 'color'}
      <input type="color" aria-label={label} value={String(value)} oninput={(e) => set((e.target as HTMLInputElement).value)} />
    {:else if def.type === 'text'}
      <md-outlined-text-field
        style="width: 100%"
        aria-label={label}
        value={String(value ?? '')}
        disabled={inherited}
        onchange={(e: Event) => set((e.target as any).value)}
      ></md-outlined-text-field>
    {:else if def.type === 'code'}
      <md-outlined-text-field
        class="code"
        type="textarea"
        rows="6"
        style="width: 100%"
        aria-label={label}
        value={String(value ?? '')}
        onchange={(e: Event) => set((e.target as any).value)}
      ></md-outlined-text-field>
    {:else if def.type === 'provider'}
      {#if providers.length}
        <md-outlined-select aria-label={label} value={String(value || providers[0].id)} onchange={(e: Event) => set((e.target as any).value)}>
          {#each providers as p (p.id)}
            <md-select-option value={p.id} selected={p.id === (value || providers[0].id)}><div slot="headline">{p.name}</div></md-select-option>
          {/each}
        </md-outlined-select>
      {:else}
        <md-filled-tonal-button onclick={() => nav.go('ai', `add-${engine}`)}><Icon slot="icon" name="add_link" />{t('gen.addProvider', { kind: t(`opt.${engine}`) })}</md-filled-tonal-button>
      {/if}
    {:else if def.type === 'list'}
      <div class="stack" style="width: 100%">
        <div class="row">
          {#each (value as string[]) ?? [] as item, i (item + i)}
            <span class="chip tonal"
              ><span>{item}</span><button aria-label={t('common.remove')} onclick={() => set((value as string[]).filter((_, k) => k !== i))}
                ><Icon name="close" size={16} /></button
              ></span
            >
          {/each}
        </div>
        <div class="row">
          <md-outlined-text-field
            class="grow"
            aria-label={label}
            placeholder={t('common.addItem')}
            value={listDraft}
            oninput={(e: Event) => (listDraft = (e.target as any).value)}
            onkeydown={(e: KeyboardEvent) => {
              if (e.key === 'Enter' && listDraft.trim()) {
                set([...((value as string[]) ?? []), listDraft.trim()]);
                listDraft = '';
              }
            }}
          ></md-outlined-text-field>
          <md-filled-tonal-icon-button
            aria-label={t('common.add')}
            role="button"
            tabindex="0"
            onclick={() => {
              if (listDraft.trim()) set([...((value as string[]) ?? []), listDraft.trim()]);
              listDraft = '';
            }}><Icon name="add" /></md-filled-tonal-icon-button
          >
        </div>
      </div>
    {:else if def.type === 'order'}
      <div class="stack" style="width: 100%">
        {#each value as string[] as rule, i (rule)}
          <div class="row" style="gap: 4px">
            <span class="badge ok">{i + 1}</span>
            <span class="grow">{t(`opt.${rule}`)}</span>
            <md-icon-button aria-label={t('common.up')} onclick={() => move(i, -1)}><Icon name="arrow_upward" /></md-icon-button>
            <md-icon-button aria-label={t('common.down')} onclick={() => move(i, 1)}><Icon name="arrow_downward" /></md-icon-button>
            <md-icon-button aria-label={t('common.remove')} onclick={() => set((value as string[]).filter((r) => r !== rule))}
              ><Icon name="close" /></md-icon-button
            >
          </div>
        {/each}
        <div class="row">
          {#each (def.options ?? []).filter((o) => !(value as string[]).includes(o.value)) as o (o.value)}
            <button class="chip" onclick={() => set([...(value as string[]), o.value])}><Icon name="add" size={16} /><span>{t(`opt.${o.value}`)}</span></button>
          {/each}
        </div>
      </div>
    {/if}
  </div>
  {#if showHelp}
    <div class="s-help"><Icon name="info" /><span>{t(`set.${def.id}.help`)}</span></div>
  {/if}
</div>
