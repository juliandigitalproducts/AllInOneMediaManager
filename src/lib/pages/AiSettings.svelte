<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { api } from '../services/api';
  import { addDiscovered, addManual, fromPreset, manualBaseUrl, matchingPreset, pickModels, type Found } from '../services/providers';
  import { reachOf } from '../services/route';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { t } from '../i18n/index.svelte';
  import { GLOBAL, PROVIDER_PRESETS, TOOL_SETTINGS, type ProviderConfig } from '../settings/schema';
  import ModeSwitch from '../components/ModeSwitch.svelte';
  import SettingsPanel from '../components/SettingsPanel.svelte';
  import Icon from '../components/Icon.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import ModelAdvisor from '../components/ModelAdvisor.svelte';
  import PhoneModels from '../components/PhoneModels.svelte';
  import SharedModel from '../components/SharedModel.svelte';
  import { nav } from '../stores/nav.svelte';
  import { onMount } from 'svelte';

  const ai = $derived(settings.value.ai);
  const providers = $derived(ai.providers as ProviderConfig[]);
  let found = $state<Found[] | null>(null);
  let scanning = $state(false);
  let lan = $state(false);
  let models = $state<Record<string, string[]>>({});
  let keyDraft = $state<Record<string, string>>({});
  let hasKey = $state<Record<string, boolean>>({});
  let adding = $state('');
  let manual = $state({ host: '127.0.0.1', port: 11434, kind: 'ollama' as ProviderConfig['kind'], model: '', token: '' });
  let portEdited = $state(false);
  const LOCAL_PRESETS: { name: string; icon: string; port: number; kind: ProviderConfig['kind'] }[] = [
    { name: 'oMLX', icon: 'laptop_mac', port: 1060, kind: 'openai' },
    { name: 'Ollama', icon: 'dns', port: 11434, kind: 'ollama' },
    { name: 'LM Studio', icon: 'computer', port: 1234, kind: 'openai' }
  ];
  function applyPreset(pr: (typeof LOCAL_PRESETS)[number]) {
    manual.host = '127.0.0.1';
    manual.port = pr.port;
    manual.kind = pr.kind;
    portEdited = true;
    toasts.show(t('ai.presetLoaded', { name: pr.name, port: pr.port }), 'info');
  }
  let checking = $state(false);
  let testingOllama = $state(false);
  let ollamaStatus = $state<{ ok: boolean; message: string } | null>(null);
  const MANUAL_KINDS = ['ollama', 'openai', 'whispercpp', 'comfyui', 'anthropic', 'replicate', 'fal'] as const;
  const DEFAULT_PORTS: Partial<Record<ProviderConfig['kind'], number>> = { ollama: 11434, openai: 1234, whispercpp: 8081, comfyui: 8188, anthropic: 443, replicate: 443, fal: 443 };
  const manualReach = $derived(reachOf(manualBaseUrl(manual.host || '127.0.0.1', Number(manual.port) || 1, manual.kind)));

  $effect(() => {
    for (const p of providers) if (hasKey[p.id] === undefined) api.call<boolean>('key_status', { provider: p.id }).then((v) => (hasKey[p.id] = v));
  });

  async function discover() {
    scanning = true;
    try {
      found = await withPermission(() => api.call<Found[]>('ai_discover', { lan }));
    } catch (e) {
      toasts.error(e);
    }
    scanning = false;
  }

  function add(preset: string) {
    const p = fromPreset(preset);
    settings.value.ai.providers = [...providers, p];
    const isLocal = reachOf(p.baseUrl) !== 'internet';
    if (!GEN.includes(p.kind) && isLocal && !ai.localProvider) settings.value.ai.localProvider = p.id;
    if (!GEN.includes(p.kind) && !isLocal && !ai.remoteProvider) settings.value.ai.remoteProvider = p.id;
    if (p.kind === 'whispercpp' && !ai.sttProvider) settings.value.ai.sttProvider = p.id;
    settings.save();
    adding = '';
  }

  function update(p: ProviderConfig, patch: Partial<ProviderConfig>) {
    Object.assign(p, patch);
    const modelOnly = Object.keys(patch).every((k) => k === 'model' || k === 'visionModel' || k === 'sttModel');
    if (!modelOnly) settings.noteManual();
    settings.save();
  }

  function setManualKind(kind: ProviderConfig['kind']) {
    manual.kind = kind;
    if (!portEdited && DEFAULT_PORTS[kind]) manual.port = DEFAULT_PORTS[kind]!;
  }

  async function checkManual() {
    const host = manual.host.trim();
    const port = Number(manual.port);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      toasts.show(t('ai.manualInvalid'), 'error');
      return;
    }
    checking = true;
    try {
      const found = await withPermission(() => api.call<Found>('ai_probe', { host, port, kind: manual.kind, token: manual.token }));
      const already = providers.some((p) => p.baseUrl === found.baseUrl);
      const p = addManual({ host, port, kind: manual.kind, model: manual.model, token: manual.token, found });
      toasts.show(already ? t('ai.alreadyAdded') : t('ai.checkOk', { name: p.name, n: found.models.length }), 'success');
      manual.model = '';
    } catch (e) {
      toasts.error(e);
    }
    checking = false;
  }

  async function testOllama() {
    testingOllama = true;
    try {
      const res = await api.call<{ ok: boolean; message: string }>('ollama_cors_test');
      ollamaStatus = res;
      if (res.ok) {
        toasts.show(res.message, 'success');
      } else {
        toasts.show(res.message, 'error');
      }
    } catch (e) {
      ollamaStatus = { ok: false, message: String(e) };
      toasts.error(e);
    }
    testingOllama = false;
  }

  async function remove(p: ProviderConfig) {
    const ok = await dialogs.ask({ icon: 'delete', title: t('ai.removeTitle', { name: p.name }), body: t('ai.removeBody'), confirm: t('common.remove'), cancel: t('common.cancel') });
    if (!ok) return;
    await api.call('key_delete', { provider: p.id }).catch(() => {});
    settings.value.ai.providers = providers.filter((x) => x.id !== p.id);
    for (const role of ['localProvider', 'localProvider2', 'remoteProvider', 'sttProvider']) if (ai[role] === p.id) settings.value.ai[role] = '';
    settings.save();
  }

  async function saveKey(p: ProviderConfig) {
    await api.call('key_set', { provider: p.id, key: keyDraft[p.id] ?? '' });
    hasKey[p.id] = !!keyDraft[p.id];
    keyDraft[p.id] = '';
    toasts.show(t('ai.keySaved'), 'success');
  }

  async function loadModels(p: ProviderConfig) {
    try {
      await settings.flush();
      const list = await withPermission(() => api.call<string[]>('ai_models', { provider: p }));
      models[p.id] = list;
      if (!p.model && !isGen(p)) update(p, pickModels(list));
    } catch (e) {
      toasts.error(e);
    }
  }

  async function test(p: ProviderConfig) {
    try {
      await settings.flush();
      const r = await withPermission(() => api.call<{ text: string; ms: number; model: string }>('ai_test', { providerId: p.id }));
      toasts.show(t('ai.testOk', { model: r.model, ms: r.ms, reply: r.text.slice(0, 40) }), 'success');
    } catch (e) {
      toasts.error(e);
    }
  }

  const GEN = ['comfyui', 'replicate', 'fal'];
  const isGen = (p: ProviderConfig) => GEN.includes(p.kind);
  const chatProviders = $derived(providers.filter((p) => !isGen(p)));

  // Deep link from a tool ("add a ComfyUI provider"): add the preset and scroll to it.
  onMount(() => {
    if (!nav.tab.startsWith('add-')) return;
    const kind = nav.tab.slice(4);
    const existing = providers.find((p) => p.kind === kind);
    if (!existing && PROVIDER_PRESETS.some((x) => x.preset === kind)) add(kind);
    requestAnimationFrame(() => document.querySelector('[data-tour="providers"] article:last-of-type')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  });

  const ROLES = ['localProvider', 'localProvider2', 'remoteProvider', 'sttProvider'] as const;
  const usesBoth = $derived(['vision', 'reason', 'verify'].some((k) => ['local2', 'both'].includes(ai.double?.[k])));
  const local2Missing = $derived(usesBoth && (!ai.localProvider2 || ai.localProvider2 === ai.localProvider));
  const STEPS = ['extreme', 'fast', 'balanced', 'thorough'] as const;
  let showAdvanced = $state(false);
  const PROFILE_ICON = { extreme: 'bolt', fast: 'speed', balanced: 'balance', thorough: 'manage_search', manual: 'tune' } as const;
  const roleName = (id: string) => providers.find((p) => p.id === id)?.name;
</script>

<div class="page">
  <ModeSwitch />

  <section class="card" data-tour="discover">
    <div class="card-head"><Icon name="radar" /><h2>{t('ai.discoverTitle')}</h2></div>
    <p class="body-s muted" style="margin-top: 0">{t('ai.discoverHelp')}</p>
    <div class="row">
      <md-filled-tonal-button disabled={scanning} onclick={discover}><Icon slot="icon" name="radar" />{t('ai.discover')}</md-filled-tonal-button>
      <label class="row body-m"><md-switch selected={lan} onchange={(e: Event) => (lan = (e.target as any).selected)}></md-switch>{t('ai.discoverLan')}</label>
      {#if scanning}<md-circular-progress indeterminate style="--md-circular-progress-size: 28px"></md-circular-progress>{/if}
    </div>
    {#if lan}<PermissionGate perms={['network', 'lanDiscovery']} />{/if}
    {#if found}
      <div class="list" style="margin-top: 8px">
        {#each found as f (f.baseUrl)}
          <div class="list-item">
            <span class="lead"><Icon name={f.reach === 'device' ? 'computer' : 'lan'} /></span>
            <div class="grow">
              <div class="title-s">{f.name} {#if f.engine === 'mlx'}<span class="badge ok">MLX</span>{:else if f.engine === 'gguf'}<span class="badge">GGUF</span>{/if}</div>
              <div class="body-s muted ellipsis">{f.baseUrl} · {f.models.slice(0, 6).join(', ')}{f.models.length > 6 ? ' …' : ''}</div>
            </div>
            {#if providers.some((p) => p.baseUrl === f.baseUrl)}<span class="badge ok"><Icon name="check" />{t('ai.added')}</span>
            {:else}<md-filled-button onclick={() => addDiscovered(f)}><Icon slot="icon" name="add" />{t('common.add')}</md-filled-button>{/if}
          </div>
        {:else}
          <div class="body-m muted">{t('ai.foundNone')}</div>
        {/each}
      </div>
    {/if}
  </section>

  <section class="card" data-tour="manual-provider">
    <div class="card-head"><Icon name="add_link" /><h2>{t('ai.manualTitle')}</h2></div>
    <p class="body-s muted" style="margin-top: 0">{t('ai.manualHelp')}</p>

    <!-- Quick presets for local engines (no API key: the user enters their own if the server needs one) -->
    <div class="row" style="flex-wrap: wrap; gap: 8px; margin-bottom: 14px;">
      {#each LOCAL_PRESETS as pr (pr.name)}
        <md-outlined-button onclick={() => applyPreset(pr)}>
          <Icon slot="icon" name={pr.icon} />
          {t('ai.preset', { name: pr.name, port: pr.port })}
        </md-outlined-button>
      {/each}
    </div>

    <div class="grid-2">
      <md-outlined-text-field label={t('ai.host')} value={manual.host} oninput={(e: Event) => (manual.host = (e.target as HTMLInputElement).value)}></md-outlined-text-field>
      <md-outlined-text-field type="number" label={t('ai.port')} value={String(manual.port)} oninput={(e: Event) => ((portEdited = true), (manual.port = Number((e.target as HTMLInputElement).value)))}></md-outlined-text-field>
      <md-outlined-select label={t('ai.protocol')} value={manual.kind} onchange={(e: Event) => setManualKind((e.target as any).value)}>
        {#each MANUAL_KINDS as k (k)}<md-select-option value={k} selected={manual.kind === k}><div slot="headline">{t(`ai.kind.${k}`)}</div></md-select-option>{/each}
      </md-outlined-select>
      <md-outlined-text-field label={t('ai.model')} value={manual.model} oninput={(e: Event) => (manual.model = (e.target as HTMLInputElement).value)}></md-outlined-text-field>
      <md-outlined-text-field
        style="grid-column: 1 / -1"
        type="password"
        label={t('ui.aiCfg.tokenLabel')}
        value={manual.token}
        oninput={(e: Event) => (manual.token = (e.target as HTMLInputElement).value)}
      ></md-outlined-text-field>
    </div>
    <p class="body-s muted" style="margin: 8px 0 0">
      {t('ui.aiCfg.tokenHint')}
    </p>
    <div class="row" style="margin-top: 12px">
      <md-filled-tonal-button disabled={checking} onclick={checkManual}><Icon slot="icon" name="network_check" />{t('ai.checkConnection')}</md-filled-tonal-button>
      <span class="badge" class:ok={manualReach === 'device'} class:warn={manualReach === 'internet'}>{t(`flow.reach.${manualReach}`)}</span>
      {#if checking}<md-circular-progress indeterminate style="--md-circular-progress-size: 28px"></md-circular-progress>{/if}
    </div>
    {#if manualReach !== 'device'}<p class="body-s muted" style="margin: 8px 0 0">{t('ai.manualPerm')}</p>{/if}
  </section>

  <!-- CORS only matters in the browser version: the apps reach Ollama from Rust, and there is no ollama_cors_test
       command (the button used to fail with "command not found"). -->
  {#if platform.info?.os === 'web'}
  <section class="card" data-tour="ollama-cors">
    <div class="card-head"><Icon name="terminal" /><h2>{t('ui.aiCfg.corsTitle')}</h2></div>
    <p class="body-s muted" style="margin-top: 0">
      {t('ui.aiCfg.corsBody')}
    </p>
    <div style="background: var(--md-sys-color-surface-container-highest, #e6e0e9); padding: 12px 16px; border-radius: 8px; font-family: monospace; font-size: 13px; margin: 8px 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
      <code>OLLAMA_ORIGINS="*" ollama serve</code>
      <md-text-button onclick={() => (navigator.clipboard?.writeText('OLLAMA_ORIGINS="*" ollama serve'), toasts.show(t('ui.aiCfg.copied'), 'success'))}>
        <Icon slot="icon" name="content_copy" />
        {t('ui.aiCfg.copy')}
      </md-text-button>
    </div>
    <p class="body-s muted" style="margin: 0 0 12px">
      {t('ui.aiCfg.windows')} <code>$env:OLLAMA_ORIGINS="*" ; ollama serve</code>
    </p>
    <div class="row">
      <md-filled-tonal-button disabled={testingOllama} onclick={testOllama}>
        <Icon slot="icon" name="network_check" />
        {t('ui.aiCfg.test')}
      </md-filled-tonal-button>
      {#if testingOllama}
        <md-circular-progress indeterminate style="--md-circular-progress-size: 24px"></md-circular-progress>
      {/if}
      {#if ollamaStatus}
        <span class="badge" class:ok={ollamaStatus.ok} class:warn={!ollamaStatus.ok}>
          <Icon name={ollamaStatus.ok ? 'check' : 'warning'} size={14} />
          {ollamaStatus.ok ? t('ui.aiCfg.ok') : t('ui.aiCfg.blocked')}
        </span>
      {/if}
    </div>
  </section>
  {/if}

  <section class="card tertiary">
    <div class="card-head"><Icon name="memory" /><h2>{t('ai.hardwareTitle')}</h2></div>
    <p class="body-m" style="margin: 0">{t(`ai.hardware.${platform.info?.aiHint ?? 'x86_64'}`)}</p>
  </section>

  {#if platform.info && platform.info.os !== 'web'}<SharedModel />{/if}
  {#if platform.info?.os === 'android'}<PhoneModels />{/if}
  <ModelAdvisor />

  <section class="card" data-tour="providers">
    <div class="card-head">
      <Icon name="hub" /><h2>{t('ai.providers')}</h2>
      <md-outlined-select style="min-width: 260px" aria-label={t('ai.addProvider')} label={t('ai.addProvider')} value={adding} onchange={(e: Event) => { const v = (e.target as any).value; if (v) add(v); }}>
        {#each PROVIDER_PRESETS as p (p.preset)}<md-select-option value={p.preset}><div slot="headline">{p.name}</div><div slot="supporting-text">{p.local ? t('flow.reach.device') : t('ai.ownKey')}</div></md-select-option>{/each}
      </md-outlined-select>
    </div>
    <p class="body-s muted" style="margin-top: 0">{t('ai.subscriptionsHelp')}</p>
    {#each providers as p (p.id)}
      {@const r = reachOf(p.baseUrl)}
      <article class="card filled" style="margin-bottom: 12px">
        <div class="row">
          <Icon name={p.kind === 'ondevice' ? 'smartphone' : r === 'internet' ? 'cloud' : r === 'lan' ? 'lan' : 'computer'} />
          <md-outlined-text-field class="grow" label={t('ai.name')} value={p.name} onchange={(e: Event) => update(p, { name: (e.target as any).value })}></md-outlined-text-field>
          <span class="badge" class:ok={r === 'device'} class:warn={r === 'internet'}>{t(`flow.reach.${r}`)}</span>
          <md-icon-button aria-label={t('common.remove')} onclick={() => remove(p)}><Icon name="delete" /></md-icon-button>
        </div>
        {#if p.kind === 'ondevice'}
          <div class="notice info body-s" style="margin-top: 12px"><Icon name="smartphone" /><span>{t('phone.providerHint')}</span></div>
        {:else}
        <div class="grid-2" style="margin-top: 12px">
          <md-outlined-select label={t('ai.protocol')} value={p.kind} onchange={(e: Event) => update(p, { kind: (e.target as any).value })}>
            {#each ['openai', 'ollama', 'anthropic', 'whispercpp', 'comfyui', 'replicate', 'fal'] as k (k)}<md-select-option value={k} selected={p.kind === k}><div slot="headline">{t(`ai.kind.${k}`)}</div></md-select-option>{/each}
          </md-outlined-select>
          <md-outlined-text-field label={t('ai.baseUrl')} value={p.baseUrl} onchange={(e: Event) => update(p, { baseUrl: (e.target as any).value.trim() })}></md-outlined-text-field>
        </div>
        {#if p.kind !== 'ollama' && p.kind !== 'whispercpp'}
          <div class="row" style="margin-top: 12px">
            <md-outlined-text-field class="grow" type="password" autocomplete="off" label={hasKey[p.id] ? t('ui.aiCfg.keySaved') : t('ui.aiCfg.keyLabel')} value={keyDraft[p.id] ?? ''} oninput={(e: Event) => (keyDraft[p.id] = (e.target as any).value)}></md-outlined-text-field>
            <md-filled-tonal-button onclick={() => saveKey(p)}><Icon slot="icon" name="key" />{hasKey[p.id] && !keyDraft[p.id] ? t('ai.removeKey') : t('ai.saveKey')}</md-filled-tonal-button>
          </div>
          <p class="body-s muted" style="margin: 4px 0 0">{t('ui.aiCfg.keyHint')}{#if matchingPreset(p)?.needsKey && !hasKey[p.id]} <b>{t('ai.keyNeeded')}</b>{/if}</p>
        {/if}
        {/if}
        {#if isGen(p)}
          <div class="notice info body-s" style="margin-top: 12px"><Icon name="brush" />{t('gen.providerHint')}</div>
          {#if models[p.id]?.length}<p class="body-s muted">{t('gen.checkpoints')}: {models[p.id].slice(0, 12).join(', ')}{models[p.id].length > 12 ? ' …' : ''}</p>{/if}
          {#if p.kind === 'comfyui'}<div class="row" style="margin-top: 12px"><md-outlined-button onclick={() => loadModels(p)}><Icon slot="icon" name="list" />{t('ai.loadModels')}</md-outlined-button></div>{/if}
        {:else}
        <div class="grid-2" style="margin-top: 12px">
          {#each [['model', 'ai.model'], ['visionModel', 'ai.visionModel'], ['sttModel', 'ai.sttModel']].filter(([f]) => p.kind !== 'ondevice' || f !== 'sttModel') as [field, label] (field)}
            {#if models[p.id]?.length}
              <md-outlined-select label={t(label)} value={(p as any)[field]} onchange={(e: Event) => update(p, { [field]: (e.target as any).value })}>
                <md-select-option value=""><div slot="headline">–</div></md-select-option>
                {#each models[p.id] as m (m)}<md-select-option value={m} selected={(p as any)[field] === m}><div slot="headline">{m}</div></md-select-option>{/each}
              </md-outlined-select>
            {:else}
              <md-outlined-text-field label={t(label)} value={(p as any)[field]} onchange={(e: Event) => update(p, { [field]: (e.target as any).value.trim() })}></md-outlined-text-field>
            {/if}
          {/each}
          {#if p.kind !== 'ondevice'}
          <md-outlined-select label={t('ai.imageDetail')} value={p.imageDetail} onchange={(e: Event) => update(p, { imageDetail: (e.target as any).value })}>
            {#each ['low', 'auto', 'high'] as d (d)}<md-select-option value={d} selected={p.imageDetail === d}><div slot="headline">{t(`opt.${d}`)}</div></md-select-option>{/each}
          </md-outlined-select>
          <md-outlined-text-field type="number" label={t('ai.priceIn')} suffix-text="$/1M" value={String(p.priceIn)} onchange={(e: Event) => update(p, { priceIn: Number((e.target as any).value) || 0 })}></md-outlined-text-field>
          <md-outlined-text-field type="number" label={t('ai.priceOut')} suffix-text="$/1M" value={String(p.priceOut)} onchange={(e: Event) => update(p, { priceOut: Number((e.target as any).value) || 0 })}></md-outlined-text-field>
          {/if}
        </div>
        <div class="row" style="margin-top: 12px">
          <label class="row body-m" style="flex: 1 1 100%" hidden={p.kind === 'ondevice'}><md-switch selected={p.jsonMode} onchange={(e: Event) => update(p, { jsonMode: (e.target as any).selected })}></md-switch>{t('ai.jsonMode')}</label>
          <md-outlined-button onclick={() => loadModels(p)}><Icon slot="icon" name="list" />{t('ai.loadModels')}</md-outlined-button>
          <md-filled-button onclick={() => test(p)}><Icon slot="icon" name="network_check" />{t('ai.test')}</md-filled-button>
        </div>
        {/if}
      </article>
    {:else}
      <div class="empty"><Icon name="link_off" /><span>{t('ai.noProviders')}</span></div>
    {/each}
  </section>

  <section class="card" data-tour="roles">
    <div class="card-head"><Icon name="alt_route" /><h2>{t('ai.roles')}</h2></div>
    {#if settings.value.simpleMode}
      <div class="notice info body-s"><Icon name="auto_awesome" /><span>{t('simple.rolesAuto')}</span></div>
      <div class="row" style="margin-top: 12px">
        {#each ROLES as role (role)}
          <span class="badge" class:ok={!!ai[role]}>{t(`ai.role.${role}`)}: {roleName(ai[role]) ?? '–'}</span>
        {/each}
      </div>
      <p class="body-s muted">{t('simple.leave')}</p>
    {:else}
    <div class="grid-2">
      {#each ROLES as role (role)}
        <md-outlined-select label={t(`ai.role.${role}`)} value={ai[role]} onchange={(e: Event) => settings.set(`ai.${role}`, (e.target as any).value)}>
          <md-select-option value=""><div slot="headline">–</div></md-select-option>
          {#each chatProviders as p (p.id)}<md-select-option value={p.id} selected={ai[role] === p.id}><div slot="headline">{p.name}</div></md-select-option>{/each}
        </md-outlined-select>
      {/each}
    </div>
    <p class="body-s muted">{t('ai.rolesHelp')}</p>
    {/if}
  </section>

  <section class="card" data-tour="efficiency">
    <div class="card-head"><Icon name="savings" /><h2>{t('ai.efficiencyTitle')} <InfoTip key="profiles" /></h2></div>
    <div class="row between body-s muted"><span>{t('ai.profile.fastEnd')}</span><span>{t('ai.profile.qualityEnd')}</span></div>
    <div class="segmented" role="radiogroup" aria-label={t('ai.profile.title')} style="width: 100%">
      {#each STEPS as pr (pr)}
        <button role="radio" aria-checked={ai.profile === pr} class:on={ai.profile === pr} onclick={() => settings.applyProfile(pr)}>
          <Icon name={PROFILE_ICON[pr]} size={18} />{t(`ai.profile.${pr}`)}
        </button>
      {/each}
    </div>
    <p class="body-m" style="margin: 12px 0 0">
      {#if ai.profile === 'manual'}<span class="badge"><Icon name="tune" />{t('ai.profile.custom')}</span>{/if}
      {t(`ai.profile.${ai.profile}Desc`)}
    </p>
    {#if import.meta.env.VITE_WEB}
      <!-- M10: web version only – where API keys are kept. -->
      <label class="row body-m" style="margin-top: 12px"><md-switch selected={!!settings.value.ai.rememberKeysInBrowser} onchange={(e: Event) => { settings.value.ai.rememberKeysInBrowser = (e.target as any).selected; settings.save(); }}></md-switch>{t('ai.rememberKeys')}</label>
      <p class="body-s muted">{t('ai.rememberKeysHint')}</p>
    {/if}
    <label class="row body-m" style="margin-top: 12px"><md-switch selected={showAdvanced} onchange={(e: Event) => (showAdvanced = (e.target as any).selected)}></md-switch>{t('ai.profile.advanced')}</label>
    {#if showAdvanced}
      <ul class="body-s muted">
        {#each [1, 2, 3, 4, 5, 6] as n (n)}<li>{t(`ai.efficiency${n}`)}</li>{/each}
      </ul>
      <SettingsPanel showAdvancedToggle={false} defs={[...GLOBAL.filter((d) => d.section === 'ai'), ...GLOBAL.filter((d) => d.path === 'video.frames'), ...TOOL_SETTINGS.sort.filter((d) => ['tools.sort.maxTags', 'tools.sort.ocr', 'tools.sort.landmarks'].includes(d.path))]} />
    {/if}
  </section>

  <section class="card">
    <div class="card-head"><Icon name="bolt" /><h2>{t('settings.section.double')}</h2></div>
    <p class="body-m" style="margin-top: 0">{t('mode.doubleDesc')}</p>
    <div class="notice info body-s" style="margin-bottom: 12px"><Icon name="memory" /><span>{t('double.twoLocal')}</span></div>
    {#if local2Missing}<div class="notice warn body-s" style="margin-bottom: 12px"><Icon name="warning" /><span>{t('double.needLocal2')}</span></div>{/if}
    <SettingsPanel defs={GLOBAL.filter((d) => d.section === 'double')} />
  </section>
</div>
