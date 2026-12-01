<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { api } from '../services/api';
  import { withPermission } from '../stores/dialog.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import Icon from './Icon.svelte';
  import PermissionGate from './PermissionGate.svelte';

  /** Optional internet assistance: verifies a place or public figure on Wikipedia. */
  let { query }: { query: string } = $props();
  let result = $state<{ title: string; description: string; extract: string; url: string } | null | undefined>(undefined);
  let busy = $state(false);

  async function lookup() {
    busy = true;
    try {
      result = await withPermission(() => api.call('wiki_lookup', { query, lang: i18n.lang }));
    } catch (e) {
      toasts.error(e);
    }
    busy = false;
  }
</script>

{#if result === undefined}
  <PermissionGate perms={['network', 'internetLookup']} />
  <md-text-button disabled={busy || !query.trim()} onclick={lookup}><Icon slot="icon" name="travel_explore" />{t('wiki.lookup')}</md-text-button>
{:else if result === null}
  <span class="body-s muted">{t('wiki.none')}</span>
{:else}
  <div class="card filled stack" style="padding: 12px">
    <div class="title-s">{result.title} <span class="muted body-s">{result.description}</span></div>
    <div class="body-s">{result.extract}</div>
    <div class="row between">
      <span class="attribution">{t('wiki.attribution')}</span>
      {#if result.url}<md-text-button onclick={() => openUrl(result!.url)}><Icon slot="icon" name="open_in_new" />{t('wiki.open')}</md-text-button>{/if}
    </div>
  </div>
{/if}
