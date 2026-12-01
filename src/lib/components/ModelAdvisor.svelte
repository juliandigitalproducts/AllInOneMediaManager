<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { CATALOG, fit, recommend, stars, type CatalogModel, type Purpose } from '../services/modelCatalog';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { withPermission } from '../stores/dialog.svelte';
  import { t } from '../i18n/index.svelte';
  import type { ProviderConfig } from '../settings/schema';
  import Icon from './Icon.svelte';
  import InfoTip from './InfoTip.svelte';
  import JobProgress from './JobProgress.svelte';
  import Stars from './Stars.svelte';

  /** Recommends local models for this device (or a planned AI server) and installs them via Ollama. */
  const detected = $derived(platform.info?.memoryGb ?? ((navigator as any).deviceMemory as number | undefined) ?? 8);
  let ram = $state(0);
  const ramGb = $derived(ram || Math.round(detected));
  const apple = $derived(platform.info?.aiHint === 'apple-silicon');
  const ollama = $derived((settings.value.ai.providers as ProviderConfig[]).find((p) => p.kind === 'ollama'));
  let installed = $state<string[]>([]);
  let job = $state<string | null>(null);
  let showAll = $state(false);
  const PURPOSES: { p: Purpose; icon: string; field: 'visionModel' | 'model' | 'sttModel' }[] = [
    { p: 'vision', icon: 'image_search', field: 'visionModel' },
    { p: 'text', icon: 'psychology', field: 'model' },
    { p: 'stt', icon: 'graphic_eq', field: 'sttModel' },
  ];

  async function refresh() {
    if (!ollama) return;
    try {
      installed = await api.call<string[]>('ai_models', { provider: ollama });
    } catch {
      installed = [];
    }
  }
  onMount(refresh);

  const isInstalled = (m: CatalogModel) => !!m.ollama && installed.some((x) => x === m.ollama || x === `${m.ollama}:latest`);

  async function install(m: CatalogModel) {
    if (!ollama) return;
    const id = newJob('pull');
    job = id;
    try {
      await settings.flush();
      await withPermission(() => api.call('ollama_pull', { job: id, providerId: ollama.id, model: m.ollama }));
      toasts.show(t('advisor.installed', { model: m.ollama }), 'success');
      await refresh();
    } catch (e) {
      toasts.error(e);
    } finally {
      job = null;
    }
  }

  function use(m: CatalogModel, field: 'visionModel' | 'model' | 'sttModel') {
    if (!ollama) return;
    (ollama as any)[field] = m.ollama;
    if (field === 'visionModel' && !ollama.model) ollama.model = m.ollama;
    settings.save();
    toasts.show(t('advisor.used', { model: m.ollama }), 'success');
  }

  function command(m: CatalogModel) {
    if (m.purpose === 'stt') return `whisper-server -m ggml-${m.id.replace('whisper-', '')}.bin --port 8081`;
    if (apple && m.mlx) return `${m.purpose === 'vision' ? 'mlx_vlm.server' : 'mlx_lm.server'} --model ${m.mlx} --port 8080`;
    return `ollama pull ${m.ollama}`;
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text).catch(() => {});
    toasts.show(t('advisor.copied'), 'success');
  }
</script>

<section class="card advisor" data-tour="advisor">
  <div class="card-head"><Icon name="recommend" /><h2>{t('advisor.title')} <InfoTip key="advisor" /></h2></div>
  <p class="body-m" style="margin-top: 0">
    {#if platform.mobile}{t('advisor.mobile')}{:else}{t('advisor.detected', { gb: Math.round(detected) })}{/if}
  </p>
  <div class="row">
    <span class="label-l">{t('advisor.planFor')}</span>
    <md-slider labeled min="4" max="128" step="4" value={ramGb} aria-label={t('advisor.planFor')} oninput={(e: Event) => (ram = Number((e.target as any).value))} style="flex: 1 1 200px"></md-slider>
    <span class="badge">{ramGb} GB RAM</span>
  </div>
  <JobProgress {job} label={t('advisor.pulling')} />

  <div class="advisor-grid">
    {#each PURPOSES as { p, icon, field } (p)}
      {@const r = recommend(p, ramGb)}
      {#if r}
        <article class="card filled rise">
          <div class="row" style="gap: 8px"><Icon name={icon} /><h3 class="title-s" style="margin: 0">{t(`advisor.purpose.${p}`)}</h3></div>
          {#each [['pick', r.pick], ['fast', r.fast], ['strong', r.strong]] as [kind, m] (kind)}
            {#if m}
              {@const mm = m as CatalogModel}
              {@const st = stars(mm)}
              <div class="model" class:primary={kind === 'pick'}>
                <div class="row between" style="gap: 6px">
                  <span class="title-s">{mm.ollama || mm.id}</span>
                  <span class="badge" class:ok={kind === 'pick'} class:warn={kind === 'strong'}>{t(`advisor.kind.${kind}`)}</span>
                </div>
                <div class="rating">
                  <Stars value={st.speed} label={t('advisor.speed')} icon="speed" />
                  <Stars value={st.quality} label={t('advisor.quality')} icon="high_quality" />
                </div>
                <div class="body-s muted">
                  {mm.sizeGb} GB · ≥ {mm.ram} GB RAM · {mm.licence}{#if apple && mm.mlx}{' · '}<span class="badge ok">MLX</span>{/if}
                </div>
                <div class="row" style="gap: 6px; margin-top: 6px">
                  {#if mm.ollama && ollama}
                    {#if isInstalled(mm)}
                      <span class="badge ok"><Icon name="check" />{t('advisor.isInstalled')}</span>
                      <md-text-button onclick={() => use(mm, field)}>{t('advisor.use')}</md-text-button>
                    {:else}
                      <md-filled-tonal-button disabled={!!job} onclick={() => install(mm)}><Icon slot="icon" name="download" />{t('advisor.install')}</md-filled-tonal-button>
                    {/if}
                  {/if}
                  <md-text-button onclick={() => copy(command(mm))} title={command(mm)}><Icon slot="icon" name="content_copy" />{t('advisor.copyCmd')}</md-text-button>
                </div>
              </div>
            {/if}
          {/each}
        </article>
      {/if}
    {/each}
  </div>

  {#if !ollama}<p class="body-s muted">{t('advisor.noOllama')}</p>{/if}

  <label class="row body-m" style="margin-top: 8px"><md-switch selected={showAll} onchange={(e: Event) => (showAll = (e.target as any).selected)}></md-switch>{t('advisor.showAll')}</label>
  {#if showAll}
    <div class="card" style="padding: 0; overflow-x: auto">
      <table class="data">
        <thead><tr><th>{t('advisor.col.model')}</th><th>{t('advisor.col.purpose')}</th><th>{t('advisor.speed')}</th><th>{t('advisor.quality')}</th><th>GB</th><th>RAM</th><th>{t('advisor.col.fit')}</th></tr></thead>
        <tbody>
          {#each CATALOG as m (m.id)}
            {@const f = fit(m, ramGb)}
            {@const st = stars(m)}
            <tr><td>{m.ollama || m.mlx || m.id}</td><td>{t(`advisor.purpose.${m.purpose}`)}</td><td class="nowrap">{'★'.repeat(Math.floor(st.speed))}{st.speed % 1 ? '½' : ''}</td><td class="nowrap">{'★'.repeat(Math.floor(st.quality))}{st.quality % 1 ? '½' : ''}</td><td>{m.sizeGb}</td><td>{m.ram}</td><td><span class="badge" class:ok={f === 'good'} class:warn={f !== 'good'}>{t(`advisor.fit.${f}`)}</span></td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .advisor-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 12px;
    margin-top: 12px;
  }
  .model {
    padding: 10px 12px;
    border-radius: 12px;
    margin-top: 8px;
    background: var(--md-sys-color-surface-container-lowest);
  }
  .rating { display: flex; flex-direction: column; gap: 2px; margin: 6px 0 4px; }
  .nowrap { white-space: nowrap; color: var(--md-sys-color-primary); }
  .model.primary {
    outline: 2px solid var(--md-sys-color-primary);
    outline-offset: -2px;
  }
</style>
