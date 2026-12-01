<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { toasts } from '../stores/toast.svelte';
  import Icon from './Icon.svelte';
</script>

<div class="toasts" aria-live="polite">
  {#each toasts.items as tst (tst.id)}
    <div class="toast" class:error={tst.kind === 'error'} role="status">
      <Icon name={tst.kind === 'error' ? 'error' : tst.kind === 'success' ? 'check_circle' : 'info'} size={20} />
      <span class="grow body-m">{tst.text}</span>
      {#if tst.action}
        <md-text-button style="--md-text-button-label-text-color: var(--md-sys-color-inverse-primary)" onclick={() => (tst.action!.run(), toasts.dismiss(tst.id))}
          >{tst.action.label}</md-text-button
        >
      {/if}
      <md-icon-button aria-label="close" style="--md-icon-button-icon-color: currentColor" onclick={() => toasts.dismiss(tst.id)}><Icon name="close" /></md-icon-button>
    </div>
  {/each}
</div>
