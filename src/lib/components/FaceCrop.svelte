<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { loadImage, loadVideo, seek } from '../services/media';

  let { path, kind, t = 0, x, y, w, h, size = 96 }: { path: string; kind: string; t?: number; x: number; y: number; w: number; h: number; size?: number } = $props();
  let canvas: HTMLCanvasElement;

  $effect(() => {
    let alive = true;
    (async () => {
      try {
        const src = kind === 'video' ? await loadVideo(path) : await loadImage(path);
        if (src instanceof HTMLVideoElement) await seek(src, t);
        if (!alive) return;
        const [sw, sh] = src instanceof HTMLVideoElement ? [src.videoWidth, src.videoHeight] : [src.naturalWidth, src.naturalHeight];
        // pad the face box by 25 % for context
        const pad = 0.25;
        const bx = Math.max(0, (x - w * pad) * sw);
        const by = Math.max(0, (y - h * pad) * sh);
        const bw = Math.min(sw - bx, w * (1 + 2 * pad) * sw);
        const bh = Math.min(sh - by, h * (1 + 2 * pad) * sh);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(src, bx, by, bw, bh, 0, 0, size, size);
        if (src instanceof HTMLVideoElement) (src.removeAttribute('src'), src.load());
      } catch {
        /* unreadable media – keep placeholder */
      }
    })();
    return () => (alive = false);
  });
</script>

<canvas bind:this={canvas} width={size} height={size} style="width: {size}px; height: {size}px; border-radius: 50%; background: var(--md-sys-color-surface-container-highest)"></canvas>
