<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { loadVideo, samplePositions, seek, yieldUI } from '../services/media';
  import { canvas, ctx2d, scaled, toBlob, blobToB64 } from '../services/imaging';
  import { enhanceCover, frameScore } from '../services/genTools';
  import { faceBoxes } from '../services/faces';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob, cancelled } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { withPermission } from '../stores/dialog.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import { platform } from '../stores/platform.svelte';
  import { aiPermissions } from '../services/route';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import AiFlow from '../components/AiFlow.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';
  import GenNotice from '../components/GenNotice.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';

  interface Cand { t: number; url: string; c: HTMLCanvasElement; score: number; faces: number }
  interface Entry { m: MediaItem; cands: Cand[]; pick: number; reason: string; saved?: string[]; enhancedUrl?: string }

  const o = $derived(toolValues(settings.value, 'cover'));
  const editor = $derived(toolValues(settings.value, 'editor'));
  const lang = $derived(settings.value.ai.language === 'auto' ? i18n.lang : settings.value.ai.language);
  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let entries = $state<Entry[]>([]);
  // Starts from the setting "Embed in video" (tools.cover.embed); choosing here writes it back. Embedding needs ffmpeg
  // (not on Android or in the browser), so without it only the JPG is offered.
  let saveAction = $state<'jpg' | 'embed'>(toolValues(settings.value, 'cover').embed ? 'embed' : 'jpg');
  const action = $derived(platform.hasFfmpeg ? saveAction : 'jpg');
  function chooseAction(a: 'jpg' | 'embed') {
    saveAction = a;
    settings.set('tools.cover.embed', a === 'embed');
  }
  let selected = $state<Set<number>>(new Set());

  function selectAll(val: boolean) {
    if (val) {
      selected = new Set(entries.map((e) => e.m.id));
    } else {
      selected = new Set();
    }
  }

  function toggleItem(id: number, val: boolean) {
    const s = new Set(selected);
    if (val) s.add(id);
    else s.delete(id);
    selected = s;
  }

  async function grab(m: MediaItem, id: string): Promise<Cand[]> {
    const v = await loadVideo(m.path);
    const out: Cand[] = [];
    try {
      for (const ts of samplePositions(m.duration ?? v.duration, o.candidates, o.skipStart, o.skipEnd)) {
        if (cancelled.has(id)) break;
        await seek(v, ts);
        await yieldUI();
        const s = Math.min(1, (o.ultraFast ? 960 : 1920) / Math.max(v.videoWidth, v.videoHeight));
        const c = canvas(v.videoWidth * s, v.videoHeight * s);
        ctx2d(c).drawImage(v, 0, 0, c.width, c.height);
        const f = frameScore(c);
        let faces = 0;
        if (o.picker === 'local' && o.faces && !o.ultraFast) {
          const boxes = await faceBoxes(scaled(c, 640, Math.round((640 * c.height) / c.width))).catch(() => []);
          faces = boxes.length;
        }
        const score = f.score + Math.min(1.5, faces * 0.6);
        const thumb = scaled(c, 320, Math.round((320 * c.height) / c.width));
        out.push({ t: ts, c, score, faces, url: URL.createObjectURL(await toBlob(thumb, 'image/jpeg', 0.85)) });
        jobs.preview(id, thumb);
      }
    } finally {
      v.removeAttribute('src');
      v.load();
    }
    // UltraFast: faces are only looked for on the four best frames by sharpness/exposure.
    if (o.picker === 'local' && o.faces && o.ultraFast) {
      for (const k of [...out].sort((a, b) => b.score - a.score).slice(0, 4)) {
        const small = scaled(k.c, 640, Math.round((640 * k.c.height) / k.c.width));
        k.faces = (await faceBoxes(small).catch(() => [])).length;
        k.score += Math.min(1.5, k.faces * 0.6);
      }
    }
    return out;
  }

  /** Numbered contact sheet of the candidates for the vision model. */
  async function sheet(cands: Cand[]) {
    const cols = Math.ceil(Math.sqrt(cands.length));
    const rows = Math.ceil(cands.length / cols);
    const fw = Math.round(Math.min(1024, settings.value.ai.imageMaxSide * 2) / cols);
    const fh = Math.round((fw * cands[0].c.height) / cands[0].c.width);
    const c = canvas(fw * cols, fh * rows);
    const x = ctx2d(c);
    cands.forEach((k, i) => {
      x.drawImage(k.c, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh);
      x.fillStyle = 'rgba(0,0,0,.65)';
      x.fillRect((i % cols) * fw, Math.floor(i / cols) * fh, 34, 26);
      x.fillStyle = '#fff';
      x.font = 'bold 18px sans-serif';
      x.fillText(String(i + 1), (i % cols) * fw + 6, Math.floor(i / cols) * fh + 19);
    });
    return { b64: await blobToB64(await toBlob(c, 'image/jpeg', settings.value.ai.jpegQuality / 100)), w: c.width, h: c.height };
  }

  async function run() {
    const id = newJob('cover');
    job = id;
    entries = [];
    try {
      const r = await indexSources(id, sources, { signatures: false, recursive: settings.value.scan.recursive });
      const vids = (await api.mediaList({ ids: r.ids })).filter((m) => m.kind === 'video');
      if (!vids.length) toasts.show(t('cover.noVideos'), 'info');
      for (const [k, m] of vids.entries()) {
        if (cancelled.has(id)) break;
        jobs.local(id, 'cover', k, vids.length, m.path, m.path);
        try {
          const cands = await grab(m, id);
          if (!cands.length) continue;
          let pick = cands.reduce((b, c, i) => (c.score > cands[b].score ? i : b), 0);
          let reason = t('cover.localReason', { faces: cands[pick].faces });
          if (o.picker === 'ai') {
            jobs.local(id, 'aiCover', k, vids.length, m.path);
            // UltraFast: the vision model only compares the six best frames by local score.
            const shown = o.ultraFast ? cands.map((_, i) => i).sort((a, b) => cands[b].score - cands[a].score).slice(0, 6) : cands.map((_, i) => i);
            const grid = await sheet(shown.map((i) => cands[i]));
            const res = await withPermission(() => api.call<{ index: number; reason: string }>('ai_pick_frame', { sheet: grid, count: shown.length, hint: o.hint, lang }));
            pick = shown[Math.max(0, Math.min(shown.length - 1, res.index))];
            reason = res.reason;
          }
          entries = [...entries, { m, cands, pick, reason }];
          selected.add(m.id);
        } catch (e) {
          if (/Permission|provider|configured/i.test(String(e))) throw e;
          toasts.show(`${m.path.split(/[\\/]/).pop()}: ${String((e as Error)?.message ?? e)}`, 'error');
        }
      }
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function save(e: Entry) {
    const id = newJob('cover');
    job = id;
    jobs.local(id, 'coverSave', 0, 0, e.m.path, e.m.path);
    try {
      const c = await enhanceCover(e.cands[e.pick].c, o, editor, { onStatus: (msg) => jobs.local(id, 'coverSave', 0, 0, msg), onPreview: (p) => jobs.preview(id, p), shouldStop: () => cancelled.has(id) });
      const blob = await toBlob(c, 'image/jpeg', o.quality / 100);
      e.enhancedUrl = URL.createObjectURL(blob);
      const shouldEmbed = action === 'embed';
      e.saved = await withPermission(async () => api.call<string[]>('video_set_cover', { id: e.m.id, jpegB64: await blobToB64(blob), embed: shouldEmbed, suffix: o.suffix }));
      entries = [...entries];
      toasts.show(t('cover.saved', { n: e.saved?.length ?? 0 }), 'success');
    } catch (err) {
      if (!String(err).includes('Cancelled')) toasts.error(err);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  function discard(e: Entry) {
    e.cands.forEach((c) => URL.revokeObjectURL(c.url));
    if (e.enhancedUrl) URL.revokeObjectURL(e.enhancedUrl);
    entries = entries.filter((x) => x !== e);
    selected.delete(e.m.id);
  }

  async function saveAll() {
    for (const e of entries.filter((x) => !x.saved && selected.has(x.m.id))) {
      await save(e);
      if (!e.saved) break;
    }
  }

  onDestroy(() => job && jobs.cancel(job));
</script>

<ToolPage tool="cover" icon="photo_frame">
  <SourcePicker bind:sources tool="cover" />
  {#if o.picker === 'ai'}
    <AiFlow stages={[{ stage: 'vision', sends: ['flow.send.sheet'] }]} />
    <PermissionGate perms={[...aiPermissions(settings.value.ai, [{ stage: 'vision', images: true }]), 'modifyFiles']} />
  {:else if o.enhance === 'ai'}
    <GenNotice engine={editor.engine} images providerId={editor.provider} />
  {:else}
    <GenNotice engine="local" />
  {/if}
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={run}><Icon slot="icon" name="image_search" />{t('cover.run')}</md-filled-button>
    <InfoTip key="coverRun" />
  </div>
  <JobProgress {job} />

  {#if entries.length}
    <section class="card">
      <div class="row between" style="align-items: center; flex-wrap: wrap; gap: 12px">
        <div class="stack" style="gap: 4px">
          <span class="title-m">{t('cover.action')}</span>
          <div class="segmented" role="radiogroup">
            <button role="radio" aria-checked={action === 'jpg'} class:on={action === 'jpg'} onclick={() => chooseAction('jpg')}>
              <Icon name="image" size={16} />{t('cover.saveJpg')}
            </button>
            {#if platform.hasFfmpeg}
              <button role="radio" aria-checked={action === 'embed'} class:on={action === 'embed'} onclick={() => chooseAction('embed')}>
                <Icon name="video_file" size={16} />{t('cover.embedVideo')}
              </button>
            {/if}
          </div>
        </div>

        <div class="row" style="gap: 8px; align-items: center">
          <span class="body-m muted">{entries.length} {t('home.stat1')} ({t('browser.selected', { n: selected.size })})</span>
          <md-outlined-button onclick={() => selectAll(true)}>
            <Icon slot="icon" name="select_all" />{t('common.selectAll')}
          </md-outlined-button>
          <md-outlined-button onclick={() => selectAll(false)}>
            <Icon slot="icon" name="deselect" />{t('common.deselectAll')}
          </md-outlined-button>
          {#if entries.some((e) => !e.saved && selected.has(e.m.id))}
            <md-filled-tonal-button disabled={!!job} onclick={saveAll}>
              <Icon slot="icon" name="done_all" />{t('cover.saveAll')} ({selected.size})
            </md-filled-tonal-button>
          {/if}
        </div>
      </div>
    </section>
  {/if}

  {#each entries as e (e.m.id)}
    <section class="card rise">
      <div class="cover-head">
        <img class="cover-big pop" src={e.enhancedUrl ?? e.cands[e.pick].url} alt={t('cover.chosen')} />
        <div class="grow stack" style="gap: 6px; min-width: 0">
          <div class="row" style="gap: 8px; align-items: center">
            <md-checkbox
              aria-label={t('common.select')}
              checked={selected.has(e.m.id)}
              onchange={(evt: Event) => toggleItem(e.m.id, (evt.target as any).checked)}
            ></md-checkbox>
            <div class="title-m ellipsis" title={e.m.path}>{e.m.path.split(/[\\/]/).pop()}</div>
          </div>
          <div class="body-s muted"><Icon name={o.picker === 'ai' ? 'auto_awesome' : 'analytics'} size={16} /> {e.reason}</div>
          <div class="body-s muted">{t('cover.at', { t: e.cands[e.pick].t.toFixed(1) })}</div>
          <div class="row" style="gap: 8px; margin-top: 4px">
            {#if e.saved}
              <span class="badge ok"><Icon name="check" />{t('cover.savedShort')}</span>
              <span class="body-s muted ellipsis">{e.saved.map((p) => p.split(/[\\/]/).pop()).join(', ')}</span>
            {:else}
              <md-filled-button disabled={!!job} onclick={() => save(e)}>
                <Icon slot="icon" name={action === 'embed' ? 'video_file' : 'check'} />
                {action === 'embed' ? (t('cover.embedVideo')) : t('cover.save')}
              </md-filled-button>
              <md-outlined-button disabled={!!job} onclick={() => discard(e)}><Icon slot="icon" name="close" />{t('review.discard')}</md-outlined-button>
            {/if}
          </div>
        </div>
      </div>
      <div class="cands" role="radiogroup" aria-label={t('cover.candidates')}>
        {#each e.cands as c, i (c.t)}
          <button class="cand" role="radio" aria-checked={e.pick === i} class:on={e.pick === i} style:--i={i} onclick={() => ((e.pick = i), (e.saved = undefined), (e.enhancedUrl = undefined), (entries = [...entries]))}>
            <img src={c.url} alt={`${c.t.toFixed(1)} s`} loading="lazy" />
            <span class="label-s">{c.t.toFixed(1)} s{#if c.faces} · <Icon name="face" size={12} />{c.faces}{/if}</span>
          </button>
        {/each}
      </div>
    </section>
  {/each}
</ToolPage>

<style>
  .cover-head { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
  .cover-big { width: min(100%, 360px); aspect-ratio: 16 / 9; object-fit: cover; border-radius: 16px; background: #000; }
  .cands { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; margin-top: 12px; }
  .cand {
    all: unset;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: 12px;
    padding: 4px;
    transition: background-color 0.15s, transform 0.15s var(--ease);
    animation: rise 320ms var(--ease) both;
    animation-delay: calc(var(--i) * 25ms);
  }
  .cand:hover { transform: translateY(-2px); }
  .cand:focus-visible { outline: 2px solid var(--md-sys-color-primary); }
  .cand.on { background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); }
  .cand img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; }
</style>
