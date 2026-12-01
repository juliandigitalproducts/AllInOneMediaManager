<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { openDialog as dialogOpen } from '../services/dialog';
  import { api } from '../services/api';
  import { settings } from '../stores/settings.svelte';
  import { platform } from '../stores/platform.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs } from '../stores/dialog.svelte';
  import { t } from '../i18n/index.svelte';
  import {
    clearOnDevice,
    modelAddress,
    removeSharedModel,
    retargetOnDevice,
    sharedModelsFrom,
    statusTextKey,
    writeSharedModel,
    type SharedModelRef,
  } from '../settings/sharedModel';
  import Icon from './Icon.svelte';
  import FileBrowser from './FileBrowser.svelte';

  interface Status {
    ok: boolean;
    code: string;
    name: string;
    path: string;
    uri: string;
    size: number;
    message: string;
  }
  interface ShareOutcome {
    mode: string;
    name: string;
    path: string;
    uri: string;
    file: string;
    size: number;
  }

  let browse = $state(false);
  let busy = $state(false);
  let status = $state<Record<string, Status>>({});
  const refs = $derived(sharedModelsFrom(settings.value.ai.sharedModels));

  async function refresh() {
    const next: Record<string, Status> = {};
    for (const m of sharedModelsFrom(settings.value.ai.sharedModels)) {
      const key = modelAddress(m);
      next[key] = await api.call<Status>('ondevice_check', { path: m.path, uri: m.uri, name: m.name }).catch(() => ({
        ok: false,
        code: 'missing',
        name: m.name,
        path: m.path,
        uri: m.uri,
        size: 0,
        message: '',
      }));
    }
    status = next;
  }

  onMount(() => {
    refresh();
  });

  function remember(next: SharedModelRef, replaceKey: string | null, address: string) {
    const ai = settings.value.ai;
    retargetOnDevice(ai, replaceKey, address, next.name, t('phone.providerName'));
    settings.set('ai.sharedModels', writeSharedModel(sharedModelsFrom(ai.sharedModels), next, replaceKey));
  }

  function textKey(code: string) {
    return statusTextKey(code) || 'phone.missing';
  }

  async function choose(replaceKey: string | null) {
    if (busy) return;
    busy = true;
    try {
      if (platform.info?.os === 'android') await chooseAndroid(replaceKey);
      else await chooseDesktop(replaceKey);
      await refresh();
    } catch (e) {
      toasts.error(e);
    } finally {
      busy = false;
    }
  }

  async function chooseDesktop(replaceKey: string | null) {
    const picked = await dialogOpen({ multiple: false, title: t('phone.chooseFile'), filters: [{ name: 'Model', extensions: ['task', 'litertlm'] }] });
    if (picked == null || Array.isArray(picked)) return;
    try {
      const found = await api.call<Status>('ondevice_reference', { path: picked });
      const next = { name: found.name, path: found.path, uri: '' };
      remember(next, replaceKey, found.path);
      toasts.show(t('phone.referenced', { path: found.path }), 'success');
    } catch (e) {
      toasts.error(e);
    }
  }

  async function chooseAndroid(replaceKey: string | null) {
    try {
      const found = await api.call<ShareOutcome>('ondevice_share');
      if (found.mode === 'imported') {
        const ai = settings.value.ai;
        retargetOnDevice(ai, replaceKey, found.file, found.name || found.file, t('phone.providerName'));
        if (replaceKey) settings.set('ai.sharedModels', removeSharedModel(sharedModelsFrom(ai.sharedModels), replaceKey));
        else settings.save();
        window.dispatchEvent(new CustomEvent('aiomm-ondevice'));
        toasts.show(t('phone.fallbackCopied'), 'info');
        return;
      }
      const next = { name: found.name, path: '', uri: found.uri };
      remember(next, replaceKey, found.uri);
      toasts.show(t('phone.referenced', { path: found.name }), 'success');
    } catch (e) {
      if (String(e).includes('Cancelled')) return;
      toasts.show(t('phone.shareFallback'), 'error');
      browse = true;
    }
  }

  async function forget(m: SharedModelRef) {
    const key = modelAddress(m);
    const ok = await dialogs.ask({ icon: 'link_off', title: t('phone.forgetTitle', { model: m.name || key }), body: t('phone.forgetBody'), confirm: t('phone.forget'), cancel: t('common.cancel') });
    if (!ok) return;
    if (m.uri) await api.call('ondevice_release_ref', { uri: m.uri }).catch(() => undefined);
    const ai = settings.value.ai;
    clearOnDevice(ai, [key, m.name, m.path, m.uri].filter(Boolean));
    settings.set('ai.sharedModels', removeSharedModel(sharedModelsFrom(ai.sharedModels), key));
    await refresh();
  }

  async function importLocal(paths: string[]) {
    browse = false;
    for (const source of paths) {
      try {
        const copied = await api.call<{ file: string; size: number }>('ondevice_import', { source });
        retargetOnDevice(settings.value.ai, null, copied.file, copied.file, t('phone.providerName'));
        settings.save();
        window.dispatchEvent(new CustomEvent('aiomm-ondevice'));
        toasts.show(t('phone.imported', { file: copied.file }), 'success');
      } catch (e) {
        toasts.error(e);
      }
    }
  }
</script>

<section class="card">
  <div class="card-head"><Icon name="folder_shared" /><h2>{t('phone.sharedTitle')}</h2></div>
  <p class="body-m" style="margin-top: 0">{t('phone.chooseFileHelp')}</p>
  <div class="row">
    <md-filled-tonal-button disabled={busy} onclick={() => choose(null)}><Icon slot="icon" name="folder_open" />{t('phone.chooseFile')}</md-filled-tonal-button>
    {#if platform.info?.os !== 'android'}
      <md-outlined-button disabled={busy} onclick={() => (browse = true)}><Icon slot="icon" name="upload_file" />{t('phone.copyInstead')}</md-outlined-button>
    {/if}
  </div>
  {#if busy}<p class="body-s muted">{t('phone.opening')}</p>{/if}
  {#if refs.length}
    <div class="list" style="margin-top: 12px">
      {#each refs as m (modelAddress(m))}
        {@const key = modelAddress(m)}
        {@const s = status[key]}
        <div class="list-item">
          <span class="lead"><Icon name="neurology" /></span>
          <div class="grow">
            <div class="title-s">{m.name || key}</div>
            <div class="body-s muted ellipsis">{m.path || m.uri}</div>
            {#if s && !s.ok}
              <div class="notice warn body-s" style="margin-top: 8px">
                <Icon name="error" />
                <span>{t(textKey(s.code))}</span>
                <md-text-button onclick={() => choose(key)}>{t('phone.reselect')}</md-text-button>
              </div>
            {:else if !s}
              <div class="body-s muted">{t('phone.checking')}</div>
            {/if}
          </div>
          <md-icon-button aria-label={t('phone.forget')} onclick={() => forget(m)}><Icon name="link_off" /></md-icon-button>
        </div>
      {/each}
    </div>
  {/if}
</section>

{#if browse}<FileBrowser mode="files" extensions={['task', 'litertlm']} onclose={() => (browse = false)} onpick={(p) => importLocal(p)} />{/if}
