<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { upscaleImage, encode } from '../services/genTools';
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import ImageBatch from '../components/ImageBatch.svelte';
  import GenNotice from '../components/GenNotice.svelte';

  const o = $derived(toolValues(settings.value, 'upscale'));
</script>

<ToolPage tool="upscale" icon="hd" attribution={t('legal.esrganAttribution')}>
  <ImageBatch
    tool="upscale"
    runIcon="zoom_out_map"
    process={async (path, img, ctx) => {
      const out = await upscaleImage(img, o, ctx);
      return { blob: await encode(out, o.format, o.quality), ext: o.format, suffix: o.suffix, kind: 'image' };
    }}
  >
    {#snippet gate()}<GenNotice engine={o.engine} images />{/snippet}
  </ImageBatch>
</ToolPage>
