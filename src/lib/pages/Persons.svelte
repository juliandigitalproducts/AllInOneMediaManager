<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { UnsupportedImageError } from '../services/imageDecode';
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { facesFor, initFaces } from '../services/faces';
  import { openDialog as dialogOpen } from '../services/dialog';
  import { audioWav, yieldUI } from '../services/media';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { nav } from '../stores/nav.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import { aiPermissions } from '../services/route';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import AiFlow from '../components/AiFlow.svelte';
  import FaceCrop from '../components/FaceCrop.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';
  import WikiLookup from '../components/WikiLookup.svelte';
  import ContextMenu from '../components/ContextMenu.svelte';
  import PersonPickerSheet from '../components/PersonPickerSheet.svelte';
  import { longpress } from '../actions/longpress';
  import { layers } from '../stores/layers';

  interface Person { id: number; name?: string; source: string; faces: number; media: number; samples: { faceId: number; mediaId: number; path: string; kind: string; t: number; x: number; y: number; w: number; h: number }[] }

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let persons = $state<Person[]>([]);
  let merge = $state<number[]>([]);
  let speech = $state<{ name: string; applied: boolean; reason: string }[]>([]);
  const o = $derived(toolValues(settings.value, 'persons'));
  const lang = $derived(settings.value.ai.language === 'auto' ? i18n.lang : settings.value.ai.language);

  let wholeLibrary = $state(false);
  // Only people found in the selected sources, unless the user asks for the whole library.
  const refresh = async () => (persons = await api.call<Person[]>('persons_list', { samples: 6, roots: wholeLibrary ? [] : sources }));
  onMount(refresh);

  async function run() {
    const id = newJob('faces');
    job = id;
    speech = [];
    try {
      const r = await indexSources(id, sources, { signatures: false, recursive: o.recursive });
      const items = (await api.mediaList({ ids: r.ids })).filter((m) => m.kind === 'image' || m.kind === 'video');
      const done = new Set(await api.call<number[]>('faces_done', { ids: items.map((m) => m.id) }));
      const todo = items.filter((m) => !done.has(m.id));
      let failed = 0;
      let firstError = '';
      let skipped = 0;
      let firstSkipped = '';
      if (todo.length) {
        // One-time GPU shader compilation – shown as its own step so the app never looks frozen.
        jobs.local(id, 'facesModels', 0, 0, t('persons.preparing'));
        await initFaces(o.detector === 'customModel' ? o.modelDir : '');
      }
      for (const [k, m] of todo.entries()) {
        await yieldUI();
        if (cancelled.has(id)) break;
        jobs.local(id, 'faces', k, todo.length, m.path);
        try {
          const faces = await facesFor(m.path, m.kind, { detector: o.detector, modelDir: o.modelDir, minScore: o.minScore, inputSize: o.inputSize, minFacePx: o.minFacePx, videoFrames: o.videoFrames, ultraFast: o.ultraFast });
          await api.call('faces_store', { mediaId: m.id, faces });
        } catch (e) {
          if (e instanceof UnsupportedImageError) {
            skipped++;
            firstSkipped ||= `${m.path.split(/[\\/]/).pop()} (${e.format.toUpperCase()})`;
            continue;
          }
          failed++;
          firstError ||= `${m.path.split(/[\\/]/).pop()}: ${String((e as Error)?.message ?? e)}`;
        }
      }
      if (skipped) toasts.show(t('persons.skippedFormat', { n: skipped, example: firstSkipped }), 'info');
      if (failed) toasts.show(t('persons.failedFiles', { n: failed, error: firstError }), 'error');
      jobs.local(id, 'cluster', 0, 0);
      await api.call('persons_cluster', { options: { threshold: o.threshold, minFaces: o.minFaces, minScore: o.minScore, keepNamed: o.keepNamed } });
      if (o.speechNames && !cancelled.has(id)) {
        const videos = items.filter((m) => m.kind === 'video');
        for (const [k, m] of videos.entries()) {
          await yieldUI();
          if (cancelled.has(id)) break;
          jobs.local(id, 'speech', k, videos.length, m.path);
          try {
            const wavB64 = platform.hasFfmpeg ? null : await audioWav(m.path, o.maxAudioSeconds);
            await withPermission(() => api.call('ai_transcribe', { id: m.id, wavB64, lang }));
            const names = await withPermission(() => api.call<{ name: string; t: number }[]>('ai_names', { id: m.id, useLlm: o.useLlmNames }));
            if (names.length) {
              const links = await api.call<{ name: string; applied: boolean; reason: string }[]>('persons_from_speech', { mediaId: m.id, names, window: o.speechWindow, overwrite: o.overwriteNames });
              speech = [...speech, ...links];
            }
          } catch (e) {
            if (/^(Error: )?Permission/.test(String(e)) || /provider|configured/i.test(String(e))) {
              toasts.error(e);
              break;
            }
          }
        }
      }
      await refresh();
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function rename(p: Person, name: string) {
    await api.call('person_rename', { id: p.id, name });
    p.name = name;
  }

  // V3: correct a face by hand – long-press / right-click opens a menu, tapping faces selects several.
  let selFaces = $state<{ faceId: number; personId: number }[]>([]);
  let menu = $state<{ x: number; y: number; faces: number[]; current: number | null } | null>(null);
  let picker = $state<{ faces: number[]; current: number | null } | null>(null);
  const isSel = (faceId: number) => selFaces.some((f) => f.faceId === faceId);
  const commonPerson = (list: { personId: number }[]) => (list.length && list.every((f) => f.personId === list[0].personId) ? list[0].personId : null);

  function toggleFace(faceId: number, personId: number) {
    selFaces = isSel(faceId) ? selFaces.filter((f) => f.faceId !== faceId) : [...selFaces, { faceId, personId }];
  }

  function faceMenu(x: number, y: number, faceId: number, personId: number) {
    const group = isSel(faceId) ? selFaces : [{ faceId, personId }];
    menu = { x, y, faces: group.map((f) => f.faceId), current: commonPerson(group) };
  }

  // Back / Esc leaves the selection before it leaves the page.
  $effect(() => {
    if (selFaces.length) return layers.push('browser', () => (selFaces = []));
  });

  async function assign(personId: number | null, newName?: string) {
    const target = picker;
    picker = null;
    if (!target) return;
    try {
      await api.call('face_assign', { faceIds: target.faces, personId, newName: newName ?? null });
      toasts.show(t('persons.assignedN', { n: target.faces.length }), 'success');
      selFaces = [];
      await refresh();
    } catch (e) {
      toasts.error(e);
    }
  }

  async function doMerge() {
    const [target, ...rest] = merge;
    await api.call('person_merge', { target, sources: rest });
    merge = [];
    await refresh();
  }
</script>

{#snippet face(s: Person['samples'][number], personId: number, size: number)}
  <button
    class="face"
    class:sel={isSel(s.faceId)}
    aria-pressed={isSel(s.faceId)}
    aria-label={t('persons.faceAria')}
    title={t('persons.faceHint')}
    onclick={() => toggleFace(s.faceId, personId)}
    use:longpress={(x, y) => faceMenu(x, y, s.faceId, personId)}
  >
    <FaceCrop path={s.path} kind={s.kind} t={s.t} x={s.x} y={s.y} w={s.w} h={s.h} {size} />
    {#if isSel(s.faceId)}<span class="check"><Icon name="check" size={16} /></span>{/if}
  </button>
{/snippet}

<ToolPage tool="persons" icon="face" attribution={t('legal.faceApiAttribution')}>
  <SourcePicker bind:sources tool="persons" />
  {#if o.speechNames}
    <AiFlow stages={[{ stage: 'stt', sends: ['flow.send.audio'] }, ...(o.useLlmNames ? [{ stage: 'reason' as const, sends: ['flow.send.transcript'] }] : [])]} />
  {/if}
  <div class="notice info body-s"><Icon name="shield_lock" />{t('persons.onDevice')}</div>
  {#if o.detector === 'customModel' && !platform.mobile && platform.info?.os !== 'web'}
    <div class="row">
      <md-outlined-button onclick={async () => { const d = await dialogOpen({ directory: true }); if (d && !Array.isArray(d)) settings.set('tools.persons.modelDir', d); }}><Icon slot="icon" name="folder_open" />{t('persons.chooseModelDir')}</md-outlined-button>
      <span class="body-s muted ellipsis">{o.modelDir || t('persons.noModelDir')}</span>
    </div>
  {/if}
  {#if o.speechNames}<PermissionGate perms={aiPermissions(settings.value.ai, [{ stage: 'stt' }, ...(o.useLlmNames ? [{ stage: 'reason' as const }] : [])])} />{/if}
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name="face_retouching_natural" />{t('persons.run')}</md-filled-button>
    <InfoTip key="personsRun" />
    <label class="row body-m"><md-switch selected={wholeLibrary} onchange={(e: Event) => ((wholeLibrary = (e.target as any).selected), refresh())}></md-switch>{t('scope.wholeLibrary')}</label>
    <InfoTip key="personsMerge" />
    {#if merge.length > 1}<md-filled-tonal-button onclick={doMerge}><Icon slot="icon" name="merge" />{t('persons.merge', { n: merge.length })}</md-filled-tonal-button>{/if}
  </div>
  <JobProgress {job} />

  {#if speech.length}
    <section class="card">
      <div class="card-head"><Icon name="record_voice_over" /><h2>{t('persons.speechResults')}</h2></div>
      {#each speech as s, i (i)}
        <div class="row body-m"><Icon name={s.applied ? 'check_circle' : 'help'} size={18} /><b>{s.name}</b><span class="muted">{s.applied ? t('persons.named') : t(`persons.reason.${s.reason.replace(' ', '_')}`)}</span></div>
      {/each}
    </section>
  {/if}

  <section class="tiles" data-tour="people" style="grid-template-columns: repeat(auto-fill, minmax(260px, 1fr))">
    {#each persons as p (p.id)}
      <article class="card" style:outline={merge.includes(p.id) ? '2px solid var(--md-sys-color-primary)' : undefined}>
        <div class="row" style="flex-wrap: nowrap">
          {#if p.samples[0]}{@const s = p.samples[0]}{@render face(s, p.id, 64)}{/if}
          <div class="grow">
            <md-outlined-text-field aria-label={t('persons.name')} placeholder={t('persons.unnamed')} value={p.name ?? ''} onchange={(e: Event) => rename(p, (e.target as any).value)} style="width: 100%"></md-outlined-text-field>
            <div class="body-s muted" style="margin-top: 4px">
              {t('persons.counts', { faces: t('persons.facesN', { n: p.faces }), media: t('persons.filesN', { n: p.media }) })}
              {#if p.source === 'voice'}<span class="badge"><Icon name="mic" />{t('persons.fromVoice')}</span>{/if}
            </div>
          </div>
        </div>
        <div class="row" style="margin-top: 8px; gap: 4px">
          {#each p.samples.slice(1) as s (s.faceId)}{@render face(s, p.id, 40)}{/each}
        </div>
        {#if p.name}<WikiLookup query={p.name} />{/if}
        <div class="row end" style="margin-top: 8px">
          <md-checkbox aria-label={t('persons.selectMerge')} checked={merge.includes(p.id)} onchange={(e: Event) => (merge = (e.target as any).checked ? [...merge, p.id] : merge.filter((x) => x !== p.id))}></md-checkbox>
          <md-text-button onclick={() => nav.go('library', `person-${p.id}`)}><Icon slot="icon" name="photo_library" />{t('persons.show')}</md-text-button>
        </div>
      </article>
    {:else}
      <div class="empty"><Icon name="groups" /><span>{t('persons.empty')}</span></div>
    {/each}
  </section>

  {#if selFaces.length}
    <div class="selection-bar" role="toolbar" aria-label={t('persons.facesSelected', { n: selFaces.length })}>
      <md-icon-button aria-label={t('common.deselectAll')} onclick={() => (selFaces = [])}><Icon name="close" /></md-icon-button>
      <span class="title-s grow">{t('persons.facesSelected', { n: selFaces.length })}</span>
      <md-filled-tonal-button onclick={() => (picker = { faces: selFaces.map((f) => f.faceId), current: commonPerson(selFaces) })}><Icon slot="icon" name="person_search" />{t('persons.assignOther')}</md-filled-tonal-button>
    </div>
  {/if}
</ToolPage>

{#if menu}
  {@const { x, y, faces, current } = menu}
  <!-- Plain values: the menu closes (menu = null) right after the action runs. -->
  <ContextMenu {x} {y} onclose={() => (menu = null)} items={[{ label: t('persons.assignOther'), icon: 'person_search', run: () => (picker = { faces, current }) }]} />
{/if}
{#if picker}
  <PersonPickerSheet count={picker.faces.length} current={picker.current} onpick={assign} onclose={() => (picker = null)} />
{/if}

<style>
  .face { all: unset; position: relative; display: inline-grid; border-radius: 50%; cursor: pointer; -webkit-touch-callout: none; user-select: none; touch-action: manipulation; }
  .face:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
  .face.sel { outline: 3px solid var(--md-sys-color-primary); outline-offset: 2px; }
  .face .check { position: absolute; right: -4px; bottom: -4px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
</style>
