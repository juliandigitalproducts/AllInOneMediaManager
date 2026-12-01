<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  let { name, fill = false, size = 24, label, slot }: { name: string; fill?: boolean; size?: number; label?: string; slot?: string } = $props();
</script>

<!-- `slot` is forwarded so Material buttons place the icon in their icon slot. -->
<span
  {...slot ? { slot } : {}}
  class="material-symbols-rounded"
  class:icon-fill={fill}
  style:font-size="{slot === 'icon' ? 18 : size}px"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}>{name}</span
>
