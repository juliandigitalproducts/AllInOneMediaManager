// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Generative image/video engines: ComfyUI (local or LAN), Replicate, fal.ai and
 * the OpenAI Images API. Requests are built here and executed by the backend
 * command `media_http`, which checks permissions, adds the key from the
 * keychain and writes every call to the transfer log.
 */
import { api } from './api';
import { b64ToBlob } from './imaging';
import { settings } from '../stores/settings.svelte';
import type { ProviderConfig } from '../settings/schema';

export type GenKind = 'comfyui' | 'replicate' | 'fal' | 'openai';
export const GEN_KINDS: GenKind[] = ['comfyui', 'replicate', 'fal', 'openai'];

interface Res {
  status: number;
  json?: any;
  b64?: string;
  contentType: string;
}
interface Part {
  name: string;
  filename?: string;
  content_type?: string;
  b64?: string;
  text?: string;
}

export interface GenInput {
  /** PNG/JPEG as base64 (without data: prefix). */
  image?: { b64: string; type: string };
  mask?: { b64: string; type: string };
  prompt?: string;
  negative?: string;
  /** Values for the `{{name}}` placeholders of a ComfyUI workflow / extra model input. */
  vars?: Record<string, string | number | boolean>;
}

export interface GenOptions {
  providerId: string;
  model: string;
  workflow?: string;
  /** JSON object merged into the model input (Replicate / fal) or OpenAI form. */
  extra?: string;
  imageField?: string;
  purpose: string;
  onStatus?: (msg: string, frac?: number) => void;
  shouldStop?: () => boolean;
}

export interface GenResult {
  blob: Blob;
  type: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function genProviders(kinds: GenKind[] = GEN_KINDS): ProviderConfig[] {
  return (settings.value.ai.providers as ProviderConfig[]).filter((p) => kinds.includes(p.kind as GenKind));
}

export const providerKind = (id: string) => (settings.value.ai.providers as ProviderConfig[]).find((p) => p.id === id)?.kind as GenKind | undefined;

async function http(providerId: string, purpose: string, method: string, url: string, body: { json?: unknown; multipart?: Part[]; headers?: [string, string][] } = {}, images = 0): Promise<Res> {
  const r = await api.call<Res>('media_http', { req: { providerId, method, url, purpose, images, ...body } });
  if (r.status >= 400) throw new Error(`HTTP ${r.status}: ${JSON.stringify(r.json ?? '').slice(0, 300)}`);
  return r;
}

function parseExtra(extra?: string): Record<string, unknown> {
  if (!extra?.trim()) return {};
  try {
    const v = JSON.parse(extra);
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new Error('Extra parameters are not valid JSON');
  }
}

const dataUri = (i: { b64: string; type: string }) => `data:${i.type};base64,${i.b64}`;

/** Fetches a result file (URL from a provider CDN) through the backend. */
async function fetchResult(providerId: string, purpose: string, url: string): Promise<GenResult> {
  if (url.startsWith('data:')) {
    const [head, b64] = url.split(',', 2);
    const type = head.slice(5).split(';')[0];
    return { blob: b64ToBlob(b64, type), type };
  }
  const r = await http(providerId, purpose, 'GET', url);
  if (!r.b64) throw new Error('Empty result');
  const type = r.contentType.split(';')[0] || 'application/octet-stream';
  return { blob: b64ToBlob(r.b64, type), type };
}

/** First URL found in a model output (string, array, {url}, {images:[{url}]}, {video:{url}} …). */
export function firstUrl(v: any): string | undefined {
  if (!v) return undefined;
  if (typeof v === 'string') return /^(https?:|data:)/.test(v) ? v : undefined;
  if (Array.isArray(v)) {
    for (const x of v) {
      const u = firstUrl(x);
      if (u) return u;
    }
    return undefined;
  }
  if (typeof v === 'object') {
    for (const k of ['url', 'video', 'image', 'images', 'output', 'videos', 'file']) {
      const u = firstUrl(v[k]);
      if (u) return u;
    }
    for (const x of Object.values(v)) {
      const u = firstUrl(x);
      if (u) return u;
    }
  }
  return undefined;
}

// ------------------------------------------------------------------ Replicate

async function replicate(i: GenInput, o: GenOptions): Promise<GenResult> {
  const input: Record<string, unknown> = { ...(i.prompt ? { prompt: i.prompt } : {}), ...(i.vars ?? {}), ...parseExtra(o.extra) };
  if (i.image) input[o.imageField || 'image'] = dataUri(i.image);
  if (i.mask) input.mask = dataUri(i.mask);
  const [name, version] = o.model.split(':');
  const start = version ? { url: 'predictions', json: { version, input } } : { url: `models/${name}/predictions`, json: { input } };
  let r = await http(o.providerId, o.purpose, 'POST', start.url, { json: start.json, headers: [['Prefer', 'wait=55']] }, i.image ? 1 : 0);
  let p = r.json;
  const t0 = Date.now();
  while (p && !['succeeded', 'failed', 'canceled'].includes(p.status)) {
    if (o.shouldStop?.()) {
      await http(o.providerId, o.purpose, 'POST', `predictions/${p.id}/cancel`).catch(() => {});
      throw new Error('Cancelled');
    }
    o.onStatus?.(`${p.status} · ${Math.round((Date.now() - t0) / 1000)} s`);
    await sleep(2000);
    r = await http(o.providerId, o.purpose, 'GET', `predictions/${p.id}`);
    p = r.json;
  }
  if (p?.status !== 'succeeded') throw new Error(p?.error ? String(p.error) : `Replicate: ${p?.status ?? 'no response'}`);
  const url = firstUrl(p.output);
  if (!url) throw new Error('Replicate returned no file');
  return fetchResult(o.providerId, o.purpose, url);
}

// ------------------------------------------------------------------ fal.ai (queue API)

async function fal(i: GenInput, o: GenOptions): Promise<GenResult> {
  const input: Record<string, unknown> = { ...(i.prompt ? { prompt: i.prompt } : {}), ...(i.vars ?? {}), ...parseExtra(o.extra) };
  if (i.image) input[o.imageField || 'image_url'] = dataUri(i.image);
  if (i.mask) input.mask_url = dataUri(i.mask);
  const q = (await http(o.providerId, o.purpose, 'POST', o.model, { json: input }, i.image ? 1 : 0)).json;
  const statusUrl: string = q.status_url;
  const responseUrl: string = q.response_url;
  const t0 = Date.now();
  for (;;) {
    if (o.shouldStop?.()) {
      if (q.cancel_url) await http(o.providerId, o.purpose, 'PUT', q.cancel_url).catch(() => {});
      throw new Error('Cancelled');
    }
    const s = (await http(o.providerId, o.purpose, 'GET', statusUrl)).json;
    if (s.status === 'COMPLETED') break;
    if (s.status === 'FAILED' || s.error) throw new Error(String(s.error ?? 'fal.ai: failed'));
    o.onStatus?.(`${s.status === 'IN_QUEUE' ? `queue #${s.queue_position ?? '?'}` : s.status.toLowerCase()} · ${Math.round((Date.now() - t0) / 1000)} s`);
    await sleep(1500);
  }
  const out = (await http(o.providerId, o.purpose, 'GET', responseUrl)).json;
  const url = firstUrl(out);
  if (!url) throw new Error('fal.ai returned no file');
  return fetchResult(o.providerId, o.purpose, url);
}

// ------------------------------------------------------------------ OpenAI Images

async function openai(i: GenInput, o: GenOptions): Promise<GenResult> {
  const extra = parseExtra(o.extra);
  let r: Res;
  if (i.image) {
    const parts: Part[] = [
      { name: 'model', text: o.model || 'gpt-image-1' },
      { name: 'prompt', text: i.prompt ?? '' },
      { name: 'image', filename: 'image.png', content_type: i.image.type, b64: i.image.b64 },
      ...Object.entries(extra).map(([name, v]) => ({ name, text: String(v) })),
    ];
    if (i.mask) parts.push({ name: 'mask', filename: 'mask.png', content_type: 'image/png', b64: i.mask.b64 });
    r = await http(o.providerId, o.purpose, 'POST', 'images/edits', { multipart: parts }, 1);
  } else {
    r = await http(o.providerId, o.purpose, 'POST', 'images/generations', { json: { model: o.model || 'gpt-image-1', prompt: i.prompt ?? '', ...extra } });
  }
  const d = r.json?.data?.[0];
  if (d?.b64_json) return { blob: b64ToBlob(d.b64_json, 'image/png'), type: 'image/png' };
  if (d?.url) return fetchResult(o.providerId, o.purpose, d.url);
  throw new Error('OpenAI returned no image');
}

// ------------------------------------------------------------------ ComfyUI

/** Replaces `{{name}}` placeholders; a string that is only a placeholder takes the value's type. */
export function fillWorkflow(node: any, vars: Record<string, unknown>): any {
  if (typeof node === 'string') {
    const whole = node.match(/^\{\{(\w+)\}\}$/);
    if (whole && whole[1] in vars) return vars[whole[1]];
    return node.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  if (Array.isArray(node)) return node.map((x) => fillWorkflow(x, vars));
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fillWorkflow(v, vars)]));
  return node;
}

async function comfy(i: GenInput, o: GenOptions): Promise<GenResult> {
  if (!o.workflow?.trim()) throw new Error('No ComfyUI workflow (API format) configured');
  let wf: any;
  try {
    wf = JSON.parse(o.workflow);
  } catch {
    throw new Error('The ComfyUI workflow is not valid JSON (use "Save (API format)" in ComfyUI)');
  }
  const vars: Record<string, unknown> = { prompt: i.prompt ?? '', negative: i.negative ?? '', seed: Math.floor(Math.random() * 2 ** 31), ...(i.vars ?? {}), ...parseExtra(o.extra) };
  for (const [key, img] of [['image', i.image], ['mask', i.mask]] as const) {
    if (!img) continue;
    const up = await http(o.providerId, o.purpose, 'POST', 'upload/image', {
      multipart: [
        { name: 'image', filename: `aiomm-${key}-${Date.now()}.png`, content_type: img.type, b64: img.b64 },
        { name: 'overwrite', text: 'true' },
      ],
    }, 1);
    vars[key] = up.json?.subfolder ? `${up.json.subfolder}/${up.json.name}` : up.json?.name;
  }
  const clientId = `aiomm-${crypto.randomUUID().slice(0, 8)}`;
  const q = (await http(o.providerId, o.purpose, 'POST', 'prompt', { json: { prompt: fillWorkflow(wf, vars), client_id: clientId } })).json;
  const id: string = q.prompt_id;
  if (!id) throw new Error(`ComfyUI rejected the workflow: ${JSON.stringify(q.node_errors ?? q).slice(0, 300)}`);
  const t0 = Date.now();
  for (;;) {
    if (o.shouldStop?.()) {
      await http(o.providerId, o.purpose, 'POST', 'interrupt').catch(() => {});
      throw new Error('Cancelled');
    }
    const h = (await http(o.providerId, o.purpose, 'GET', `history/${id}`)).json?.[id];
    if (h?.status?.status_str === 'error') throw new Error(`ComfyUI: ${JSON.stringify(h.status.messages?.at(-1) ?? '').slice(0, 300)}`);
    if (h?.outputs && Object.keys(h.outputs).length) {
      const files = Object.values<any>(h.outputs).flatMap((x) => [...(x.videos ?? []), ...(x.gifs ?? []), ...(x.images ?? [])]);
      const f = files.find((x) => x.type === 'output') ?? files[0];
      if (!f) throw new Error('ComfyUI produced no file');
      const r = await http(o.providerId, o.purpose, 'GET', `view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder ?? '')}&type=${f.type ?? 'output'}`);
      const type = r.contentType.split(';')[0] || 'image/png';
      return { blob: b64ToBlob(r.b64 ?? '', type), type };
    }
    o.onStatus?.(`ComfyUI · ${Math.round((Date.now() - t0) / 1000)} s`);
    await sleep(1000);
  }
}

/** Runs one generation on the given provider (its kind selects the engine). */
export async function generate(i: GenInput, o: GenOptions): Promise<GenResult> {
  const kind = providerKind(o.providerId);
  if (!kind) throw new Error('Please choose a provider for this engine (AI page → Providers)');
  switch (kind) {
    case 'replicate':
      return replicate(i, o);
    case 'fal':
      return fal(i, o);
    case 'comfyui':
      return comfy(i, o);
    case 'openai':
      return openai(i, o);
    default:
      throw new Error(`Provider type '${kind}' cannot generate images`);
  }
}
