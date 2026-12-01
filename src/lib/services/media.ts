// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Media access inside the web view. The platform's own decoders (WebKit,
 * WebView2, Android WebView) handle formats the Rust side cannot (HEIC on
 * Apple devices, H.265/H.264 video without ffmpeg …). Pixels are reduced to
 * tiny thumbnails right here – full images never leave the device unless the
 * user enabled sending downscaled images to an AI service.
 */
import { convertFileSrc } from '@tauri-apps/api/core';
import { api, type ImageInput, type Pending } from './api';
import { cancelled, jobs } from '../stores/jobs.svelte';
import { decodeImageElement } from './imageDecode';
import { t } from '../i18n/index.svelte';

export const THUMB = 64;

/** Gives the browser a chance to paint and handle clicks (e.g. "Cancel") between heavy steps. */
export const yieldUI = () => new Promise<void>((r) => setTimeout(r, 0));

export const mediaUrl = (path: string) => convertFileSrc(path, 'media');

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: timeout`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

function once(el: EventTarget, ok: string, fail = 'error'): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => (el.removeEventListener(ok, done), el.removeEventListener(fail, err), resolve());
    const err = () => (el.removeEventListener(ok, done), el.removeEventListener(fail, err), reject(new Error(`cannot decode (${fail})`)));
    el.addEventListener(ok, done);
    el.addEventListener(fail, err);
  });
}

export async function loadImage(path: string): Promise<HTMLImageElement> {
  const src = mediaUrl(path);
  if (!src) throw new Error(t('media.notAvailable'));
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = src;
  try {
    await withTimeout(img.decode(), 20000, 'image');
    return img;
  } catch (e) {
    if (String((e as Error)?.message).includes('timeout')) throw e;
    // TIFF, a mislabelled file … – read the real format and use the fallbacks (services/imageDecode.ts).
    const blob = await (await fetch(src)).blob();
    return decodeImageElement(blob);
  }
}

export async function loadVideo(path: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = mediaUrl(path);
  await withTimeout(once(v, 'loadeddata'), 20000, 'video');
  return v;
}

export async function seek(v: HTMLVideoElement, t: number) {
  if (Math.abs(v.currentTime - t) < 0.01) return;
  const p = once(v, 'seeked');
  v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.05));
  await withTimeout(p, 10000, 'seek');
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

type Drawable = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
const dims = (s: Drawable) =>
  s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height];

/** Two-step downscale (→256 → 64) to avoid aliasing; returns base64 RGB24. */
export function thumbRgb(src: Drawable): string {
  const mid = canvas(256, 256);
  mid.ctx.drawImage(src, 0, 0, 256, 256);
  const small = canvas(THUMB, THUMB);
  small.ctx.drawImage(mid.c, 0, 0, THUMB, THUMB);
  const rgba = small.ctx.getImageData(0, 0, THUMB, THUMB).data;
  const rgb = new Uint8Array(THUMB * THUMB * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  return bytesToB64(rgb);
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function samplePositions(duration: number, n: number, skipStartPct: number, skipEndPct: number) {
  const s = Math.min(skipStartPct / 100, 0.45);
  const e = Math.min(skipEndPct / 100, 0.45);
  return Array.from({ length: Math.max(1, n) }, (_, i) => duration * (s + (1 - s - e) * ((i + 0.5) / n)));
}

/** Decodes pending items (no ffmpeg / unsupported formats) and submits their signatures. */
export async function processPending(pending: Pending[], job: string, skipStart: number, skipEnd: number) {
  let done = 0;
  for (const p of pending) {
    await yieldUI();
    if (cancelled.has(job)) break;
    jobs.local(job, 'webview', done++, pending.length, p.path);
    try {
      if (p.kind === 'video') {
        const v = await loadVideo(p.path);
        const frames = [];
        for (const t of samplePositions(v.duration, p.frames, skipStart, skipEnd)) {
          await seek(v, t);
          frames.push({ t, rgb: thumbRgb(v) });
        }
        await api.submitFrames({ id: p.id, duration: v.duration, width: v.videoWidth, height: v.videoHeight, frames });
        v.removeAttribute('src');
        v.load();
      } else {
        const img = await loadImage(p.path);
        await api.submitFrames({ id: p.id, width: img.naturalWidth, height: img.naturalHeight, frames: [{ t: 0, rgb: thumbRgb(img) }] });
      }
    } catch (e) {
      await api.submitFrames({ id: p.id, frames: [], error: String((e as Error)?.message ?? e) }).catch(() => {});
    }
  }
}

function toJpeg(c: HTMLCanvasElement, quality: number): ImageInput {
  const url = c.toDataURL('image/jpeg', quality / 100);
  return { b64: url.slice(url.indexOf(',') + 1), w: c.width, h: c.height };
}

function fit(w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/**
 * Prepares the single image an AI model sees for one media item:
 * photos are downscaled; videos become ONE contact sheet of n frames
 * (one image costs far fewer tokens than n separate images).
 */
export async function aiImage(path: string, kind: string, maxSide: number, quality: number, frames: number, duration?: number): Promise<ImageInput> {
  if (kind !== 'video') {
    const img = await loadImage(path);
    const [w, h] = fit(img.naturalWidth, img.naturalHeight, maxSide);
    const { c, ctx } = canvas(w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return toJpeg(c, quality);
  }
  const v = await loadVideo(path);
  const n = Math.max(1, Math.min(9, frames));
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const [fw, fh] = fit(v.videoWidth || 16, v.videoHeight || 9, maxSide / cols);
  const { c, ctx } = canvas(fw * cols, fh * rows);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  const ts = samplePositions(duration ?? v.duration, n, 5, 5);
  for (let i = 0; i < ts.length; i++) {
    await seek(v, ts[i]);
    ctx.drawImage(v, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh);
  }
  v.removeAttribute('src');
  v.load();
  return toJpeg(c, quality);
}

/** Two items side by side in one image (duplicate verification costs one image). */
export async function pairImage(a: { path: string; kind: string }, b: { path: string; kind: string }, maxSide: number, quality: number) {
  const half = Math.round(maxSide / 2);
  const [ia, ib] = await Promise.all([aiImage(a.path, a.kind, half, 92, 4), aiImage(b.path, b.kind, half, 92, 4)]);
  const load = async (i: ImageInput) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${i.b64}`;
    await img.decode();
    return img;
  };
  const [la, lb] = await Promise.all([load(ia), load(ib)]);
  const h = Math.max(la.height, lb.height);
  const gap = 8;
  const { c, ctx } = canvas(la.width + lb.width + gap, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(la, 0, 0);
  ctx.drawImage(lb, la.width + gap, 0);
  return toJpeg(c, quality);
}

/** Decodes the audio track in the web view → 16 kHz mono WAV (base64) for speech recognition. */
export async function audioWav(path: string, maxSeconds: number): Promise<string> {
  const buf = await (await fetch(mediaUrl(path))).arrayBuffer();
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  const decoded = await ctx.decodeAudioData(buf);
  await ctx.close();
  const secs = Math.min(decoded.duration, maxSeconds);
  const off = new OfflineAudioContext(1, Math.ceil(secs * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start(0, 0, secs);
  const pcm = (await off.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true);
  out.setUint32(28, 32000, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return bytesToB64(new Uint8Array(out.buffer));
}

export { dims };
