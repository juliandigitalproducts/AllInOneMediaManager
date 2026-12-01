<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { removedIds } from '../services/batch';
  import { openDialog as dialogOpen } from '../services/dialog';
  import { revealItemInDir } from '@tauri-apps/plugin-opener';
  import { api, type MediaItem, type Usage } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { pairImage, yieldUI } from '../services/media';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import { aiPermissions, aiWorkers, runPool } from '../services/route';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import MediaThumb from '../components/MediaThumb.svelte';
  import AiFlow from '../components/AiFlow.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  interface GroupItem { media: MediaItem; keep: boolean; distance: number; sizeDeltaPct: number }
  interface Group { kind: string; exact: boolean; aiConfirmed: boolean; items: GroupItem[]; reclaimable: number }
  interface Result { groups: Group[]; uncertain: { a: MediaItem; b: MediaItem; distance: number }[]; compared: number; missingSignatures: number; reclaimable: number }

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let result = $state<Result | null>(null);
  let remove = $state<Record<number, boolean>>({});
  let shown = $state(30);
  let aiUsage = $state<Usage | null>(null);
  let filter = $state<'all' | 'image' | 'video'>('all');
  let searchMode = $state<'simple' | 'advanced'>('simple');
  let similarity = $state(95);

  // Advanced controls
  let advExactOnly = $state(false);
  let advImageMaxDistance = $state(6);
  let advVideoMaxDistance = $state(10);
  let advAspectTolerance = $state(3);
  let advRotationInvariant = $state(false);
  let advColorTolerance = $state(30);
  let advAlgorithm = $state('phash');
  let advAlignment = $state('best');

  const PRESETS = [
    // label/sub are i18n keys
    { pct: 100, label: 'ui.dup.p100', sub: 'ui.dup.s100', icon: 'fingerprint' },
    { pct: 99, label: 'ui.dup.p99', sub: 'ui.dup.s99', icon: 'content_copy' },
    { pct: 95, label: 'ui.dup.p95', sub: 'ui.dup.s95', icon: 'compare' },
    { pct: 90, label: 'ui.dup.p90', sub: 'ui.dup.s90', icon: 'auto_awesome' },
    { pct: 80, label: 'ui.dup.p80', sub: 'ui.dup.s80', icon: 'burst_mode' },
    { pct: 70, label: 'ui.dup.p70', sub: 'ui.dup.s70', icon: 'collections' },
  ] as const;

  function simpleParams() {
    if (similarity >= 100) {
      return { exactOnly: true, imageMaxDistance: 0, videoMaxDistance: 0, aspectTolerance: 0, videoMinMatch: 1 };
    }
    const dist = 100 - similarity;
    return {
      exactOnly: false,
      imageMaxDistance: Math.max(1, Math.round(dist * 0.6)),
      videoMaxDistance: Math.max(1, Math.round(dist * 0.8)),
      aspectTolerance: (dist * 0.5) / 100,
      videoMinMatch: Math.max(0.5, (similarity - 10) / 100),
    };
  }

  function getSimilarityDescription(val: number) {
    if (val >= 100) return t('ui.dup.d100');
    if (val >= 98) return t('ui.dup.d98');
    if (val >= 93) return t('ui.dup.d93');
    if (val >= 88) return t('ui.dup.d88');
    if (val >= 78) return t('ui.dup.d78');
    return t('ui.dup.d70');
  }

  const groups = $derived((result?.groups ?? []).filter((g) => filter === 'all' || g.kind === filter));
  const selected = $derived(Object.entries(remove).filter(([, v]) => v).map(([k]) => Number(k)));
  const selectedBytes = $derived(
    (result?.groups ?? []).flatMap((g) => g.items).filter((i) => remove[i.media.id]).reduce((a, i) => a + i.media.size, 0),
  );

  function options(o: ReturnType<typeof toolValues>, confirmed: [number, number][] = [], rejected: [number, number][] = []) {
    const isSimple = searchMode === 'simple';
    const sp = simpleParams();
    return {
      roots: sources,
      images: o.images,
      videos: o.videos,
      exactOnly: isSimple ? sp.exactOnly : advExactOnly,
      algorithm: isSimple ? o.algorithm : advAlgorithm,
      imageMaxDistance: isSimple ? sp.imageMaxDistance : advImageMaxDistance,
      rotationInvariant: isSimple ? o.rotationInvariant : advRotationInvariant,
      aspectTolerance: isSimple ? sp.aspectTolerance : advAspectTolerance / 100,
      colorTolerance: isSimple ? o.colorTolerance : advColorTolerance,
      sizeTolerancePct: o.sizeTolerancePct,
      videoMaxDistance: isSimple ? sp.videoMaxDistance : advVideoMaxDistance,
      videoMinMatch: isSimple ? sp.videoMinMatch : o.videoMinMatch / 100,
      durationToleranceS: o.durationToleranceS,
      durationTolerancePct: o.durationTolerancePct,
      videoSizeTolerancePct: o.videoSizeTolerancePct,
      alignment: isSimple ? o.alignment : advAlignment,
      ignoreFlatFrames: o.ignoreFlatFrames,
      flatThreshold: o.flatThreshold,
      aiBand: o.aiVerify ? o.aiBand : 0,
      confirmed,
      rejected,
      keepRules: o.keepRules,
      preferredFolders: o.preferredFolders,
      ultraFast: o.ultraFast,
    };
  }

  async function run() {
    if (!sources.length) return toasts.show(t('sources.none'), 'error');
    const id = newJob('dup');
    job = id;
    result = null;
    aiUsage = null;
    const o = toolValues(settings.value, 'duplicates');
    try {
      await indexSources(id, sources, {
        kinds: [o.images && 'image', o.videos && 'video'].filter(Boolean) as string[],
        // UltraFast: fewer frames per video signature (new videos only – existing ones stay cached).
        frames: o.ultraFast ? Math.min(o.frames, 6) : o.frames,
        skipStart: o.skipStart,
        skipEnd: o.skipEnd,
        recursive: o.recursive,
      });
      let r = await api.call<Result>('duplicates_find', { job: id, options: options(o) });
      if (o.aiVerify && r.uncertain.length && !cancelled.has(id)) {
        const confirmed: [number, number][] = [];
        const rejected: [number, number][] = [];
        const usage: Usage = { tokensIn: 0, tokensOut: 0, requests: 0, cached: 0, providers: [] };
        let done = 0;
        let fatal: unknown = null;
        await runPool(
          r.uncertain,
          aiWorkers(settings.value.ai, 'verify'),
          async (p) => {
            await yieldUI();
            jobs.local(id, 'aiVerify', done, r.uncertain.length, p.a.path);
            try {
              const image = await pairImage(p.a, p.b, settings.value.ai.imageMaxSide, settings.value.ai.jpegQuality);
              const v = await withPermission(() => api.call<{ same: boolean; confidence: number; usage: Usage }>('ai_verify_pair', { image, kind: p.a.kind }));
              (v.same ? confirmed : rejected).push([p.a.id, p.b.id]);
              usage.tokensIn += v.usage.tokensIn;
              usage.tokensOut += v.usage.tokensOut;
              usage.requests += v.usage.requests;
              usage.cached += v.usage.cached;
              for (const pr of v.usage.providers) if (!usage.providers.includes(pr)) usage.providers.push(pr);
            } catch (e) {
              fatal = e;
            } finally {
              done++;
            }
          },
          () => cancelled.has(id) || fatal !== null,
        );
        if (fatal) toasts.error(fatal);
        aiUsage = usage;
        r = await api.call<Result>('duplicates_find', { job: id, options: options(o, confirmed, rejected) });
      }
      result = r;
      remove = Object.fromEntries(r.groups.flatMap((g) => g.items.map((i) => [i.media.id, !i.keep])));
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  function setKeeper(g: Group, id: number) {
    for (const i of g.items) remove[i.media.id] = i.media.id !== id;
  }

  /** The file the user keeps in [g]: the first not marked for removal, else the suggested keeper. */
  function currentKeeper(g: Group): number {
    return (g.items.find((i) => !remove[i.media.id]) ?? g.items.find((i) => i.keep) ?? g.items[0]).media.id;
  }

  function selectAll(val: boolean) {
    if (!val) {
      remove = {};
    } else {
      // H2: "select all" keeps the keeper the user picked instead of resetting it to the suggestion.
      const map: Record<number, boolean> = {};
      for (const g of result?.groups ?? []) {
        const keep = currentKeeper(g);
        for (const it of g.items) {
          map[it.media.id] = it.media.id !== keep;
        }
      }
      remove = map;
    }
  }

  /** H2: the checkbox can never mark the last kept file of a group. */
  function setRemove(g: Group, id: number, value: boolean) {
    if (value && g.items.every((i) => i.media.id === id || remove[i.media.id])) {
      toasts.show(t('dup.keepOne'));
      remove = { ...remove };
      return;
    }
    remove[id] = value;
  }

  function isGroupAllSelected(g: Group) {
    const dups = g.items.filter((i) => !i.keep);
    return dups.length > 0 && dups.every((i) => remove[i.media.id]);
  }

  function toggleGroup(g: Group) {
    const all = isGroupAllSelected(g);
    const keep = currentKeeper(g);
    for (const i of g.items) {
      if (i.media.id !== keep) {
        remove[i.media.id] = !all;
      }
    }
  }

  async function apply(op: 'trash' | 'move') {
    if (!result || !selected.length) return;
    // Last line of defence: no group may lose all of its files.
    if (result.groups.some((g) => g.items.every((i) => remove[i.media.id]))) {
      toasts.show(t('dup.keepOne'));
      return;
    }
    let dst: string | null = null;
    if (op === 'move') {
      if (platform.mobile) return toasts.show(t('dup.moveDesktopOnly'));
      const d = await dialogOpen({ directory: true, title: t('dup.moveTarget') });
      if (!d || Array.isArray(d)) return;
      dst = d;
    }
    const ok = await dialogs.ask({
      icon: op === 'trash' ? 'delete' : 'drive_file_move',
      title: t(op === 'trash' ? 'dup.confirmTrashTitle' : 'dup.confirmMoveTitle', { n: selected.length }),
      body: t(op === 'trash' ? 'dup.confirmTrashBody' : 'dup.confirmMoveBody', { size: i18n.bytes(selectedBytes) }),
      confirm: t(op === 'trash' ? 'dup.trash' : 'dup.move'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    const items = result.groups.flatMap((g) => g.items).filter((i) => remove[i.media.id]);
    try {
      const sep = dst?.includes('\\') ? '\\' : '/';
      const res = await withPermission(() =>
        api.filesApply(items.map((i) => ({ op, src: i.media.path, dst: dst ? `${dst}${sep}${i.media.path.split(/[\\/]/).pop()}` : undefined }))),
      );
      toasts.show(t('common.doneN', { n: res.ok }) + (res.failed.length ? ` · ${t('common.failedN', { n: res.failed.length })}` : ''), res.failed.length ? 'error' : 'success', {
        label: t('common.undo'),
        run: () => api.undo(res.batch).then((u) => toasts.show(t('common.undoneN', { n: u.ok }), 'success')),
      });
      // Files that could not be trashed or moved stay in their group.
      const gone = removedIds(items, res.failed, (i) => i.media.path, (i) => i.media.id);
      result.groups = result.groups.map((g) => ({ ...g, items: g.items.filter((i) => !gone.has(i.media.id)) })).filter((g) => g.items.length > 1);
      remove = {};
    } catch (e) {
      toasts.error(e);
    }
  }

  const fmtDist = (d: number) => (d < 0 ? 'AI' : d === 0 ? '=' : `Δ ${i18n.number(d, 1)}`);
</script>

<ToolPage tool="duplicates" icon="content_copy">
  <SourcePicker bind:sources tool="duplicates" />
  {#if settings.value.tools.duplicates.aiVerify}
    <AiFlow stages={[{ stage: 'verify', sends: ['flow.send.pairThumb', 'flow.send.noNames'] }]} />
  {/if}

  <PermissionGate perms={[...(settings.value.tools.duplicates.aiVerify ? aiPermissions(settings.value.ai, [{ stage: 'verify', images: true }]) : []), 'deleteFiles', 'modifyFiles']} />

  <section class="card">
    <div class="row between" style="margin-bottom: 12px; align-items: center">
      <div class="row" style="gap: 8px; align-items: center">
        <Icon name="tune" />
        <span class="title-m">{t('dup.similarity')}</span>
      </div>
      <div class="segmented" role="radiogroup">
        <button role="radio" aria-checked={searchMode === 'simple'} class:on={searchMode === 'simple'} onclick={() => (searchMode = 'simple')}>
          {t('dup.simple')}
        </button>
        <button role="radio" aria-checked={searchMode === 'advanced'} class:on={searchMode === 'advanced'} onclick={() => (searchMode = 'advanced')}>
          {t('dup.advanced')}
        </button>
      </div>
    </div>

    {#if searchMode === 'simple'}
      <div class="stack" style="gap: 12px">
        <div class="stack" style="gap: 4px">
          <div class="row between body-m">
            <span><strong>{t('dup.similarity')}:</strong> {similarity} %</span>
            <span class="badge" class:ok={similarity >= 95}>{getSimilarityDescription(similarity)}</span>
          </div>
          <md-slider
            labeled
            min="70"
            max="100"
            step="1"
            value={similarity}
            oninput={(e: Event) => (similarity = Number((e.target as any).value))}
            style="width: 100%"
          ></md-slider>
          <div class="row between body-s muted" style="margin-top: -4px">
            {#each [70, 80, 90, 95, 100] as pct (pct)}<span>{pct}% ({t(`ui.dup.scale${pct}`)})</span>{/each}
          </div>
        </div>

        <div class="presets-grid">
          {#each PRESETS as p (p.pct)}
            <button
              class="preset-card"
              class:active={similarity === p.pct}
              onclick={() => (similarity = p.pct)}
            >
              <div class="preset-card-top">
                <div class="preset-icon-wrap" class:active={similarity === p.pct}>
                  <Icon name={p.icon} size={20} />
                </div>
                <div class="preset-meta grow">
                  <div class="row between" style="align-items: center">
                    <span class="preset-label">{t(p.label)}</span>
                    <span class="preset-pct">{p.pct}%</span>
                  </div>
                </div>
              </div>
              <span class="preset-sub muted">{p.pct}% – {t(p.sub)}</span>
            </button>
          {/each}
        </div>
      </div>
    {:else}
      <div class="stack" style="gap: 12px">
        <div class="row" style="gap: 16px; flex-wrap: wrap">
          <label class="row body-m">
            <md-switch selected={advExactOnly} onchange={(e: Event) => (advExactOnly = (e.target as any).selected)}></md-switch>
            <span>{t('dup.exactOnly')}</span>
          </label>
          <label class="row body-m">
            <md-switch selected={advRotationInvariant} onchange={(e: Event) => (advRotationInvariant = (e.target as any).selected)}></md-switch>
            <span>{t('dup.rotation')}</span>
          </label>
        </div>

        <div class="grid-2">
          <div class="stack" style="gap: 4px">
            <label class="body-m"><strong>{t('dup.imageDistance')}:</strong> {advImageMaxDistance}</label>
            <md-slider disabled={advExactOnly} min="0" max="32" step="1" labeled value={advImageMaxDistance} oninput={(e: Event) => (advImageMaxDistance = Number((e.target as any).value))}></md-slider>
          </div>
          <div class="stack" style="gap: 4px">
            <label class="body-m"><strong>{t('dup.videoDistance')}:</strong> {advVideoMaxDistance}</label>
            <md-slider disabled={advExactOnly} min="0" max="32" step="1" labeled value={advVideoMaxDistance} oninput={(e: Event) => (advVideoMaxDistance = Number((e.target as any).value))}></md-slider>
          </div>
          <div class="stack" style="gap: 4px">
            <label class="body-m"><strong>{t('dup.aspectTol')}:</strong> {advAspectTolerance} %</label>
            <md-slider disabled={advExactOnly} min="0" max="50" step="0.5" labeled value={advAspectTolerance} oninput={(e: Event) => (advAspectTolerance = Number((e.target as any).value))}></md-slider>
          </div>
          <div class="stack" style="gap: 4px">
            <label class="body-m"><strong>{t('dup.colorTol')}:</strong> {advColorTolerance}</label>
            <md-slider min="0" max="255" step="5" labeled value={advColorTolerance} oninput={(e: Event) => (advColorTolerance = Number((e.target as any).value))}></md-slider>
          </div>
        </div>
      </div>
    {/if}
  </section>

  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name="search" />{t('dup.run')}</md-filled-button>
    <InfoTip key="dupRun" />
    {#if !platform.hasFfmpeg}<span class="badge"><Icon name="info" />{t('common.noFfmpeg')}</span>{/if}
  </div>
  <JobProgress {job} label={t('dup.searching')} />

  {#if result}
    <section class="card" data-tour="results">
      <div class="row between">
        <div class="row" style="gap: 24px">
          <div><div class="title-l">{result.groups.length}</div><div class="body-s muted">{t('dup.groups')}</div></div>
          <div><div class="title-l">{i18n.bytes(result.reclaimable)}</div><div class="body-s muted">{t('dup.reclaimable')}</div></div>
          <div><div class="title-l">{i18n.number(result.compared)}</div><div class="body-s muted">{t('dup.compared')}</div></div>
        </div>
        <div class="segmented" role="radiogroup">
          {#each ['all', 'image', 'video'] as f (f)}
            <button role="radio" aria-checked={filter === f} class:on={filter === f} onclick={() => (filter = f as typeof filter)}>{t(`dup.filter.${f}`)}</button>
          {/each}
        </div>
      </div>
      {#if result.missingSignatures}<div class="notice body-s" style="margin-top: 8px"><Icon name="warning" />{t('dup.missing', { n: result.missingSignatures })}</div>{/if}
      {#if aiUsage}<div class="notice info body-s" style="margin-top: 8px"><Icon name="neurology" />{t('ai.usage', { req: aiUsage.requests, tin: aiUsage.tokensIn, tout: aiUsage.tokensOut, cached: aiUsage.cached })} · {aiUsage.providers.join(', ')}</div>{/if}
      {#if result.groups.length}
        <div class="row" style="margin-top: 12px; flex-wrap: wrap; gap: 8px; align-items: center">
          <InfoTip key="dupKeep" /><span class="grow body-m">{t('dup.selected', { n: selected.length, size: i18n.bytes(selectedBytes) })}</span>
          <md-filled-tonal-button onclick={() => selectAll(true)}><Icon slot="icon" name="select_all" />{t('common.selectAll')}</md-filled-tonal-button>
          <md-outlined-button onclick={() => selectAll(false)}><Icon slot="icon" name="deselect" />{t('common.deselectAll')}</md-outlined-button>
          <md-outlined-button onclick={() => (remove = Object.fromEntries(result!.groups.flatMap((g) => g.items.map((i) => [i.media.id, !i.keep]))))}>{t('dup.selectSuggested')}</md-outlined-button>
          <md-filled-tonal-button disabled={!selected.length} onclick={() => apply('move')}><Icon slot="icon" name="drive_file_move" />{t('dup.move')}</md-filled-tonal-button>
          <md-filled-button disabled={!selected.length} onclick={() => apply('trash')}><Icon slot="icon" name="delete" />{t('dup.trash')}</md-filled-button>
        </div>
      {:else}
        <div class="empty"><Icon name="verified" /><span>{t('dup.none')}</span></div>
      {/if}
    </section>

    {#each groups.slice(0, shown) as g, gi (gi + ':' + g.items[0]?.media.id)}
      <article class="card">
        <div class="row" style="margin-bottom: 8px; align-items: center">
          <span class="badge ok"><Icon name={g.kind === 'video' ? 'movie' : 'image'} />{g.items.length}×</span>
          {#if g.exact}<span class="badge ok"><Icon name="drag_handle" />{t('dup.exact')}</span>{:else}<span class="badge"><Icon name="compare" />{t('dup.similar')}</span>{/if}
          {#if g.aiConfirmed}<span class="badge"><Icon name="neurology" />{t('dup.aiConfirmed')}</span>{/if}
          <span class="grow"></span>
          <span class="body-s muted" style="margin-right: 8px">{t('dup.saves', { size: i18n.bytes(g.reclaimable) })}</span>
          <md-text-button onclick={() => toggleGroup(g)}>
            <Icon slot="icon" name={isGroupAllSelected(g) ? 'deselect' : 'select_all'} />
            {isGroupAllSelected(g) ? (t('common.deselectAll')) : (t('common.selectAll'))}
          </md-text-button>
        </div>
        <div class="thumbs" style="grid-template-columns: repeat(auto-fill, minmax(180px, 1fr))">
          {#each g.items as it (it.media.id)}
            <div class="stack" style="gap: 4px">
              <MediaThumb path={it.media.path} kind={it.media.kind} selected={!remove[it.media.id]} onclick={() => setKeeper(g, it.media.id)}>
                {#snippet corner()}
                  {#if !remove[it.media.id]}<span class="badge ok"><Icon name="star" />{t('dup.keep')}</span>{:else}<span class="badge warn"><Icon name="delete" /></span>{/if}
                {/snippet}
                {it.media.width && it.media.height ? `${it.media.width}×${it.media.height} · ` : ''}{i18n.bytes(it.media.size)}
              </MediaThumb>
              <label class="row body-s" style="flex-wrap: nowrap; cursor: pointer">
                <md-checkbox aria-label={t('dup.markRemove')} checked={!!remove[it.media.id]} onchange={(e: Event) => setRemove(g, it.media.id, (e.target as any).checked)}></md-checkbox>
                <span class="ellipsis grow" title={it.media.path}>{it.media.path.split(/[\\/]/).pop()}</span>
              </label>
              <div class="body-s muted row" style="gap: 6px">
                <span>{fmtDist(it.distance)}</span>
                {#if it.sizeDeltaPct}<span>{it.sizeDeltaPct > 0 ? '+' : ''}{i18n.number(it.sizeDeltaPct, 1)} %</span>{/if}
                {#if it.media.duration}<span>{i18n.duration(it.media.duration)}</span>{/if}
                <span>{it.media.takenAt ? i18n.takenDate(it.media.takenAt) : i18n.date(it.media.mtime)}</span>
                {#if !platform.mobile}
                  <button class="chip" style="height: 24px; padding: 0 6px" aria-label={t('common.reveal')} onclick={() => revealItemInDir(it.media.path)}><Icon name="folder_open" size={16} /></button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </article>
    {/each}
    {#if groups.length > shown}
      <md-outlined-button onclick={() => (shown += 30)}>{t('common.showMore', { n: groups.length - shown })}</md-outlined-button>
    {/if}
  {/if}
</ToolPage>

<style>
  .presets-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 8px;
  }
  .preset-card-top {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .preset-icon-wrap {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-surface-container-high, rgba(0,0,0,0.06));
    color: var(--md-sys-color-primary, #6750a4);
    flex-shrink: 0;
  }
  .preset-icon-wrap.active {
    background: var(--md-sys-color-primary, #6750a4);
    color: var(--md-sys-color-on-primary, #ffffff);
  }
  .preset-card {
    all: unset;
    cursor: pointer;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--md-sys-color-surface-container);
    border: 1px solid var(--md-sys-color-outline-variant);
    transition: all 0.15s ease;
  }
  .preset-card:hover {
    background: var(--md-sys-color-surface-container-high);
  }
  .preset-card.active {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border-color: var(--md-sys-color-primary);
  }
  .preset-label {
    font-weight: 600;
    font-size: 14px;
  }
  .preset-pct {
    font-size: 12px;
    font-weight: bold;
    opacity: 0.8;
  }
  .preset-sub {
    font-size: 12px;
  }
  .grid-2 {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 12px;
  }
</style>
