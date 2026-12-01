// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * On-device AI with ONNX Runtime Web (MIT, © Microsoft). Runs in the app's web
 * view and in the browser version – images never leave the device.
 * Bundled models: U²-Net portable (Apache-2.0, © Xuebin Qin et al.) and
 * Real-ESRGAN general x4 v3 (BSD-3-Clause, © Xintao Wang et al.).
 */
import { canvas, ctx2d } from './imaging';
import { mediaUrl } from './media';

type Ort = typeof import('onnxruntime-web');
let ort: Ort | null = null;
const sessions = new Map<string, Promise<any>>();
const base = () => (import.meta.env.VITE_WEB ? './' : '/');

async function runtime(): Promise<Ort> {
  if (!ort) {
    ort = await import('onnxruntime-web');
    // Absolute URL: a relative path would resolve against the bundled module, not the page.
    ort.env.wasm.wasmPaths = new URL(`${base()}ort/`, document.baseURI).href;
    ort.env.wasm.numThreads = 1; // no SharedArrayBuffer needed (works on any webspace)
    ort.env.logLevel = 'error';
  }
  return ort;
}

/** Models whose operators the WebGPU backend cannot run (e.g. MaxPool with ceil_mode in U²-Net). */
const cpuOnly = new Set<string>(['u2netp.onnx']);

/** `model` is a bundled file name (e.g. "u2netp.onnx"), an https URL or an absolute path of a downloaded model. */
function session(model: string, gpu: boolean): Promise<any> {
  const key = `${gpu ? 'gpu' : 'cpu'}:${model}`;
  let s = sessions.get(key);
  if (!s) {
    s = (async () => {
      const o = await runtime();
      const url = /^https:\/\//.test(model) ? model : model.includes('/') || model.includes('\\') ? mediaUrl(model) : `${base()}models/${model}`;
      const buf = await (await fetch(url)).arrayBuffer();
      // NCHW: the NHWC layout transform of the WebGPU backend breaks the final Clip of Real-ESRGAN.
      return o.InferenceSession.create(buf, { executionProviders: [gpu ? ({ name: 'webgpu', preferredLayout: 'NCHW' } as any) : 'wasm'] });
    })();
    sessions.set(key, s);
    s.catch(() => sessions.delete(key));
  }
  return s;
}

/**
 * ONNX Runtime Web cannot execute two inferences at the same time (e.g. a job
 * still finishing on another page). All runs therefore go through one queue.
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Runs a model on the GPU (WebGPU) when available and falls back to the CPU
 * (WebAssembly) if the GPU backend is missing or cannot execute an operator.
 */
function run(model: string, feeds: (s: any) => Record<string, unknown>): Promise<{ s: any; out: any }> {
  return exclusive(() => runNow(model, feeds));
}

async function runNow(model: string, feeds: (s: any) => Record<string, unknown>): Promise<{ s: any; out: any }> {
  if ('gpu' in navigator && !cpuOnly.has(model)) {
    try {
      const s = await session(model, true);
      return { s, out: await s.run(feeds(s)) };
    } catch (e) {
      console.warn(`WebGPU failed for ${model}, using CPU`, e);
      cpuOnly.add(model);
    }
  }
  const s = await session(model, false);
  return { s, out: await s.run(feeds(s)) };
}

function toTensor(o: Ort, c: HTMLCanvasElement, w: number, h: number, mean = [0, 0, 0], std = [1, 1, 1]) {
  const t = canvas(w, h);
  ctx2d(t).drawImage(c, 0, 0, w, h);
  const d = ctx2d(t).getImageData(0, 0, w, h).data;
  const out = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) out[k * w * h + i] = (d[i * 4 + k] / 255 - mean[k]) / std[k];
  return new o.Tensor('float32', out, [1, 3, h, w]);
}

/** Foreground probability mask (0..1) for an image, at the model's resolution. */
export async function foregroundMask(img: HTMLCanvasElement, model = 'u2netp.onnx', size = 320): Promise<{ mask: Float32Array; w: number; h: number }> {
  const o = await runtime();
  const input = toTensor(o, img, size, size, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
  const { s, out } = await run(model, (s) => ({ [s.inputNames[0]]: input }));
  const data = out[s.outputNames[0]].data as Float32Array;
  let min = Infinity;
  let max = -Infinity;
  for (const v of data) (min = Math.min(min, v)), (max = Math.max(max, v));
  const mask = new Float32Array(size * size);
  for (let i = 0; i < mask.length; i++) mask[i] = (data[i] - min) / Math.max(1e-6, max - min);
  return { mask, w: size, h: size };
}

/**
 * Real-ESRGAN ×4, processed in overlapping tiles so large photos fit in memory.
 * `onTile` reports progress and the partially upscaled image for live preview.
 */
export async function esrgan(img: HTMLCanvasElement, opts: { model?: string; tile?: number; overlap?: number; onTile?: (done: number, total: number, partial: HTMLCanvasElement) => void; shouldStop?: () => boolean } = {}) {
  const o = await runtime();
  const model = opts.model ?? 'realesr-general-x4v3.onnx';
  const tile = opts.tile ?? 192;
  const pad = opts.overlap ?? 12;
  const scale = 4;
  const out = canvas(img.width * scale, img.height * scale);
  const ox = ctx2d(out);
  // Smooth upscale as a base: the live preview shows the whole photo getting sharper tile by tile.
  ox.drawImage(img, 0, 0, out.width, out.height);
  const src = ctx2d(img);
  const cols = Math.ceil(img.width / tile);
  const rows = Math.ceil(img.height / tile);
  let n = 0;
  for (let ty = 0; ty < rows; ty++)
    for (let tx = 0; tx < cols; tx++) {
      if (opts.shouldStop?.()) throw new Error('Cancelled');
      const x0 = tx * tile;
      const y0 = ty * tile;
      const x1 = Math.min(img.width, x0 + tile);
      const y1 = Math.min(img.height, y0 + tile);
      const px0 = Math.max(0, x0 - pad);
      const py0 = Math.max(0, y0 - pad);
      const px1 = Math.min(img.width, x1 + pad);
      const py1 = Math.min(img.height, y1 + pad);
      const w = px1 - px0;
      const h = py1 - py0;
      const d = src.getImageData(px0, py0, w, h).data;
      const arr = new Float32Array(3 * w * h);
      for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) arr[k * w * h + i] = d[i * 4 + k] / 255;
      const input = new o.Tensor('float32', arr, [1, 3, h, w]);
      const { s, out: res } = await run(model, (s) => ({ [s.inputNames[0]]: input }));
      const r = res[s.outputNames[0]];
      const [, , oh, ow] = r.dims as number[];
      const od = r.data as Float32Array;
      const tc = canvas(ow, oh);
      const id = ctx2d(tc).createImageData(ow, oh);
      for (let i = 0; i < ow * oh; i++) {
        for (let k = 0; k < 3; k++) id.data[i * 4 + k] = Math.max(0, Math.min(255, Math.round(od[k * ow * oh + i] * 255)));
        id.data[i * 4 + 3] = 255;
      }
      ctx2d(tc).putImageData(id, 0, 0);
      const sx = (x0 - px0) * scale;
      const sy = (y0 - py0) * scale;
      ox.drawImage(tc, sx, sy, (x1 - x0) * scale, (y1 - y0) * scale, x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale);
      opts.onTile?.(++n, cols * rows, out);
      await new Promise((r2) => setTimeout(r2, 0));
    }
  return out;
}
