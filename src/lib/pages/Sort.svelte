<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { UnsupportedImageError } from '../services/imageDecode';
  import { openDialog as dialogOpen } from '../services/dialog';
  import { api, type MediaItem, type Planned, type Usage } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { aiImage, yieldUI } from '../services/media';
  import { estimateCategorize, estimateDescribe } from '../services/estimate';
  import { aiPermissions, aiWorkers, routeFor, runPool } from '../services/route';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import AiFlow from '../components/AiFlow.svelte';
  import FileBrowser from '../components/FileBrowser.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let items = $state<MediaItem[]>([]);
  let categories = $state<string[]>([]);
  let newCat = $state('');
  let target = $state('');
  let plan = $state<Planned[] | null>(null);
  let usage = $state<Usage>({ tokensIn: 0, tokensOut: 0, requests: 0, cached: 0, providers: [] });
  let browse = $state(false);

  const o = $derived(toolValues(settings.value, 'sort'));
  const aiLang = $derived(settings.value.ai.language === 'auto' ? i18n.lang : settings.value.ai.language);
  const analysed = $derived(items.filter((m) => m.caption).length);
  const folders = $derived.by(() => {
    const m = new Map<string, number>();
    for (const p of plan ?? []) {
      const dir = p.dst.slice(target.length).split(/[\\/]/).slice(1, -1).join('/') || '.';
      m.set(dir, (m.get(dir) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  });

  function addUsage(u: Usage) {
    usage.tokensIn += u.tokensIn;
    usage.tokensOut += u.tokensOut;
    usage.requests += u.requests;
    usage.cached += u.cached;
    for (const p of u.providers) if (!usage.providers.includes(p)) usage.providers.push(p);
  }

  async function step<T>(prefix: string, fn: (id: string) => Promise<T>): Promise<T | undefined> {
    const id = newJob(prefix);
    job = id;
    try {
      return await fn(id);
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function load() {
    await step('idx', async (id) => {
      const r = await indexSources(id, sources, { signatures: true, recursive: o.recursive });
      items = await api.mediaList({ ids: r.ids });
      plan = null;
    });
  }

  async function analyse() {
    let todo = items.filter((m) => !m.caption);
    if (!todo.length) return toasts.show(t('sort.allAnalysed'), 'success');
    // UltraFast: near-identical photos (bursts, re-saves) are described once; the
    // description is copied to the rest of the group.
    const copies = new Map<number, MediaItem[]>();
    if (o.ultraFast) {
      const groups = await api.call<number[][]>('media_similar_groups', { ids: todo.map((m) => m.id), maxDistance: 3 });
      const byId = new Map(todo.map((m) => [m.id, m]));
      const skip = new Set<number>();
      for (const g of groups) {
        const [rep, ...rest] = g;
        copies.set(rep, rest.map((id) => byId.get(id)!).filter(Boolean));
        rest.forEach((id) => skip.add(id));
      }
      todo = todo.filter((m) => !skip.has(m.id));
    }
    const saved = items.filter((m) => !m.caption).length - todo.length;
    const vision = routeFor(settings.value.ai, 'vision')[0];
    if (vision && !vision.visionModel && vision.kind !== 'anthropic') toasts.show(t('sort.noVisionModel', { provider: vision.name }), 'error');
    const est = estimateDescribe(todo.length, o.imageMaxSide, vision);
    const workers = aiWorkers(settings.value.ai, 'vision');
    const ok = await dialogs.ask({
      icon: 'neurology',
      title: t('sort.analyseTitle', { n: todo.length }),
      body: t('ai.estimate', { req: est.requests, tin: i18n.number(est.tokensIn), tout: i18n.number(est.tokensOut), cost: est.cost ? `≈ $${est.cost.toFixed(3)}` : t('ai.free') }) +
        '\n\n' + t('sort.analyseBody', { provider: vision?.name ?? '–', side: o.imageMaxSide }) +
        (saved ? '\n\n' + t('ultra.sortSaved', { n: saved }) : '') +
        (workers > 1 ? '\n\n' + t('double.parallelNote', { n: workers }) : ''),
      confirm: t('sort.analyse'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    let failed = 0;
    let firstError = '';
    let skipped = 0;
    let firstSkipped = '';
    let done = 0;
    await step('ai', async (id) => {
      let fatal: unknown = null;
      const stop = () => cancelled.has(id) || fatal !== null;
      await runPool(
        todo,
        workers,
        async (m) => {
          await yieldUI();
          jobs.local(id, 'describe', done, todo.length, m.path, m.path);
          try {
            const image = await aiImage(m.path, m.kind, o.imageMaxSide, settings.value.ai.jpegQuality, o.sheetFrames, m.duration);
            const d = await withPermission(() =>
              api.call<{ caption: string; tags: string[]; usage: Usage }>('ai_describe', {
                id: m.id,
                images: [image],
                options: { lang: aiLang, ocr: o.ocr, landmarks: o.landmarks, people: true, maxTags: o.maxTags, frames: o.sheetFrames, includeFilename: o.includeFilename },
              }),
            );
            addUsage(d.usage);
            m.caption = d.caption;
            m.tags = d.tags;
            const same = copies.get(m.id);
            if (same?.length) {
              await api.call('media_copy_description', { from: m.id, to: same.map((x) => x.id) });
              for (const x of same) (x.caption = d.caption), (x.tags = d.tags);
            }
            if (settings.value.ai.maxTokensPerJob && usage.tokensIn + usage.tokensOut > settings.value.ai.maxTokensPerJob) {
              toasts.show(t('ai.budgetReached'), 'error');
              fatal = false;
            }
          } catch (e) {
            if (/^(Error: )?Permission/.test(String(e)) || /provider|HTTP|connect/i.test(String(e))) fatal = e;
            else if (e instanceof UnsupportedImageError) {
              skipped++;
              firstSkipped ||= `${m.path.split(/[\\/]/).pop()} (${e.format.toUpperCase()})`;
            } else {
              failed++;
              firstError ||= String((e as Error)?.message ?? e);
            }
          } finally {
            done++;
            jobs.local(id, 'describe', done, todo.length, m.path, m.path);
          }
        },
        stop,
      );
      if (fatal) throw fatal;
      if (o.geocode) {
        await withPermission(() => api.call('geo_reverse', { job: id, ids: items.map((m) => m.id), lang: aiLang }));
      }
      items = await api.mediaList({ ids: items.map((m) => m.id) });
    });
    if (skipped) toasts.show(t('persons.skippedFormat', { n: skipped, example: firstSkipped }), 'info');
    if (failed) toasts.show(t('persons.failedFiles', { n: failed, error: firstError }), 'error');
  }

  async function propose() {
    await step('tax', async () => {
      const r = await withPermission(() =>
        api.call<{ categories: string[]; usage: Usage }>('ai_taxonomy', { options: { ids: items.map((m) => m.id), count: o.categoryCount, lang: aiLang, hint: o.hint, sample: 200 } }),
      );
      addUsage(r.usage);
      categories = r.categories;
    });
  }

  async function categorize() {
    const cats = o.categoriesMode === 'custom' ? o.customCategories : categories;
    if (!cats.length) return toasts.show(t('sort.noCategories'), 'error');
    const est = estimateCategorize(items.length, o.batchSize, cats.length, routeFor(settings.value.ai, 'reason')[0]);
    toasts.show(t('ai.estimate', { req: est.requests, tin: i18n.number(est.tokensIn), tout: i18n.number(est.tokensOut), cost: est.cost ? `≈ $${est.cost.toFixed(4)}` : t('ai.free') }));
    await step('cat', async (id) => {
      const r = await withPermission(() =>
        api.call<{ assigned: Record<string, string>; skipped: number[]; usage: Usage }>('ai_categorize', {
          job: id,
          options: { ids: items.map((m) => m.id), categories: cats, allowOther: o.allowOther, otherLabel: o.unknown, batch: o.batchSize, lang: aiLang, overwrite: true },
        }),
      );
      addUsage(r.usage);
      items = await api.mediaList({ ids: items.map((m) => m.id) });
      if (r.skipped.length) toasts.show(t('sort.skipped', { n: r.skipped.length }));
    });
  }

  async function chooseTarget() {
    if (platform.mobile) return (browse = true);
    const d = await dialogOpen({ directory: true, title: t('sort.target') });
    if (d && !Array.isArray(d)) target = d;
  }

  async function preview() {
    if (!target) return toasts.show(t('sort.chooseTarget'), 'error');
    plan = await api.call<Planned[]>('sort_plan', { options: { ids: items.map((m) => m.id), targetDir: target, template: o.template, unknown: o.unknown, keepName: o.keepName } });
  }

  async function apply() {
    if (!plan) return;
    const ok = await dialogs.ask({
      icon: 'folder_copy',
      title: t('sort.applyTitle', { n: plan.length }),
      body: t(o.mode === 'move' ? 'sort.applyMove' : 'sort.applyCopy', { target }),
      confirm: t('common.apply'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    await step('apply', async () => {
      const res = await withPermission(() => api.filesApply(plan!.map((p) => ({ op: o.mode, src: p.src, dst: p.dst }))));
      toasts.show(t('common.doneN', { n: res.ok }) + (res.failed.length ? ` · ${t('common.failedN', { n: res.failed.length })}` : ''), res.failed.length ? 'error' : 'success', {
        label: t('common.undo'),
        run: () => api.undo(res.batch).then((u) => toasts.show(t('common.undoneN', { n: u.ok }), 'success')),
      });
      plan = null;
    });
  }
</script>

<ToolPage tool="sort" icon="auto_awesome_motion" attribution={o.geocode ? t('legal.osmAttribution') : undefined}>
  <SourcePicker bind:sources tool="sort" />
  {#if o.useAi}
    <AiFlow
      stages={[
        { stage: 'vision', sends: ['flow.send.thumb', 'flow.send.sheet', o.includeFilename ? 'flow.send.filename' : 'flow.send.noNames'] },
        { stage: 'reason', sends: ['flow.send.captions', 'flow.send.categoryList'] },
      ]}
    />
  {/if}

  <PermissionGate
    perms={[
      ...(o.useAi ? aiPermissions(settings.value.ai, [{ stage: 'vision', images: true, filenames: o.includeFilename }, { stage: 'reason' }]) : []),
      ...(o.geocode ? ['network', 'internetLookup', 'sendGps'] : []),
      ...(o.mode === 'move' ? ['modifyFiles'] : []),
    ]}
  />
  <section class="card" data-tour="run">
    <div class="card-head"><Icon name="checklist" /><h2>{t('sort.steps')}</h2></div>
    <ol class="stack" style="padding-inline-start: 20px; margin: 0">
      <li class="row between">
        <span>{t('sort.step1')} <InfoTip key="index" /> {#if items.length}<span class="badge ok">{items.length}</span>{/if}</span>
        <md-filled-tonal-button disabled={!!job || !sources.length} onclick={load}><Icon slot="icon" name="manage_search" />{t('sort.load')}</md-filled-tonal-button>
      </li>
      {#if o.useAi}
        <li class="row between">
          <span>{t('sort.step2')} <InfoTip key="describe" /> {#if items.length}<span class="badge">{analysed}/{items.length}</span>{/if}</span>
          <md-filled-tonal-button disabled={!!job || !items.length} onclick={analyse}><Icon slot="icon" name="neurology" />{t('sort.analyse')}</md-filled-tonal-button>
        </li>
      {/if}
      {#if o.categoriesMode !== 'none'}
        <li class="stack" data-tour="categories">
          <div class="row between">
            <span>{t('sort.step3')} <InfoTip key="categories" /></span>
            {#if o.categoriesMode === 'auto'}
              <md-filled-tonal-button disabled={!!job || !analysed} onclick={propose}><Icon slot="icon" name="category" />{t('sort.propose', { n: o.categoryCount })}</md-filled-tonal-button>
            {/if}
          </div>
          <div class="row">
            {#each o.categoriesMode === 'custom' ? o.customCategories : categories as c, i (c + i)}
              <span class="chip tonal"><span>{c}</span>
                {#if o.categoriesMode === 'auto'}<button aria-label={t('common.remove')} onclick={() => (categories = categories.filter((_, k) => k !== i))}><Icon name="close" size={16} /></button>{/if}</span>
            {/each}
            {#if o.categoriesMode === 'auto' && categories.length}
              <md-outlined-text-field style="width: 180px" placeholder={t('common.addItem')} value={newCat} oninput={(e: Event) => (newCat = (e.target as any).value)}
                onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && newCat.trim() && ((categories = [...categories, newCat.trim()]), (newCat = ''))}></md-outlined-text-field>
            {/if}
          </div>
          <div class="row end">
            <md-filled-tonal-button disabled={!!job || !analysed} onclick={categorize}><Icon slot="icon" name="label" />{t('sort.categorize')}</md-filled-tonal-button>
          </div>
        </li>
      {/if}
      <li class="stack">
        <div class="row between">
          <span>{t('sort.step4')} <InfoTip key="sortApply" /></span>
          <div class="row">
            <md-outlined-button onclick={chooseTarget}><Icon slot="icon" name="folder" />{target ? target.split(/[\\/]/).pop() : t('sort.target')}</md-outlined-button>
            <md-filled-button disabled={!!job || !items.length || !target} onclick={preview}><Icon slot="icon" name="preview" />{t('sort.preview')}</md-filled-button>
          </div>
        </div>
        <span class="body-s muted">{t('sort.templateIs')} <code>{o.template}</code></span>
      </li>
    </ol>
  </section>

  <JobProgress {job} />

  {#if usage.requests}
    <div class="notice info body-s"><Icon name="neurology" />{t('ai.usage', { req: usage.requests, tin: usage.tokensIn, tout: usage.tokensOut, cached: usage.cached })} · {usage.providers.join(', ')}</div>
  {/if}

  {#if plan}
    <section class="card">
      <div class="card-head"><Icon name="account_tree" /><h2>{t('sort.planTitle', { n: plan.length, folders: folders.length })}</h2>
        <md-filled-button onclick={apply}><Icon slot="icon" name="done_all" />{t(o.mode === 'move' ? 'sort.doMove' : 'sort.doCopy')}</md-filled-button></div>
      <table class="data">
        <thead><tr><th>{t('sort.folder')}</th><th>{t('sort.files')}</th></tr></thead>
        <tbody>{#each folders as [f, n] (f)}<tr><td class="mono">{f}</td><td>{n}</td></tr>{/each}</tbody>
      </table>
    </section>
  {/if}

  {#if items.length}
    <details class="card">
      <summary class="title-s" style="cursor: pointer">{t('sort.itemsTable')}</summary>
      <table class="data" style="margin-top: 8px">
        <thead><tr><th>{t('common.file')}</th><th>{t('sort.caption')}</th><th>{t('sort.category')}</th></tr></thead>
        <tbody>
          {#each items.slice(0, 300) as m (m.id)}
            <tr><td class="ellipsis" style="max-width: 220px" title={m.path}>{m.path.split(/[\\/]/).pop()}</td><td>{m.caption ?? '–'}</td><td>{m.category ?? '–'}</td></tr>
          {/each}
        </tbody>
      </table>
    </details>
  {/if}
</ToolPage>

{#if browse}<FileBrowser mode="folders" onclose={() => (browse = false)} onpick={(p) => ((target = p[0]), (browse = false))} />{/if}
