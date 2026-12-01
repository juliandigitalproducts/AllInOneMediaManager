<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { t, i18n } from '../i18n/index.svelte';
  import Icon from '../components/Icon.svelte';

  interface Entry {
    id: number; ts: number; provider: string; host: string; endpoint: string; model?: string; purpose: string; local: boolean; bytesOut: number; bytesIn: number;
    images: number; payload: string; audioSecs?: number; tokensIn?: number; tokensOut?: number; ms?: number; ok: boolean; error?: string;
  }
  let log = $state<Entry[]>([]);
  const totals = $derived(log.reduce((a, e) => ({ out: a.out + e.bytesOut, tin: a.tin + (e.tokensIn ?? 0), tout: a.tout + (e.tokensOut ?? 0), remote: a.remote + (e.local ? 0 : 1) }), { out: 0, tin: 0, tout: 0, remote: 0 }));
  onMount(async () => (log = await api.call<Entry[]>('transfer_log', { limit: 500 })));
</script>

<div class="page">
  <div class="notice info"><Icon name="receipt_long" /><span class="body-m">{t('log.intro')}</span></div>
  <div class="row" style="gap: 24px">
    <div class="card filled"><div class="headline-s">{log.length}</div><div class="body-s muted">{t('log.requests')}</div></div>
    <div class="card filled"><div class="headline-s">{totals.remote}</div><div class="body-s muted">{t('log.remote')}</div></div>
    <div class="card filled"><div class="headline-s">{i18n.bytes(totals.out)}</div><div class="body-s muted">{t('log.sent')}</div></div>
    <div class="card filled"><div class="headline-s">{i18n.number(totals.tin + totals.tout)}</div><div class="body-s muted">{t('log.tokens')}</div></div>
  </div>
  <section class="stack" data-tour="log">
    {#each log as e (e.id)}
      <details class="card">
        <summary class="row" style="cursor: pointer; list-style: none">
          <Icon name={e.local ? 'computer' : 'public'} />
          <span class="title-s">{e.purpose}</span>
          <span class="body-s muted grow ellipsis">{e.provider} · {e.host}{e.endpoint} · {e.model ?? ''}</span>
          <span class="body-s">{i18n.bytes(e.bytesOut)} ↑ · {e.tokensIn ?? 0}/{e.tokensOut ?? 0} tok · {e.ms ?? 0} ms</span>
          {#if !e.ok}<span class="badge warn">{t('log.failed')}</span>{/if}
        </summary>
        <div class="body-s muted" style="margin-top: 8px">{i18n.date(e.ts)} · {e.images} {t('log.images')}{e.audioSecs ? ` · ${e.audioSecs.toFixed(1)} s audio` : ''}</div>
        <pre class="payload mono">{e.payload}</pre>
        {#if e.error}<div class="error-text body-s">{e.error}</div>{/if}
      </details>
    {:else}
      <div class="empty"><Icon name="cloud_off" /><span>{t('log.empty')}</span></div>
    {/each}
  </section>
</div>
