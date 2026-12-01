<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { PHONE_MODELS, phoneFile, recommendPhone, type PhoneModel } from '../services/modelCatalog';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { newJob, jobs } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import type { ProviderConfig } from '../settings/schema';
  import { ensureOnDevice } from '../settings/sharedModel';
  import Icon from './Icon.svelte';
  import InfoTip from './InfoTip.svelte';
  import JobProgress from './JobProgress.svelte';
  import Stars from './Stars.svelte';
  import FileBrowser from './FileBrowser.svelte';

  /** Android: download MediaPipe models and run them directly on the phone. */
  const ID = 'ondevice';
  const ram = $derived(Math.round(platform.info?.memoryGb ?? 6));
  const rec = $derived(recommendPhone(ram));
  const provider = $derived((settings.value.ai.providers as ProviderConfig[]).find((p) => p.id === ID));
  let installed = $state<Record<string, number>>({});
  let job = $state<string | null>(null);
  let token = $state('');
  let hasToken = $state(false);
  let browse = $state(false);
  const knownFiles = new Set(PHONE_MODELS.map((m) => phoneFile(m)));
  const extra = $derived(Object.keys(installed).filter((f) => !knownFiles.has(f)).sort());

  async function refresh() {
    const list = await api.call<{ file: string; size: number }[]>('ondevice_models').catch(() => []);
    installed = Object.fromEntries(list.map((m) => [m.file, m.size]));
  }
  onMount(() => {
    const onShared = () => {
      void refresh();
    };
    window.addEventListener('aiomm-ondevice', onShared);
    void (async () => {
      await refresh();
      hasToken = await api.call<boolean>('key_status', { provider: 'huggingface' }).catch(() => false);
    })();
    return () => window.removeEventListener('aiomm-ondevice', onShared);
  });

  async function saveToken() {
    await api.call('key_set', { provider: 'huggingface', key: token });
    hasToken = !!token.trim();
    token = '';
    toasts.show(t(hasToken ? 'phone.tokenSaved' : 'phone.tokenRemoved'), 'success');
  }

  async function download(m: PhoneModel) {
    if (m.needsToken && !hasToken) return toasts.show(t('phone.needToken'), 'error');
    if (m.ram > ram) {
      const ok = await dialogs.ask({ icon: 'memory', title: t('phone.tooBigTitle'), body: t('phone.tooBigBody', { ram: m.ram, have: ram }), confirm: t('phone.downloadAnyway'), cancel: t('common.cancel') });
      if (!ok) return;
    }
    const id = newJob('pull');
    job = id;
    try {
      await withPermission(() => api.call('model_download', { job: id, url: m.url, file: phoneFile(m) }));
      await refresh();
      use(m);
      toasts.show(t('phone.ready', { model: m.name }), 'success');
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function remove(m: PhoneModel) {
    const ok = await dialogs.ask({ icon: 'delete', title: t('phone.removeTitle', { model: m.name }), body: t('phone.removeBody', { gb: m.sizeGb }), confirm: t('common.remove'), cancel: t('common.cancel') });
    if (!ok) return;
    try {
      await api.call('ondevice_delete', { file: phoneFile(m) });
      if (provider?.model === phoneFile(m)) provider.model = '';
      if (provider?.visionModel === phoneFile(m)) provider.visionModel = '';
      settings.save();
      await refresh();
    } catch (e) {
      toasts.error(e);
    }
  }

  /** Creates (or updates) the on-device provider and makes it the local AI. */
  function useFile(file: string, vision: boolean) {
    ensureOnDevice(settings.value.ai, file, vision, t('phone.providerName'));
    settings.save();
  }

  function use(m: PhoneModel) {
    useFile(phoneFile(m), m.vision);
  }

  async function importLocal(paths: string[]) {
    browse = false;
    for (const source of paths) {
      try {
        const m = await api.call<{ file: string; size: number }>('ondevice_import', { source });
        installed = { ...installed, [m.file]: m.size };
        useFile(m.file, /gemma-?3n/i.test(m.file));
        toasts.show(t('phone.imported', { file: m.file }), 'success');
      } catch (e) {
        toasts.error(e);
      }
    }
    await refresh();
  }

  async function removeFile(file: string) {
    const gb = ((installed[file] ?? 0) / 1e9).toFixed(1);
    const ok = await dialogs.ask({ icon: 'delete', title: t('phone.removeTitle', { model: file }), body: t('phone.removeBody', { gb }), confirm: t('common.remove'), cancel: t('common.cancel') });
    if (!ok) return;
    try {
      await api.call('ondevice_delete', { file });
      if (provider?.model === file) provider.model = '';
      if (provider?.visionModel === file) provider.visionModel = '';
      settings.save();
      await refresh();
    } catch (e) {
      toasts.error(e);
    }
  }

  const role = (m: PhoneModel) => (provider?.visionModel === phoneFile(m) ? 'vision' : provider?.model === phoneFile(m) ? 'text' : '');
</script>

<section class="card" data-tour="phone-models">
  <div class="card-head"><Icon name="smartphone" /><h2>{t('phone.title')} <InfoTip key="phoneModels" /></h2></div>
  <p class="body-m" style="margin-top: 0">{t('phone.intro', { ram })}</p>
  {#if settings.value.ai.localProvider && settings.value.ai.localProvider !== ID && provider}
    <div class="notice info body-s" style="margin-bottom: 8px"><Icon name="alt_route" /><span>{t('phone.notLocal')}</span>
      <md-text-button onclick={() => ((settings.value.ai.localProvider = ID), settings.save())}>{t('phone.makeLocal')}</md-text-button>
    </div>
  {/if}

  <div class="row" style="flex-wrap: nowrap">
    <md-outlined-text-field class="grow" type="password" autocomplete="off" label={hasToken ? t('phone.tokenStored') : t('phone.token')} value={token} oninput={(e: Event) => (token = (e.target as any).value)}></md-outlined-text-field>
    <md-filled-tonal-button onclick={saveToken}><Icon slot="icon" name="key" />{hasToken && !token ? t('ai.removeKey') : t('ai.saveKey')}</md-filled-tonal-button>
  </div>
  <p class="body-s muted" style="margin: 4px 0 12px">{t('phone.tokenHelp')}</p>

  <div class="row">
    <md-filled-tonal-button onclick={() => (browse = true)}><Icon slot="icon" name="upload_file" />{t('phone.addLocal')}</md-filled-tonal-button>
  </div>
  <p class="body-s muted" style="margin: 4px 0 12px">{t('phone.addLocalHelp')}</p>
  {#if extra.length}
    <div class="list" style="margin-bottom: 12px">
      {#each extra as file (file)}
        {@const role = provider?.visionModel === file ? 'vision' : 'text'}
        <div class="list-item">
          <span class="lead"><Icon name="neurology" /></span>
          <div class="grow">
            <div class="title-s">{file}</div>
            <div class="body-s muted">{t('phone.extraFile')}</div>
          </div>
          {#if provider?.model === file || provider?.visionModel === file}<span class="badge ok"><Icon name="check" />{t(`phone.used.${role}`)}</span>
          {:else}<md-filled-tonal-button onclick={() => useFile(file, /gemma-?3n/i.test(file))}><Icon slot="icon" name="play_arrow" />{t('advisor.use')}</md-filled-tonal-button>{/if}
          <md-icon-button aria-label={t('common.remove')} onclick={() => removeFile(file)}><Icon name="delete" /></md-icon-button>
        </div>
      {/each}
    </div>
  {/if}

  <JobProgress {job} label={t('phone.downloading')} />

  <div class="phone-grid">
    {#each PHONE_MODELS as m, i (m.id)}
      {@const have = !!installed[phoneFile(m)]}
      {@const r = role(m)}
      <article class="model rise" style:--i={i} class:primary={rec.text === m || rec.vision === m}>
        <div class="row between" style="gap: 6px">
          <span class="title-s">{m.name}</span>
          <span class="row" style="gap: 4px">
            {#if m.vision}<span class="badge"><Icon name="image_search" />{t('phone.vision')}</span>{/if}
            {#if rec.text === m || rec.vision === m}<span class="badge ok">{t('advisor.kind.pick')}</span>{/if}
          </span>
        </div>
        <div class="rating">
          <Stars value={m.speed} label={t('advisor.speed')} icon="speed" />
          <Stars value={m.quality} label={t('advisor.quality')} icon="high_quality" />
        </div>
        <div class="body-s muted">
          {i18n.number(m.sizeGb, 1)} GB · ≥ {m.ram} GB RAM · {m.licence}{#if m.needsToken} · <Icon name="key" size={14} /> {t('phone.tokenShort')}{/if}
        </div>
        {#if m.ram > ram}<div class="body-s" style="color: var(--md-sys-color-error)"><Icon name="warning" size={14} /> {t('phone.tooBigShort')}</div>{/if}
        <div class="row" style="gap: 6px; margin-top: 6px">
          {#if have}
            {#if r}<span class="badge ok"><Icon name="check" />{t(`phone.used.${r}`)}</span>
            {:else}<md-filled-tonal-button onclick={() => use(m)}><Icon slot="icon" name="play_arrow" />{t('advisor.use')}</md-filled-tonal-button>{/if}
            <md-icon-button aria-label={t('common.remove')} title={t('common.remove')} onclick={() => remove(m)}><Icon name="delete" /></md-icon-button>
          {:else}
            <md-filled-tonal-button disabled={!!job} onclick={() => download(m)}><Icon slot="icon" name="download" />{t('advisor.install')}</md-filled-tonal-button>
          {/if}
        </div>
      </article>
    {/each}
  </div>
  <p class="body-s muted">{t('phone.note')}</p>
</section>

{#if browse}<FileBrowser mode="files" extensions={['task', 'litertlm']} onclose={() => (browse = false)} onpick={(p) => importLocal(p)} />{/if}

<style>
  .phone-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 12px;
  }
  .model { padding: 10px 12px; border-radius: 12px; background: var(--md-sys-color-surface-container-lowest); }
  .model.primary { outline: 2px solid var(--md-sys-color-primary); outline-offset: -2px; }
  .rating { display: flex; flex-direction: column; gap: 2px; margin: 6px 0 4px; }
</style>
