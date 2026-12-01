<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { adjust, blobToB64, crop, ctx2d, fromBlob, canvas as mkCanvas, toBlob, toCanvas, unsharp } from '../services/imaging';
  import { cloudRun, encode, removeBackground, saveResult, upscaleImage } from '../services/genTools';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { t } from '../i18n/index.svelte';
  import { TOOL_SETTINGS, toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import MediaThumb from '../components/MediaThumb.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import BeforeAfter from '../components/BeforeAfter.svelte';
  import SettingField from '../components/SettingField.svelte';
  import GenNotice from '../components/GenNotice.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';

  const o = $derived(toolValues(settings.value, 'editor'));
  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let items = $state<MediaItem[]>([]);
  let loading = $state(false);
  let selected = $state<MediaItem | null>(null);
  let history = $state<HTMLCanvasElement[]>([]);
  let pos = $state(-1);
  let originalUrl = $state('');
  let currentUrl = $state('');
  let compare = $state(false);
  let job = $state<string | null>(null);
  let tab = $state<'adjust' | 'ai'>('ai');
  let prompt = $state('');
  let view: HTMLCanvasElement | undefined = $state();
  /** Result of the last operation, shown next to the current state until kept or discarded. */
  let proposal = $state<{ c: HTMLCanvasElement; url: string; kind: string } | null>(null);
  const confirm = $derived(settings.value.general?.confirmResults !== false);

  const NEUTRAL = { brightness: 1, contrast: 1, saturation: 1, rotate: 0, flipH: false, flipV: false, filter: 'none' };
  let adj = $state({ ...NEUTRAL });
  let aspect = $state('free');
  const dirty = $derived(JSON.stringify(adj) !== JSON.stringify(NEUTRAL) || aspect !== 'free');
  const current = $derived(pos >= 0 ? history[pos] : undefined);
  const SUGGESTIONS = ['sky', 'film', 'watercolor', 'remove', 'light', 'portrait'] as const;
  const FILTERS = ['none', 'vivid', 'warm', 'cool', 'sepia', 'bw'] as const;
  const ASPECTS = ['free', '1:1', '4:3', '3:2', '16:9', '9:16'] as const;
  const engineDefs = $derived(TOOL_SETTINGS.editor.filter((d) => d.path === 'tools.editor.engine' || d.path === 'tools.editor.provider'));

  let isDragging = $state(false);

  async function load() {
    loading = true;
    const id = newJob('editor');
    try {
      const r = await indexSources(id, sources, { signatures: false, recursive: settings.value.scan.recursive });
      items = (await api.mediaList({ ids: r.ids })).filter((m) => m.kind === 'image').slice(0, 300);
      if (!items.length) toasts.show(t('gen.noImages'), 'info');
      else if (!selected) open(items[0]);
    } catch (e) {
      toasts.error(e);
    } finally {
      jobs.clear(id);
      loading = false;
    }
  }

  async function openFile(file: File) {
    dropProposal();
    const dummyMedia: MediaItem = {
      id: Date.now(),
      path: file.name,
      kind: 'image',
      ext: file.name.split('.').pop() ?? 'jpg',
      size: file.size,
      mtime: Date.now(),
      hasSig: false,
      tags: [],
    };
    selected = dummyMedia;
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, o.maxSide / Math.max(bmp.width, bmp.height));
    const c = mkCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
    ctx2d(c).drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();

    history = [c];
    pos = 0;
    adj = { ...NEUTRAL };
    aspect = 'free';
    setCurrentUrl('');
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    originalUrl = URL.createObjectURL(await toBlob(c, 'image/jpeg', 0.9));
    currentUrl = originalUrl;
  }

  function handleFileSelect(e: Event) {
    const input = e.target as HTMLInputElement;
    if (input.files?.[0]) {
      openFile(input.files[0]);
    }
  }

  function handleDrop(e: DragEvent) {
    if (e.dataTransfer?.files?.[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        openFile(file);
      }
    }
  }

  async function open(m: MediaItem) {
    dropProposal();
    selected = m;
    const c = await toCanvas(m.path, 'image', o.maxSide);
    history = [c];
    pos = 0;
    adj = { ...NEUTRAL };
    aspect = 'free';
    setCurrentUrl('');
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    originalUrl = URL.createObjectURL(await toBlob(c, 'image/jpeg', 0.9));
    currentUrl = originalUrl;
    requestAnimationFrame(() => document.querySelector('.editor-stage')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // Live preview of the pending adjustments.
  $effect(() => {
    if (!view || !current) return;
    const out = crop(adjust(current, adj), aspect);
    const s = Math.min(1, 1600 / Math.max(out.width, out.height));
    view.width = Math.round(out.width * s);
    view.height = Math.round(out.height * s);
    view.getContext('2d')!.drawImage(out, 0, 0, view.width, view.height);
  });

  /** Replaces the comparison image, releasing the previous object URL. */
  function setCurrentUrl(url: string) {
    if (currentUrl && currentUrl !== originalUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = url;
  }

  async function push(c: HTMLCanvasElement) {
    history = [...history.slice(0, pos + 1), c].slice(-20);
    pos = history.length - 1;
    setCurrentUrl(URL.createObjectURL(await toBlob(c, 'image/png')));
  }

  async function commitAdjust() {
    if (!current) return;
    await push(crop(adjust(current, adj), aspect));
    adj = { ...NEUTRAL };
    aspect = 'free';
  }

  async function step(d: number) {
    pos = Math.max(0, Math.min(history.length - 1, pos + d));
    setCurrentUrl(URL.createObjectURL(await toBlob(history[pos], 'image/png')));
  }

  /** Runs one operation with progress + live preview; the result becomes a new undo step. */
  async function op(kind: string, fn: (ctx: { onStatus: (m: string) => void; onPreview: (c: HTMLCanvasElement) => void; shouldStop: () => boolean }) => Promise<HTMLCanvasElement>) {
    if (!current) {
      toasts.show(t('editor.chooseImage'), 'info');
      return;
    }
    if (dirty) await commitAdjust();
    const id = newJob('editor');
    job = id;
    jobs.local(id, kind, 0, 0, '', selected?.path);
    try {
      const out = await fn({
        onStatus: (m) => jobs.local(id, kind, 0, 0, m),
        onPreview: (c) => jobs.preview(id, c),
        shouldStop: () => cancelled.has(id),
      });
      if (!cancelled.has(id)) {
        if (confirm) {
          dropProposal();
          proposal = { c: out, url: URL.createObjectURL(await toBlob(out, 'image/png')), kind };
        } else await push(out);
      }
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  function dropProposal() {
    if (proposal) URL.revokeObjectURL(proposal.url);
    proposal = null;
  }

  async function acceptProposal() {
    if (!proposal) return;
    const c = proposal.c;
    dropProposal();
    await push(c);
  }

  // UltraFast of the editor: quick actions run without models (border key, classic upscale).
  const bg = () => op('bgremove', (ctx) => removeBackground(current!, { ...toolValues(settings.value, 'bgremove'), background: 'transparent', ultraFast: o.ultraFast }, ctx));
  const up = () => op('upscale', (ctx) => upscaleImage(current!, { ...toolValues(settings.value, 'upscale'), factor: '2', ultraFast: o.ultraFast }, ctx));
  const auto = () => op('enhance', async () => unsharp(adjust(current!, { ...NEUTRAL, contrast: 1.08, saturation: 1.12, brightness: 1.03 }), 0.4));

  function aiEdit() {
    if (!prompt.trim()) return toasts.show(t('editor.needPrompt'), 'info');
    return op('aiEdit', async (ctx) => {
      const c = current!;
      const input = { b64: await blobToB64(await toBlob(c, 'image/png')), type: 'image/png' };
      const extra = o.engine === 'openai' && o.size !== 'auto' ? JSON.stringify({ size: o.size, ...(o.extra ? JSON.parse(o.extra) : {}) }) : o.extra;
      const r = await cloudRun('editor', { ...o, extra }, { image: input, prompt: prompt.trim(), negative: o.negative, vars: { steps: o.steps, cfg: o.cfg, strength: o.strength, checkpoint: o.checkpoint } }, ctx, 'image-edit');
      const res = await fromBlob(r.blob);
      return res.width === c.width && res.height === c.height ? res : scaledKeep(res, c);
    });
  }

  /** Results of models with a fixed output size are fitted back to the original aspect. */
  function scaledKeep(res: HTMLCanvasElement, like: HTMLCanvasElement) {
    const r = like.width / like.height;
    if (Math.abs(res.width / res.height - r) < 0.02) return res;
    let w = res.width;
    let h = w / r;
    if (h > res.height) (h = res.height), (w = h * r);
    const out = mkCanvas(w, h);
    ctx2d(out).drawImage(res, (res.width - w) / 2, (res.height - h) / 2, w, h, 0, 0, w, h);
    return out;
  }

  async function save() {
    if (!current || !selected) return;
    if (proposal) await acceptProposal();
    if (dirty) await commitAdjust();
    try {
      const blob = await encode(history[pos], o.format);
      const path = await saveResult(selected.path, o.suffix, o.format, blob);
      toasts.show(t('editor.saved', { path: path.split(/[\\/]/).pop() ?? '' }), 'success');
    } catch (e) {
      toasts.error(e);
    }
  }


  onDestroy(() => {
    if (job) jobs.cancel(job);
    dropProposal();
  });
</script>

<ToolPage tool="editor" icon="imagesearch_roller">
  <SourcePicker bind:sources tool="editor" onsamples={load} />
  <div class="row">
    <md-filled-tonal-button disabled={loading || !sources.length} onclick={load}><Icon slot="icon" name="photo_library" />{t('editor.load')}</md-filled-tonal-button>
    {#if loading}<md-circular-progress indeterminate style="--md-circular-progress-size: 28px"></md-circular-progress>{/if}
  </div>

  {#if items.length}
    <section class="card" style="padding: 12px">
      <div class="strip" role="listbox" aria-label={t('editor.choose')}>
        {#each items as m (m.id)}
          <div class="strip-item" role="option" aria-selected={selected?.id === m.id}><MediaThumb path={m.path} kind={m.kind} selected={selected?.id === m.id} onclick={() => open(m)} /></div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="editor-stage card rise">
    <div class="row between" style="margin-bottom: 8px">
      {#if current}
        <div class="row" style="gap: 4px">
          <md-icon-button aria-label={t('editor.undo')} title={t('editor.undo')} disabled={pos <= 0} onclick={() => step(-1)}><Icon name="undo" /></md-icon-button>
          <md-icon-button aria-label={t('editor.redo')} title={t('editor.redo')} disabled={pos >= history.length - 1} onclick={() => step(1)}><Icon name="redo" /></md-icon-button>
          <span class="body-s muted">{t('editor.steps', { n: pos })}</span>
        </div>
        <div class="row" style="gap: 8px">
          <label class="row body-m"><md-switch selected={compare} onchange={(e: Event) => (compare = (e.target as any).selected)}></md-switch>{t('compare.label')}</label>
          <md-filled-button onclick={save}><Icon slot="icon" name="save" />{t('editor.save')}</md-filled-button>
        </div>
      {:else}
        <div class="row" style="gap: 8px; align-items: center">
          <Icon name="imagesearch_roller" />
          <span class="title-m">{t('tools.editor.title')}</span>
        </div>
        <div class="row" style="gap: 8px">
          <!-- No <label> around the button: label activation plus click() opened the picker twice (K32). -->
          <span class="btn-picker">
            <input type="file" accept="image/*" style="display: none" onchange={handleFileSelect} />
            <md-filled-tonal-button onclick={(e: MouseEvent) => ((e.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement)?.click()}>
              <Icon slot="icon" name="add_photo_alternate" />{t('editor.chooseImage')}
            </md-filled-tonal-button>
          </span>
        </div>
      {/if}
    </div>

    {#if proposal}
      <div class="proposal pop" role="group" aria-label={t('review.title')}>
        <Icon name="rule" />
        <span class="grow body-m">{t('review.editorAsk', { op: t(`phase.${proposal.kind}`) })}</span>
        <md-filled-button onclick={acceptProposal}><Icon slot="icon" name="check" />{t('review.keep')}</md-filled-button>
        <md-outlined-button onclick={dropProposal}><Icon slot="icon" name="close" />{t('review.discard')}</md-outlined-button>
      </div>
    {/if}

    <div class="editor-grid">
      <div class="canvas-wrap">
        {#if proposal}
          <BeforeAfter before={currentUrl} after={proposal.url} />
        {:else if compare && !dirty && current}
          <BeforeAfter before={originalUrl} after={currentUrl} />
        {:else if current}
          <canvas bind:this={view} class="view"></canvas>
        {:else}
          <div
            class="dropzone-box"
            class:dragging={isDragging}
            role="region"
            aria-label={t('editor.dropzone')}
            ondragover={(e) => { e.preventDefault(); isDragging = true; }}
            ondragleave={() => (isDragging = false)}
            ondrop={(e) => { e.preventDefault(); isDragging = false; handleDrop(e); }}
          >
            <div class="dropzone-icon">
              <Icon name="add_photo_alternate" size={36} />
            </div>
            <div class="title-m" style="margin-top: 10px">{t('editor.dropzone')}</div>
            <p class="body-s muted" style="margin: 4px 0 16px; text-align: center">
              {t('editor.dropPrompt')}
            </p>
            <span>
              <input type="file" accept="image/*" style="display: none" onchange={handleFileSelect} />
              <md-filled-button onclick={(e: MouseEvent) => ((e.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement)?.click()}>
                <Icon slot="icon" name="file_upload" />{t('editor.chooseImage')}
              </md-filled-button>
            </span>
          </div>
        {/if}
      </div>

      <div class="panel">
        <div class="segmented" role="tablist" style="width: 100%">
          <button role="tab" aria-selected={tab === 'ai'} class:on={tab === 'ai'} onclick={() => (tab = 'ai')}><Icon name="auto_awesome" size={18} />{t('editor.tab.ai')}</button>
          <button role="tab" aria-selected={tab === 'adjust'} class:on={tab === 'adjust'} onclick={() => (tab = 'adjust')}><Icon name="tune" size={18} />{t('editor.tab.adjust')}</button>
        </div>

        {#if tab === 'ai'}
          <div class="stack" style="gap: 8px; margin-top: 12px">
            <div class="title-s">{t('editor.quick')}</div>
            <div class="row" style="gap: 8px">
              <md-filled-tonal-button disabled={!!job || !!proposal || !current} onclick={auto}><Icon slot="icon" name="auto_fix_high" />{t('editor.auto')}</md-filled-tonal-button>
              <md-filled-tonal-button disabled={!!job || !!proposal || !current} onclick={bg}><Icon slot="icon" name="background_replace" />{t('editor.removeBg')}</md-filled-tonal-button>
              <md-filled-tonal-button disabled={!!job || !!proposal || !current} onclick={up}><Icon slot="icon" name="hd" />{t('editor.upscale')}</md-filled-tonal-button>
            </div>
            <p class="body-s muted" style="margin: 0">{t('editor.quickHelp')}</p>

            <div class="title-s" style="margin-top: 8px">{t('editor.aiEdit')} <InfoTip key="editorAi" /></div>
            <div class="stack" style="gap: 0">{#each engineDefs as def (def.path)}<SettingField {def} />{/each}</div>

            <textarea
              class="prompt-textarea"
              rows="3"
              bind:value={prompt}
              placeholder={t('editor.prompt')}
            ></textarea>

            <div class="row" style="gap: 6px">
              {#each SUGGESTIONS as s (s)}
                <button class="chip" onclick={() => (prompt = t(`editor.suggest.${s}`))}>
                  <Icon name="lightbulb" size={16} /><span>{t(`editor.suggestLabel.${s}`)}</span>
                </button>
              {/each}
            </div>
            <GenNotice engine={o.engine} images providerId={o.provider} />
            <md-filled-button disabled={!!job || !!proposal || !prompt.trim() || !current} onclick={aiEdit}>
              <Icon slot="icon" name="magic_button" />{t('editor.apply')}
            </md-filled-button>
          </div>
        {:else}
          <div class="stack" style="gap: 4px; margin-top: 12px">
            {#each [['brightness', 'light_mode'], ['contrast', 'contrast'], ['saturation', 'palette']] as [k, icon] (k)}
              <label class="adj-row body-m"><Icon name={icon} size={18} /><span>{t(`editor.${k}`)}</span>
                <md-slider disabled={!current} labeled min="0.3" max="1.7" step="0.01" value={(adj as any)[k]} oninput={(e: Event) => ((adj as any)[k] = Number((e.target as any).value))}></md-slider>
              </label>
            {/each}
            <div class="title-s" style="margin-top: 8px">{t('editor.filter')}</div>
            <div class="row" style="gap: 6px">
              {#each FILTERS as f (f)}
                <button disabled={!current} class="chip" class:tonal={adj.filter === f} onclick={() => (adj.filter = f)}>
                  <span>{t(`editor.filters.${f}`)}</span>
                </button>
              {/each}
            </div>
            <div class="title-s" style="margin-top: 8px">{t('editor.transform')}</div>
            <div class="row" style="gap: 4px">
              <md-icon-button disabled={!current} aria-label={t('editor.rotateLeft')} onclick={() => (adj.rotate -= 90)}><Icon name="rotate_left" /></md-icon-button>
              <md-icon-button disabled={!current} aria-label={t('editor.rotateRight')} onclick={() => (adj.rotate += 90)}><Icon name="rotate_right" /></md-icon-button>
              <md-icon-button disabled={!current} aria-label={t('editor.flipH')} onclick={() => (adj.flipH = !adj.flipH)}><Icon name="flip" /></md-icon-button>
              <md-icon-button disabled={!current} aria-label={t('editor.flipV')} onclick={() => (adj.flipV = !adj.flipV)}><span style="display: inline-flex; transform: rotate(90deg)"><Icon name="flip" /></span></md-icon-button>
            </div>
            <div class="title-s" style="margin-top: 8px">{t('editor.crop')}</div>
            <div class="row" style="gap: 6px">
              {#each ASPECTS as a (a)}
                <button disabled={!current} class="chip" class:tonal={aspect === a} onclick={() => (aspect = a)}>
                  <span>{a === 'free' ? t('editor.free') : a}</span>
                </button>
              {/each}
            </div>
            <div class="row end" style="margin-top: 12px">
              <md-text-button disabled={!dirty || !current} onclick={() => ((adj = { ...NEUTRAL }), (aspect = 'free'))}>{t('common.reset')}</md-text-button>
              <md-filled-tonal-button disabled={!dirty || !current} onclick={commitAdjust}><Icon slot="icon" name="check" />{t('editor.applyAdjust')}</md-filled-tonal-button>
            </div>
          </div>
        {/if}
      </div>
    </div>
    <JobProgress {job} />
  </section>
</ToolPage>

<style>
  .strip { display: grid; grid-auto-flow: column; grid-auto-columns: 96px; gap: 8px; overflow-x: auto; padding-bottom: 4px; scroll-snap-type: x proximity; }
  .strip-item { scroll-snap-align: start; }
  .editor-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 16px; align-items: start; }
  .canvas-wrap { min-width: 0; border-radius: 16px; overflow: hidden; background: var(--checker); display: grid; place-items: center; min-height: 320px; }
  .view { display: block; max-width: 100%; max-height: 70vh; height: auto; }
  .panel { min-width: 0; }
  .prompt-textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 10px 14px;
    border-radius: 12px;
    border: 1px solid var(--md-sys-color-outline-variant);
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface);
    font-family: inherit;
    font-size: 14px;
    line-height: 1.5;
    resize: vertical;
    transition: border-color 0.2s, box-shadow 0.2s;
  }
  .prompt-textarea:focus {
    outline: none;
    border-color: var(--md-sys-color-primary);
    box-shadow: 0 0 0 1px var(--md-sys-color-primary);
  }
  .dropzone-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 32px 16px;
    width: 100%;
    box-sizing: border-box;
    height: 100%;
    min-height: 320px;
    border: 2px dashed var(--md-sys-color-outline-variant);
    border-radius: 16px;
    background: var(--md-sys-color-surface-container-low);
    transition: all 0.2s ease;
  }
  .dropzone-box.dragging {
    border-color: var(--md-sys-color-primary);
    background: var(--md-sys-color-primary-container);
  }
  .dropzone-icon {
    width: 64px;
    height: 64px;
    border-radius: 20px;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-surface-container-highest);
    color: var(--md-sys-color-primary);
  }
  .proposal {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 14px;
    margin-bottom: 12px;
    border-radius: 16px;
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }
  .adj-row { display: grid; grid-template-columns: 24px 96px 1fr; align-items: center; gap: 6px; }
  .adj-row md-slider { width: 100%; }
  @media (max-width: 860px) {
    .editor-grid { grid-template-columns: 1fr; }
  }
</style>
