<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { api, type Planned } from '../services/api';
  import { indexSources } from '../services/indexer';
  import { settings } from '../stores/settings.svelte';
  import { jobs, newJob } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs, withPermission } from '../stores/dialog.svelte';
  import { PREVIEW_LIMIT, renameSummary } from '../services/renameSummary';
  import { t } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import SourcePicker from '../components/SourcePicker.svelte';
  import JobProgress from '../components/JobProgress.svelte';
  import Icon from '../components/Icon.svelte';
  import InfoTip from '../components/InfoTip.svelte';
  import PermissionGate from '../components/PermissionGate.svelte';

  let sources = $state<string[]>([...(settings.value.lastSources ?? [])]);
  let job = $state<string | null>(null);
  let plan = $state<Planned[] | null>(null);
  const o = $derived(toolValues(settings.value, 'rename'));
  const TOKENS = ['{date}', '{time}', '{year}', '{month}', '{day}', '{counter}', '{name}', '{folder}', '{camera}', '{place}', '{country}', '{category}', '{person}', '{persons}', '{w}', '{h}', '{orientation}', '{kind}'];
  const sum = $derived(renameSummary(plan ?? []));
  const changed = $derived(sum.changed);
  let picker = $state<{ pickFolders: () => void }>();

  async function preview() {
    const id = newJob('rename');
    job = id;
    try {
      const r = await indexSources(id, sources, { signatures: false });
      plan = await api.call<Planned[]>('rename_preview', { options: { ids: r.ids, pattern: o.pattern, start: o.start, pad: o.pad, unknown: o.unknown, order: o.order } });
    } catch (e) {
      if (!String(e).includes('Cancelled')) toasts.error(e);
    } finally {
      jobs.clear(id);
      job = null;
    }
  }

  // A second tap while the batch runs would rename the same files again (and fail on every one of them).
  let applying = $state(false);
  async function apply() {
    if (applying || !changed.length) return;
    // V4: confirm with what really happens – count, the first names, skipped conflicts.
    const s = sum;
    const lines = s.sample.map((x) => `${x.from} → ${x.to}`);
    if (s.rest) lines.push(t('rename.andMore', { n: s.rest }));
    if (s.conflicts) lines.push('', t('rename.conflicts', { n: s.conflicts }));
    const ok = await dialogs.ask({ icon: 'drive_file_rename_outline', title: t('rename.confirmTitle', { n: s.n }), body: lines.join('\n'), confirm: t('rename.confirmApply'), cancel: t('common.cancel') });
    if (!ok) return;
    applying = true;
    try {
      const batch = s.changed.map((p) => ({ op: 'rename' as const, src: p.src, dst: p.dst }));
      const res = await withPermission(() => api.filesApply(batch));
      const why = res.failed.length ? ` – ${t('rename.failedN', { n: res.failed.length })}: ${res.failed[0][0].split(/[\\/]/).pop()}: ${res.failed[0][1]}` : '';
      // Undo is offered because it is exact: every renamed file is journaled, and reverting stages swapped or
      // shifted names through temporary names (see fileops::undo_batch), so the old names come back 1:1.
      toasts.show(
        t('rename.doneN', { n: res.ok }) + why,
        res.failed.length ? 'error' : 'success',
        res.ok
          ? {
              label: t('common.undo'),
              run: () =>
                api
                  .undo(res.batch)
                  .then((u) => toasts.show(t('common.undoneN', { n: u.ok }) + (u.failed.length ? ` – ${u.failed[0][1]}` : ''), u.failed.length ? 'error' : 'success'))
                  .catch((e) => toasts.error(e)),
            }
          : undefined,
        5000, // with an action: shown 10 s
      );
      plan = null;
    } catch (e) {
      toasts.error(e);
    } finally {
      applying = false;
    }
  }
</script>

<ToolPage tool="rename" icon="drive_file_rename_outline">
  <section class="card outlined">
    <div class="title-s">{t('rename.tokens')}</div>
    <div class="row" style="margin-top: 8px">
      {#each TOKENS as tok (tok)}<button class="chip" onclick={() => settings.set('tools.rename.pattern', o.pattern + tok)}><span>{tok}</span></button>{/each}
    </div>
  </section>
  <SourcePicker bind:this={picker} bind:sources tool="rename" />
  <PermissionGate perms={['modifyFiles']} />
  <div class="row">
    <md-filled-button data-tour="run" disabled={!!job || !sources.length} onclick={preview}><Icon slot="icon" name="preview" />{t('rename.preview')}</md-filled-button>
    <InfoTip key="renameRun" />
    {#if plan}<md-filled-tonal-button disabled={applying || !!job || !changed.length} onclick={apply}><Icon slot="icon" name="done_all" />{changed.length ? t('rename.apply', { n: changed.length }) : t('rename.confirmApply')}</md-filled-tonal-button>{/if}
  </div>
  <JobProgress {job} />
  {#if plan && !plan.length}
    <!-- V6: nothing found in the chosen folders / filters. -->
    <section class="card empty-state" role="status">
      <Icon name="folder_off" size={48} />
      <h3 class="title-m">{t('rename.emptyTitle')}</h3>
      <p class="body-m muted">{t('rename.emptyText')}</p>
      <md-filled-tonal-button onclick={() => picker?.pickFolders()}><Icon slot="icon" name="create_new_folder" />{t('rename.chooseFolder')}</md-filled-tonal-button>
    </section>
  {:else if plan}
    {#if sum.truncated}
      <!-- V6 case (a): the table is cut at 500 rows, the batch always covers every file of the plan. -->
      <div class="notice info body-m" role="note">
        <Icon name="info" />
        <span>{sum.n === sum.total ? t('rename.previewLimitAll', { shown: sum.shown, total: sum.total }) : sum.n === 0 ? t('rename.previewLimitNone', { shown: sum.shown, total: sum.total }) : t('rename.previewLimitSome', { shown: sum.shown, total: sum.total, n: sum.n })}</span>
      </div>
    {/if}
    <section class="card">
      <table class="data">
        <thead><tr><th>{t('rename.before')}</th><th></th><th>{t('rename.after')}</th></tr></thead>
        <tbody>
          {#each plan.slice(0, PREVIEW_LIMIT) as p (p.id)}
            <tr class:conflict={p.conflict}>
              <td class="mono">{p.src.split(/[\\/]/).pop()}</td>
              <td><Icon name={p.conflict ? 'block' : 'arrow_forward'} size={16} /></td>
              <td class="mono">{p.conflict ? t('rename.skippedExists') : p.dst.split(/[\\/]/).pop()}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}
</ToolPage>

<style>
  .empty-state { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 32px 16px; color: var(--md-sys-color-on-surface-variant); }
  .empty-state h3 { margin: 0; color: var(--md-sys-color-on-surface); }
  .empty-state p { margin: 0 0 8px; max-width: 420px; }
  tr.conflict td { color: var(--md-sys-color-on-surface-variant); }
</style>
