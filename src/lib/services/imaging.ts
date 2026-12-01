// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Canvas helpers shared by the image tools (background removal, upscaling, editor). */
import { loadImage, loadVideo, seek } from './media';

/**
 * Largest canvas the web view can allocate. WebKit (macOS/iOS app, Safari)
 * refuses canvases above 16 777 216 pixels; Chromium allows far more.
 */
// `navigator` is missing in Node < 21 (unit tests on the CI runner).
const UA = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const WEBKIT = /AppleWebKit/.test(UA) && !/Chrome|Chromium|Edg|Android/.test(UA);
export const MAX_PIXELS = WEBKIT ? 16_000_000 : 120_000_000;

/** Scale (≤ 1) that keeps w × h within `max` pixels. */
export const fitPixels = (w: number, h: number, max = MAX_PIXELS) => Math.min(1, Math.sqrt(max / Math.max(1, w * h)));

export function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement) {
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  return x;
}

/** Loads a photo (or a video frame at `t`) into a canvas, optionally limited in size. */
export async function toCanvas(path: string, kind = 'image', maxSide = 0, t = 0): Promise<HTMLCanvasElement> {
  const src = kind === 'video' ? await loadVideo(path) : await loadImage(path);
  if (src instanceof HTMLVideoElement) await seek(src, t);
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
  const h = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
  const s = Math.min(maxSide ? Math.min(1, maxSide / Math.max(w, h)) : 1, fitPixels(w, h));
  const c = canvas(w * s, h * s);
  ctx2d(c).drawImage(src, 0, 0, c.width, c.height);
  if (src instanceof HTMLVideoElement) (src.removeAttribute('src'), src.load());
  return c;
}

export function scaled(src: HTMLCanvasElement | ImageBitmap, w: number, h: number) {
  const c = canvas(w, h);
  ctx2d(c).drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export async function fromBlob(b: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(b);
  const c = scaled(bmp, bmp.width, bmp.height);
  bmp.close();
  return c;
}

export function toBlob(c: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality));
}

export async function blobToB64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export function b64ToBlob(b64: string, type: string): Blob {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new Blob([u], { type });
}

/** Classic high-quality upscale: stepwise resampling plus an unsharp mask. */
export function classicUpscale(src: HTMLCanvasElement, factor: number, sharpen: number): HTMLCanvasElement {
  let cur = src;
  let w = src.width;
  let h = src.height;
  const tw = Math.round(src.width * factor);
  const th = Math.round(src.height * factor);
  while (w < tw || h < th) {
    w = Math.min(tw, w * 2);
    h = Math.min(th, h * 2);
    cur = scaled(cur, w, h);
  }
  return sharpen > 0 ? unsharp(cur, sharpen) : cur;
}

/** Unsharp mask: original + amount × (original − blurred). */
export function unsharp(c: HTMLCanvasElement, amount: number, radius = 1.2): HTMLCanvasElement {
  const blur = canvas(c.width, c.height);
  const b = ctx2d(blur);
  b.filter = `blur(${radius}px)`;
  b.drawImage(c, 0, 0);
  const o = ctx2d(c).getImageData(0, 0, c.width, c.height);
  const bl = b.getImageData(0, 0, c.width, c.height).data;
  const d = o.data;
  for (let i = 0; i < d.length; i += 4)
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, d[i + k] + amount * (d[i + k] - bl[i + k])));
  const out = canvas(c.width, c.height);
  ctx2d(out).putImageData(o, 0, 0);
  return out;
}

/** Applies a [0..1] alpha mask (any size) to an image; feather softens the edge. */
export function applyMask(img: HTMLCanvasElement, mask: Float32Array, mw: number, mh: number, threshold: number, feather: number): HTMLCanvasElement {
  const m = canvas(mw, mh);
  const md = ctx2d(m).createImageData(mw, mh);
  for (let i = 0; i < mask.length; i++) {
    let a = mask[i];
    if (threshold > 0) a = a < threshold ? 0 : Math.min(1, (a - threshold) / Math.max(0.01, 1 - threshold) + 0.0);
    md.data[i * 4 + 3] = Math.round(a * 255);
  }
  ctx2d(m).putImageData(md, 0, 0);
  const big = canvas(img.width, img.height);
  const bx = ctx2d(big);
  if (feather > 0) bx.filter = `blur(${feather}px)`;
  bx.drawImage(m, 0, 0, img.width, img.height);
  const out = canvas(img.width, img.height);
  const ox = ctx2d(out);
  ox.drawImage(img, 0, 0);
  ox.globalCompositeOperation = 'destination-in';
  ox.drawImage(big, 0, 0);
  return out;
}

/**
 * UltraFast background mask without a model: the background colour is taken
 * from the image border and flood-filled inwards on a small copy. Good for
 * product shots and plain backgrounds, rough for busy scenes.
 */
export function borderKeyMask(img: HTMLCanvasElement, side = 320): { mask: Float32Array; w: number; h: number } {
  const s = Math.min(1, side / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const d = ctx2d(scaled(img, w, h)).getImageData(0, 0, w, h).data;
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const med = [0, 1, 2].map((c) => {
    const v = border.map((i) => d[i * 4 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const dist = (i: number) => Math.hypot(d[i * 4] - med[0], d[i * 4 + 1] - med[1], d[i * 4 + 2] - med[2]);
  const spread = border.reduce((a, i) => a + dist(i), 0) / border.length;
  const tol = Math.min(90, Math.max(26, spread * 2.5));
  const bg = new Uint8Array(w * h);
  const stack = border.filter((i) => dist(i) < tol);
  for (const i of stack) bg[i] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < w * h && !bg[j] && dist(j) < tol) {
        bg[j] = 1;
        stack.push(j);
      }
    }
  }
  const mask = new Float32Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = bg[i] ? 0 : 1;
  return { mask, w, h };
}

/** Puts a transparent cut-out on a colour, a blurred copy of the original, or keeps it transparent. */
export function composeBackground(cut: HTMLCanvasElement, original: HTMLCanvasElement, mode: string, color: string): HTMLCanvasElement {
  if (mode === 'transparent') return cut;
  const out = canvas(cut.width, cut.height);
  const x = ctx2d(out);
  if (mode === 'blur') {
    x.filter = 'blur(18px)';
    x.drawImage(original, 0, 0);
    x.filter = 'none';
  } else {
    x.fillStyle = color;
    x.fillRect(0, 0, out.width, out.height);
  }
  x.drawImage(cut, 0, 0);
  return out;
}

/** Simple local adjustments for the editor (CSS filter pipeline on canvas). */
export function adjust(src: HTMLCanvasElement, a: { brightness: number; contrast: number; saturation: number; rotate: number; flipH: boolean; flipV: boolean; filter: string }) {
  const rot = ((a.rotate % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const out = canvas(swap ? src.height : src.width, swap ? src.width : src.height);
  const x = ctx2d(out);
  const extra = { none: '', bw: 'grayscale(1)', sepia: 'sepia(0.8)', vivid: 'saturate(1.4) contrast(1.1)', cool: 'hue-rotate(-12deg) saturate(1.1)', warm: 'sepia(0.25) saturate(1.2)' }[a.filter] ?? '';
  x.filter = `brightness(${a.brightness}) contrast(${a.contrast}) saturate(${a.saturation}) ${extra}`;
  x.translate(out.width / 2, out.height / 2);
  x.rotate((rot * Math.PI) / 180);
  x.scale(a.flipH ? -1 : 1, a.flipV ? -1 : 1);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

export function crop(src: HTMLCanvasElement, aspect: string): HTMLCanvasElement {
  const r = { '1:1': 1, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16 }[aspect];
  if (!r) return src;
  let w = src.width;
  let h = w / r;
  if (h > src.height) (h = src.height), (w = h * r);
  const out = canvas(w, h);
  ctx2d(out).drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, w, h);
  return out;
}
