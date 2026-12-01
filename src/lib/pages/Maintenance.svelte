<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { api, type MediaItem } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  interface Issue { media: MediaItem; kind: string; detail: string; fixes: string[]; fix?: string }

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let issues = $state<Issue[] | null>(null);
  const o = $derived(toolValues(settings.value, 'maintenance'));
  const byKind = $derived.by(() => {
    const m: Record<string, Issue[]> = {};
    for (const i of issues ?? []) (m[i.kind] ??= []).push(i);
    return m;
  });
  const ICON: Record<string, string> = { empty: 'draft', extension: 'swap_horiz', truncated: 'content_cut', decode: 'broken_image', video: 'videocam_off', noDate: 'event_busy', dateMismatch: 'schedule', noExifDate: 'edit_calendar', gps: 'location_on' };

  async function check() {
    const id = newJob('check');
    job = id;
    try {
      // UltraFast: no image signatures while indexing and structural checks instead of full decodes.
      await indexSources(id, sources, { signatures: !o.ultraFast });
      const res = await api.call<Issue[]>('maint_check', {
        job: id,
        options: { roots: sources, decode: o.decode, extension: o.extension, empty: o.empty, dates: o.dates, gps: o.gps, deepVideo: o.deepVideo, dateToleranceH: o.dateToleranceH, quick: o.ultraFast },
      });
      issues = res.map((i) => ({ ...i, fix: i.fixes[0] }));
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  async function repair(list: Issue[]) {
    const repairs = list.filter((i) => i.fix).map((i) => ({ id: i.media.id, action: i.fix! }));
    if (!repairs.length) return;
    const ok = await dialogs.ask({
      icon: 'healing',
      title: t('maint.confirmTitle', { n: repairs.length }),
      body: t(o.replaceOriginals ? 'maint.confirmReplace' : 'maint.confirmKeep'),
      confirm: t('maint.repair'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    const id = newJob('repair');
    job = id;
    try {
      const res = await withPermission(() =>
        api.call<{ id: number; ok: boolean; error?: string }[]>('maint_repair', { job: id, repairs, options: { replaceOriginals: o.replaceOriginals, suffix: o.suffix } }),
      );
      if (o.xmp) await withPermission(() => api.call('xmp_write', { ids: repairs.map((r) => r.id) }));
      const failed = res.filter((r) => !r.ok);
      toasts.show(t('common.doneN', { n: res.length - failed.length }) + (failed.length ? ` · ${failed[0].error}` : ''), failed.length ? 'error' : 'success');
      const fixed = new Set(res.filter((r) => r.ok).map((r) => r.id));
      issues = (issues ?? []).filter((i) => !(fixed.has(i.media.id) && repairs.some((r) => r.id === i.media.id && r.action === i.fix)));
    } catch (e) {
      toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }
</script>

<ToolPage tool="maintenance" icon="healing">
  <SourcePicker bind:sources tool="maintenance" />
  <PermissionGate perms={['modifyFiles', ...(o.replaceOriginals ? ['deleteFiles'] : [])]} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={check}><Icon slot="icon" name="fact_check" />{t('maint.check')}</md-filled-button>
    <InfoTip key="maintCheck" />
    {#if issues?.length}<md-filled-tonal-button disabled={!!job} onclick={() => repair(issues!)}><Icon slot="icon" name="auto_fix_high" />{t('maint.repairAll')}</md-filled-tonal-button>{/if}
    {#if !platform.hasFfmpeg}<span class="badge"><Icon name="info" />{t('maint.ffmpegHint')}</span>{/if}
  </div>
  <JobProgress {job} />

  {#if issues}
    {#if !issues.length}<div class="card empty"><Icon name="verified" /><span>{t('maint.allGood')}</span></div>{/if}
    {#each Object.entries(byKind) as [kind, list] (kind)}
      <section class="card">
        <div class="card-head">
          <Icon name={ICON[kind] ?? 'report'} />
          <h2>{t(`maint.issue.${kind}`)} <span class="badge">{list.length}</span></h2>
          <md-outlined-button onclick={() => repair(list)}>{t('maint.repairGroup')}</md-outlined-button>
        </div>
        <p class="body-s muted" style="margin-top: 0">{t(`maint.issueHelp.${kind}`)}</p>
        {#each list.slice(0, 200) as i (i.media.id + kind)}
          <div class="row body-m" style="flex-wrap: nowrap; padding: 4px 0">
            <span class="grow ellipsis" title={i.media.path}>{i.media.path.split(/[\\/]/).pop()}</span>
            <span class="body-s muted ellipsis" style="max-width: 30%">{i.detail}</span>
            <md-outlined-select aria-label={t('maint.action')} value={i.fix ?? ''} onchange={(e: Event) => (i.fix = (e.target as any).value || undefined)} style="min-width: 190px">
              <md-select-option value=""><div slot="headline">{t('maint.skip')}</div></md-select-option>
              {#each i.fixes as f (f)}<md-select-option value={f} selected={i.fix === f}><div slot="headline">{t(`maint.fix.${f}`)}</div></md-select-option>{/each}
            </md-outlined-select>
          </div>
        {/each}
      </section>
    {/each}
  {/if}
</ToolPage>
