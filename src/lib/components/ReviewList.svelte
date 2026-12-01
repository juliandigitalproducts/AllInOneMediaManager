<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { review } from '../stores/review.svelte';
  import { settings } from '../stores/settings.svelte';
  import { mediaUrl } from '../services/media';
  import { t } from '../i18n/index.svelte';
  import BeforeAfter from './BeforeAfter.svelte';
  import Icon from './Icon.svelte';

  /** Results of a tool with "Keep" / "Discard" per item and for all pending ones. */
  let { tool }: { tool: string } = $props();
  const list = $derived(review.of(tool));
  const pending = $derived(list.filter((i) => i.state === 'pending').length);
  const kept = $derived(list.filter((i) => i.state === 'kept').length);
  const confirm = $derived(settings.value.general?.confirmResults !== false);
</script>

{#if list.length}
  <section class="card" data-tour="outputs">
    <div class="card-head" style="flex-wrap: wrap">
      <Icon name="auto_awesome" />
      <h2 class="grow">{t('gen.outputs', { n: list.length })}</h2>
      {#if pending}<span class="badge warn"><Icon name="pending" />{t('review.pendingN', { n: pending })}</span>{/if}
      {#if kept}<span class="badge ok"><Icon name="check" />{t('review.keptShort', { n: kept })}</span>{/if}
    </div>
    {#if pending > 1}
      <div class="row" style="margin-bottom: 12px">
        <md-filled-button onclick={() => review.keepAll(tool)}><Icon slot="icon" name="done_all" />{t('review.keepAll', { n: pending })}</md-filled-button>
        <md-outlined-button onclick={() => review.discardAll(tool)}><Icon slot="icon" name="delete_sweep" />{t('review.discardAll')}</md-outlined-button>
      </div>
    {:else if pending && confirm}
      <p class="body-s muted" style="margin: 0 0 12px">{t('review.hint')}</p>
    {/if}
    <div class="out-grid">
      {#each list as it (it.id)}
        <article class="out rise" class:kept={it.state === 'kept'}>
          {#if it.kind === 'video'}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video src={it.url} controls loop muted playsinline></video>
          {:else if it.src}
            <BeforeAfter before={mediaUrl(it.src)} after={it.url} alt={it.name} />
          {:else}
            <img src={it.url} alt={it.name} />
          {/if}
          <div class="body-s ellipsis" title={it.path ?? it.name}>
            <Icon name={it.state === 'kept' ? 'check_circle' : 'hourglass_top'} size={16} /> {(it.path ?? it.name).split(/[\\/]/).pop()}
          </div>
          {#if it.state !== 'kept'}
            <div class="row actions" style="gap: 8px">
              <md-filled-button disabled={it.state === 'busy'} onclick={() => review.keep(it)}><Icon slot="icon" name="check" />{t('review.keep')}</md-filled-button>
              <md-outlined-button disabled={it.state === 'busy'} onclick={() => review.discard(it)}><Icon slot="icon" name="close" />{t('review.discard')}</md-outlined-button>
            </div>
          {/if}
        </article>
      {/each}
    </div>
    {#if kept}
      <div class="row end" style="margin-top: 8px"><md-text-button onclick={() => review.clearKept(tool)}><Icon slot="icon" name="clear_all" />{t('review.clearKept')}</md-text-button></div>
    {/if}
  </section>
{/if}

<style>
  .out-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
    gap: 12px;
  }
  .out { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px; border-radius: 20px; background: var(--md-sys-color-surface-container); transition: background-color 0.25s var(--ease); }
  .out.kept { background: var(--md-sys-color-surface-container-low); }
  .out video, .out img { width: 100%; aspect-ratio: 16 / 9; object-fit: contain; border-radius: 16px; background: var(--checker); }
  .out video { background: #000; }
  .actions > * { flex: 1 1 0; }
</style>
