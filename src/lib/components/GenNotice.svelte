<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import { reachOf } from '../services/route';
  import { CLOUD, type ProviderConfig } from '../settings/schema';
  import Icon from './Icon.svelte';
  import PermissionGate from './PermissionGate.svelte';

  /**
   * Says where the pictures of a generative tool go (this device, LAN server or
   * cloud service) and offers the permissions the action needs as switches.
   */
  let { engine, images = false, realtime = false, providerId = '' }: { engine: string; images?: boolean; realtime?: boolean; providerId?: string } = $props();
  const cloud = $derived(CLOUD.includes(engine));
  const provider = $derived(
    cloud ? ((settings.value.ai.providers as ProviderConfig[]).find((p) => p.id === providerId) ?? (settings.value.ai.providers as ProviderConfig[]).find((p) => p.kind === engine)) : undefined,
  );
  const reach = $derived(provider ? reachOf(provider.baseUrl) : 'device');
  const host = $derived(provider ? (() => { try { return new URL(provider.baseUrl).host; } catch { return provider.baseUrl; } })() : '');
  const perms = $derived([
    'modifyFiles',
    ...(reach !== 'device' ? ['network'] : []),
    ...(reach === 'internet' ? ['remoteAi'] : []),
    ...(reach !== 'device' && images ? ['sendImages'] : []),
  ]);
</script>

<div class="notice body-s" class:info={reach === 'device'} class:warn={reach === 'internet'}>
  <Icon name={reach === 'device' ? 'shield_lock' : reach === 'lan' ? 'lan' : 'public'} />
  <span>
    {#if !cloud}{t('gen.onDevice')}{:else if !provider}{t('gen.noProvider')}{:else}{t(`gen.sendsTo.${reach}`, { name: provider.name, host })}{/if}
    {t('gen.originalSafe')}
    {#if realtime} {t('gen.realtime')}{/if}
  </span>
</div>
<PermissionGate {perms} />
