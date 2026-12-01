<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { removeBackground, encode } from '../services/genTools';
  import { settings } from '../stores/settings.svelte';
  import { t } from '../i18n/index.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import ImageBatch from '../components/ImageBatch.svelte';
  import GenNotice from '../components/GenNotice.svelte';

  const o = $derived(toolValues(settings.value, 'bgremove'));
</script>

<ToolPage tool="bgremove" icon="background_replace" attribution={t('legal.u2netAttribution')}>
  <ImageBatch
    tool="bgremove"
    runIcon="content_cut"
    process={async (path, img, ctx) => {
      const out = await removeBackground(img, o, ctx);
      return { blob: await encode(out, o.format), ext: o.format, suffix: o.suffix, kind: 'image' };
    }}
  >
    {#snippet gate()}<GenNotice engine={o.engine} images />{/snippet}
  </ImageBatch>
</ToolPage>
