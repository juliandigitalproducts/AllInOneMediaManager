<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { t } from '../i18n/index.svelte';
  import { reachOf, routeFor, type Stage } from '../services/route';
  import Icon from './Icon.svelte';

  /** Each stage lists i18n keys describing exactly which data it transmits. */
  let { stages }: { stages: { stage: Stage; sends: string[] }[] } = $props();
  const ai = $derived(settings.value.ai);
  const perms = $derived(settings.value.permissions);
  const REACH_ICON = { device: 'computer', lan: 'lan', internet: 'public' } as const;
</script>

<details class="card outlined" data-tour="dataflow">
  <summary class="row" style="cursor: pointer; list-style: none">
    <Icon name="swap_horiz" />
    <span class="title-s grow">{t('flow.title')}</span>
    <span class="badge ok">{t(`mode.${ai.mode}`)}</span>
    <Icon name="expand_more" />
  </summary>
  <div class="stack" style="margin-top: 12px">
    {#each stages as s (s.stage)}
      {@const route = routeFor(ai, s.stage)}
      <div class="card filled" style="padding: 12px">
        <div class="row">
          <span class="title-s grow">{t(`flow.stage.${s.stage}`)}</span>
          {#each route as p, i (p.id)}
            {@const r = reachOf(p.baseUrl)}
            {#if i > 0}<Icon name="arrow_forward" size={16} />{/if}
            <span class="badge" class:ok={r === 'device'} class:warn={r === 'internet'}><Icon name={REACH_ICON[r]} />{p.name} · {t(`flow.reach.${r}`)}</span>
          {:else}
            <md-text-button onclick={() => nav.go('ai')}>{t('flow.noProvider')}</md-text-button>
          {/each}
        </div>
        <ul class="body-s muted" style="margin: 6px 0 0; padding-inline-start: 18px">
          {#each s.sends as key (key)}<li>{t(key)}</li>{/each}
        </ul>
        {#if route.some((p) => reachOf(p.baseUrl) !== 'device') && !perms.network}
          <div class="notice warn body-s" style="margin-top: 6px"><Icon name="block" size={18} />{t('flow.blockedNetwork')}</div>
        {/if}
      </div>
    {/each}
    <div class="row">
      <md-text-button onclick={() => nav.go('transfers')}><Icon slot="icon" name="receipt_long" />{t('flow.openLog')}</md-text-button>
      <md-text-button onclick={() => nav.go('permissions')}><Icon slot="icon" name="shield" />{t('flow.permissions')}</md-text-button>
    </div>
  </div>
</details>
