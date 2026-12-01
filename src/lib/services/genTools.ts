// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Processing pipelines of the generative tools. Everything on-device runs in
 * the web view (ONNX Runtime / canvas); cloud and ComfyUI engines go through
 * genai.generate. Originals are never modified – results are new files.
 */
import { api } from './api';
import { generate, providerKind, type GenInput } from './genai';
import { DEFAULT_MODELS, WORKFLOWS, WORKFLOW_VARS } from './workflows';
import { applyMask, blobToB64, borderKeyMask, canvas, classicUpscale, composeBackground, ctx2d, fitPixels, fromBlob, MAX_PIXELS, scaled, toBlob, unsharp } from './imaging';
import { esrgan, foregroundMask } from './onnx';
import { recorderMime } from './recorder';
import { genProviders } from './genai';
import { withPermission } from '../stores/dialog.svelte';
import { t } from '../i18n/index.svelte';

export interface RunCtx {
  onStatus?: (msg: string, frac?: number) => void;
  /** Partial result for the live preview in the output area. */
  onPreview?: (c: HTMLCanvasElement) => void;
  shouldStop?: () => boolean;
}

export const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** `<dir>/<stem><suffix>.<ext>` next to the source file. */
export function outPath(src: string, suffix: string, ext: string) {
  const sep = src.includes('\\') && !src.includes('/') ? '\\' : '/';
  const i = src.lastIndexOf(sep);
  const dir = i >= 0 ? src.slice(0, i) : '';
  const name = src.slice(i + 1);
  const stem = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : name;
  return `${dir}${dir ? sep : ''}${stem}${suffix}.${ext}`;
}

/** Writes a result next to the original (asks for the "modify files" permission if needed). */
export async function saveResult(src: string, suffix: string, ext: string, blob: Blob): Promise<string> {
  const b64 = await blobToB64(blob);
  const path = await withPermission(() => api.call<string>('save_bytes', { path: outPath(src, suffix, ext), b64 }));
  return path ?? outPath(src, suffix, ext);
}

const imageInput = async (c: HTMLCanvasElement) => ({ b64: await blobToB64(await toBlob(c, 'image/png')), type: 'image/png' });

/** Runs a tool on its configured provider (ComfyUI / Replicate / fal / OpenAI). */
export async function cloudRun(tool: string, o: Record<string, any>, input: GenInput, ctx: RunCtx, purpose: string) {
  const engine = String(o.engine);
  const providerId = o.provider || genProviders([engine as any])[0]?.id || '';
  if (providerKind(providerId) !== engine) throw new Error(`No ${engine} provider configured – add one on the AI page`);
  const d = DEFAULT_MODELS[tool]?.[engine];
  const workflow = o.workflow?.trim() || (WORKFLOWS[tool] ? JSON.stringify(WORKFLOWS[tool]) : '');
  return generate(
    { ...input, vars: { ...(WORKFLOW_VARS[tool] ?? {}), ...(d?.extra as any), ...(input.vars ?? {}) } },
    { providerId, model: o.model || d?.model || '', imageField: o.imageField || d?.imageField, extra: o.extra, workflow, purpose, onStatus: ctx.onStatus, shouldStop: ctx.shouldStop },
  );
}

// ------------------------------------------------------------------ background removal

export async function removeBackground(img: HTMLCanvasElement, o: Record<string, any>, ctx: RunCtx = {}): Promise<HTMLCanvasElement> {
  let cut: HTMLCanvasElement;
  if (o.ultraFast) {
    const k = borderKeyMask(img);
    cut = applyMask(img, k.mask, k.w, k.h, 0, Math.max(1, o.feather));
  } else if (o.engine === 'onnx') {
    const model = o.onnxModel || 'u2netp.onnx';
    const a = await foregroundMask(img, model);
    let mask = a.mask;
    if (o.refine === 'tta') {
      // Test-time augmentation: average with the mask of the mirrored image.
      const flipped = canvas(img.width, img.height);
      const fx = ctx2d(flipped);
      fx.scale(-1, 1);
      fx.drawImage(img, -img.width, 0);
      const b = await foregroundMask(flipped, model);
      mask = new Float32Array(a.mask.length);
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) mask[y * a.w + x] = (a.mask[y * a.w + x] + b.mask[y * a.w + (a.w - 1 - x)]) / 2;
    }
    cut = applyMask(img, mask, a.w, a.h, o.threshold, o.feather);
  } else {
    const r = await cloudRun('bgremove', o, { image: await imageInput(img) }, ctx, 'background-removal');
    cut = scaled(await fromBlob(r.blob), img.width, img.height);
  }
  ctx.onPreview?.(cut);
  return composeBackground(cut, img, o.background, o.bgColor);
}

// ------------------------------------------------------------------ upscaling

export async function upscaleImage(img: HTMLCanvasElement, o: Record<string, any>, ctx: RunCtx = {}): Promise<HTMLCanvasElement> {
  // The result must still fit into one canvas – very large photos get a smaller factor.
  const factor = Math.min(Number(o.factor) || 2, Math.sqrt(MAX_PIXELS / (img.width * img.height)));
  const tw = Math.round(img.width * factor);
  const th = Math.round(img.height * factor);
  let out: HTMLCanvasElement;
  if (o.engine === 'classic' || o.ultraFast) {
    out = classicUpscale(img, factor, Math.max(o.sharpen, 0.3));
  } else if (o.engine === 'esrgan') {
    // Real-ESRGAN always upscales ×4; a too-large input is reduced first (memory/time).
    const lim = Math.min(1, o.maxInput / Math.max(img.width, img.height), fitPixels(img.width, img.height, MAX_PIXELS / 16));
    const src = lim < 1 ? scaled(img, img.width * lim, img.height * lim) : img;
    const x4 = await esrgan(src, {
      model: o.onnxModel || undefined,
      tile: o.tile,
      shouldStop: ctx.shouldStop,
      onTile: (d, n, partial) => (ctx.onStatus?.(t('job.tile', { d, n }), d / n), d % 2 === 0 || d === n ? ctx.onPreview?.(partial) : undefined),
    });
    out = x4.width === tw && x4.height === th ? x4 : scaled(x4, tw, th);
  } else {
    const r = await cloudRun('upscale', o, { image: await imageInput(img), vars: { scale: Number(o.factor) || 2, upscale_factor: Number(o.factor) || 2 } }, ctx, 'upscale');
    const big = await fromBlob(r.blob);
    out = big.width === tw ? big : scaled(big, tw, th);
  }
  if (o.sharpen > 0 && o.engine !== 'classic' && !o.ultraFast) out = unsharp(out, o.sharpen);
  ctx.onPreview?.(out);
  return out;
}

// ------------------------------------------------------------------ image → video

const EASE = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

export function videoSize(format: string, w: number, h: number): [number, number] {
  if (format === 'source') {
    const s = Math.min(1, 1920 / Math.max(w, h));
    return [Math.round((w * s) / 2) * 2, Math.round((h * s) / 2) * 2];
  }
  const [a, b] = format.split('x').map(Number);
  return [a, b];
}

/** Ken-Burns camera move recorded in real time; `onCanvas` exposes the live canvas. */
export async function kenBurns(img: HTMLCanvasElement, o: Record<string, any>, ctx: RunCtx & { onCanvas?: (c: HTMLCanvasElement) => void } = {}): Promise<{ blob: Blob; ext: string }> {
  const { mime, ext } = recorderMime();
  const [W, H] = videoSize(o.format, img.width, img.height);
  const c = canvas(W, H);
  const x = ctx2d(c);
  ctx.onCanvas?.(c);
  const motions = ['zoomIn', 'zoomOut', 'panLeft', 'panRight', 'panUp', 'panDown'];
  const motion = o.motion === 'auto' ? (img.width / img.height > W / H * 1.15 ? 'panRight' : img.height / img.width > (H / W) * 1.15 ? 'panDown' : motions[Math.floor(Math.random() * 2)]) : o.motion;
  const k = o.intensity;
  const base = Math.max(W / img.width, H / img.height);
  const rec = new MediaRecorder(c.captureStream(o.fps), { mimeType: mime, videoBitsPerSecond: o.bitrate * 1_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
  const draw = (p: number) => {
    const e = o.easing === 'linear' ? p : EASE(p);
    let zoom = 1 + k;
    let dx = 0;
    let dy = 0;
    if (motion === 'zoomIn') zoom = 1 + k * e;
    else if (motion === 'zoomOut') zoom = 1 + k * (1 - e);
    else if (motion === 'panLeft') dx = (0.5 - e) * k;
    else if (motion === 'panRight') dx = (e - 0.5) * k;
    else if (motion === 'panUp') dy = (0.5 - e) * k;
    else if (motion === 'panDown') dy = (e - 0.5) * k;
    const s = base * zoom;
    const w = img.width * s;
    const h = img.height * s;
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    x.drawImage(img, (W - w) / 2 - dx * w, (H - h) / 2 - dy * h, w, h);
  };
  draw(0);
  rec.start(500);
  const len = o.seconds * 1000;
  await new Promise<void>((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / len);
      draw(p);
      ctx.onStatus?.(`${Math.round(p * o.seconds)} / ${o.seconds} s`, p);
      if (p >= 1 || ctx.shouldStop?.()) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await stopped;
  if (ctx.shouldStop?.()) throw new Error('Cancelled');
  return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext };
}

export async function imageToVideo(img: HTMLCanvasElement, o: Record<string, any>, ctx: RunCtx & { onCanvas?: (c: HTMLCanvasElement) => void } = {}) {
  // UltraFast: local camera move at 720p/24 fps instead of a generative model.
  if (o.ultraFast) return kenBurns(img, { ...o, format: '1280x720', fps: 24, bitrate: Math.min(o.bitrate || 4, 4), motion: o.motion || 'auto', intensity: o.intensity || 0.15, easing: o.easing || 'ease' }, ctx);
  if (o.engine === 'kenburns') return kenBurns(img, o, ctx);
  const [w, h] = videoSize(o.format, img.width, img.height);
  // SVD works at ~1024×576; keep the aspect ratio and multiples of 64.
  const s = Math.min(1, 1024 / Math.max(w, h));
  const r = await cloudRun(
    'img2video',
    o,
    { image: await imageInput(img), prompt: o.prompt, vars: { width: Math.round((w * s) / 64) * 64, height: Math.round((h * s) / 64) * 64, frames: Math.round(o.seconds * o.fps), fps: o.fps, motionBucket: o.motionBucket, duration: o.seconds } },
    ctx,
    'image-to-video',
  );
  const ext = r.type.includes('webp') ? 'webp' : r.type.includes('gif') ? 'gif' : r.type.includes('webm') ? 'webm' : 'mp4';
  return { blob: r.blob, ext };
}

// ------------------------------------------------------------------ cover frames

/** Local cover score: sharpness (Laplacian variance), exposure and contrast. */
export function frameScore(c: HTMLCanvasElement): { score: number; sharp: number; luma: number; contrast: number } {
  const s = scaled(c, 160, Math.max(1, Math.round((160 * c.height) / c.width)));
  const d = ctx2d(s).getImageData(0, 0, s.width, s.height).data;
  const w = s.width;
  const h = s.height;
  const g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) sum += g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const luma = sum / (w * h);
  let v = 0;
  let lv = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      lv += l * l;
      v += (g[i] - luma) ** 2;
      n++;
    }
  const sharp = lv / n;
  const contrast = Math.sqrt(v / n);
  const exposure = 1 - Math.abs(luma - 128) / 128;
  const score = Math.log1p(sharp) * 0.5 + exposure * 2 + Math.min(contrast / 64, 1.2);
  return { score, sharp, luma, contrast };
}

export async function enhanceCover(c: HTMLCanvasElement, o: Record<string, any>, editor: Record<string, any>, ctx: RunCtx = {}) {
  if (o.enhance === 'sharpen') return unsharp(c, 0.6);
  if (o.enhance === 'esrgan') {
    const small = Math.max(c.width, c.height) > 960 ? scaled(c, c.width / 2, c.height / 2) : c;
    const up = await esrgan(small, { shouldStop: ctx.shouldStop, onTile: (d, n, p) => (ctx.onStatus?.(t('job.tile', { d, n }), d / n), ctx.onPreview?.(p)) });
    return scaled(up, c.width, c.height);
  }
  if (o.enhance === 'ai') {
    const r = await cloudRun('editor', editor, { image: await imageInput(c), prompt: o.prompt, negative: editor.negative, vars: { steps: editor.steps, cfg: editor.cfg, strength: Math.min(editor.strength, 0.35), checkpoint: editor.checkpoint } }, ctx, 'video-cover');
    return scaled(await fromBlob(r.blob), c.width, c.height);
  }
  return c;
}

/** Encodes a result; JPEG has no alpha channel, so transparency becomes white. */
export function encode(c: HTMLCanvasElement, format: string, quality = 92) {
  let src = c;
  if (format === 'jpg') {
    src = canvas(c.width, c.height);
    const x = ctx2d(src);
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(c, 0, 0);
  }
  return toBlob(src, MIME[format] ?? 'image/png', quality / 100);
}
