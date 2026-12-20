// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Real-time renderer used when ffmpeg is unavailable (Android, iOS, or a
 * desktop without ffmpeg). It plays the edit decision list onto a canvas and
 * records canvas + audio with the platform's MediaRecorder (MP4 where the
 * platform supports it, otherwise WebM). Rendering takes as long as the video.
 */
import type { PlanItem } from './api';
import { loadImage, mediaUrl } from './media';

export interface RecordOptions {
  width: number;
  height: number;
  fps: number;
  transition: number;
  withAudio: boolean;
  title?: string;
  onProgress?: (done: number, total: number) => void;
  shouldStop?: () => boolean;
}

function recorderMime(): { mime: string; ext: string } {
  for (const [mime, ext] of [
    ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm', 'webm'],
  ] as const) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  }
  throw new Error('MediaRecorder unsupported');
}

function cover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, W: number, H: number, zoom = 1) {
  const s = Math.min(W / sw, H / sh) * zoom;
  const w = sw * s;
  const h = sh * s;
  ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
}

export async function recordPlan(items: PlanItem[], o: RecordOptions): Promise<{ blob: Blob; ext: string }> {
  const c = document.createElement('canvas');
  c.width = o.width - (o.width % 2);
  c.height = o.height - (o.height % 2);
  const ctx = c.getContext('2d')!;
  const actx = new AudioContext();
  try {
    if (actx.state === 'suspended') await actx.resume().catch(() => {});
    const dest = actx.createMediaStreamDestination();
    return await recordCanvas(c, o.fps, 8_000_000, () => drawPlan(items, o, c, ctx, actx, dest),
      o.shouldStop, o.withAudio ? dest.stream.getAudioTracks() : []);
  } finally {
    await actx.close().catch(() => {});
  }
}

export async function recordCanvas(
  canvas: HTMLCanvasElement,
  fps: number,
  videoBitsPerSecond: number,
  draw: () => Promise<void>,
  shouldStop?: () => boolean,
  audio: MediaStreamTrack[] = [],
) {
  const { mime, ext } = recorderMime();
  const stream = canvas.captureStream(fps);
  let rec: MediaRecorder | undefined;
  try {
    for (const track of audio) stream.addTrack(track);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond });
    rec = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    recorder.start(1000);
    await draw();
    if (shouldStop?.()) throw new Error('Cancelled');
    recorder.stop();
    await stopped;
    if (shouldStop?.()) throw new Error('Cancelled');
    if (!chunks.length) throw new Error('Empty recording');
    return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext };
  } finally {
    if (rec?.state === 'recording') rec.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
}

async function drawPlan(
  items: PlanItem[], o: RecordOptions, c: HTMLCanvasElement, ctx: CanvasRenderingContext2D,
  actx: AudioContext, dest: MediaStreamAudioDestinationNode,
) {
  const total = items.reduce((a, i) => a + (i.end - i.start), 0);
  let elapsed = 0;
  let last: HTMLCanvasElement | null = null;
  const snapshot = () => {
    const s = document.createElement('canvas');
    s.width = c.width;
    s.height = c.height;
    s.getContext('2d')!.drawImage(c, 0, 0);
    return s;
  };
  const frame = (draw: (p: number) => void, len: number) =>
    new Promise<void>((resolve, reject) => {
      const t0 = performance.now();
      let animId: number;
      let timerId: ReturnType<typeof setTimeout>;
      const tick = () => {
        const p = (performance.now() - t0) / 1000;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, c.width, c.height);
        draw(p);
        if (last && p < o.transition) {
          ctx.globalAlpha = 1 - p / o.transition;
          ctx.drawImage(last, 0, 0);
          ctx.globalAlpha = 1;
        }
        o.onProgress?.(elapsed + p, total);
        if (p >= len || o.shouldStop?.()) {
          clearTimeout(timerId);
          cancelAnimationFrame(animId);
          resolve();
        } else {
          let fired = false;
          const next = () => {
            if (fired) return;
            fired = true;
            clearTimeout(timerId);
            cancelAnimationFrame(animId);
            try {
              tick();
            } catch (error) {
              reject(error);
            }
          };
          timerId = setTimeout(next, Math.max(16, 1000 / (o.fps || 30)));
          animId = requestAnimationFrame(next);
        }
      };
      tick();
    });

  for (const it of items) {
    if (o.shouldStop?.()) break;
    const len = Math.max(0.5, it.end - it.start);
    if (it.kind === 'image') {
      const img = await loadImage(it.path);
      // gentle Ken-Burns zoom
      await frame((p) => cover(ctx, img, img.naturalWidth, img.naturalHeight, c.width, c.height, 1 + 0.06 * (p / len)), len);
    } else {
      const v = document.createElement('video');
      v.crossOrigin = 'anonymous';
      v.src = mediaUrl(it.path);
      v.playsInline = true;
      await new Promise<void>((r, j) => {
        if (v.readyState >= 2) r();
        else {
          v.onloadeddata = () => r();
          v.onerror = (err) => j(err);
        }
      });
      v.currentTime = it.start;
      await new Promise<void>((r) => {
        if (Math.abs(v.currentTime - it.start) < 0.05) r();
        else {
          v.onseeked = () => r();
          setTimeout(r, 800);
        }
      });
      let srcNode: MediaElementAudioSourceNode | null = null;
      if (o.withAudio) {
        try {
          srcNode = actx.createMediaElementSource(v);
          srcNode.connect(dest);
        } catch {
          // Cross-origin audio or already connected
        }
      } else v.muted = true;
      try {
        try {
          await v.play();
        } catch {
          v.muted = true;
          await v.play();
        }
        await frame(() => cover(ctx, v, v.videoWidth, v.videoHeight, c.width, c.height), len);
      } finally {
        v.pause();
        srcNode?.disconnect();
      }
    }
    if (o.title && it === items[0]) {
      ctx.font = `600 ${Math.round(c.height / 14)}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.textAlign = 'center';
      ctx.fillText(o.title, c.width / 2, c.height * 0.88);
    }
    last = snapshot();
    elapsed += len;
  }
}

/** Real-time trim (intro cutter fallback): records [from, to] of one video. */
export async function recordTrim(path: string, from: number, to: number | undefined, shouldStop?: () => boolean, onProgress?: (d: number, t: number) => void) {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.src = mediaUrl(path);
  v.playsInline = true;
  await new Promise<void>((r, j) => {
    if (v.readyState >= 2) r();
    else {
      v.onloadeddata = () => r();
      v.onerror = (err) => j(err);
    }
  });
  const end = to ?? v.duration;
  return recordPlan([{ id: 0, path, kind: 'video', start: from, end, caption: '' }], {
    width: v.videoWidth,
    height: v.videoHeight,
    fps: 30,
    transition: 0,
    withAudio: true,
    shouldStop,
    onProgress,
  });
}
