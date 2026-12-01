<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { imageToVideo } from '../services/genTools';
  import { settings } from '../stores/settings.svelte';
  import { toolValues } from '../settings/schema';
  import ToolPage from '../components/ToolPage.svelte';
  import ImageBatch from '../components/ImageBatch.svelte';
  import GenNotice from '../components/GenNotice.svelte';

  const o = $derived(toolValues(settings.value, 'img2video'));
</script>

<ToolPage tool="img2video" icon="animated_images">
  <ImageBatch
    tool="img2video"
    runIcon="movie"
    process={async (path, img, ctx) => {
      const { blob, ext } = await imageToVideo(img, o, ctx);
      return { blob, ext, suffix: o.suffix, kind: ext === 'webp' || ext === 'gif' ? 'image' : 'video' };
    }}
  >
    {#snippet gate()}<GenNotice engine={o.engine} images realtime={o.engine === 'kenburns'} />{/snippet}
  </ImageBatch>
</ToolPage>
