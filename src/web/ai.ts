// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Browser port of src-tauri/src/ai (client + task prompts). Requests go straight
 * from this browser to the AI service – never through the web server.
 * Local servers must allow the page's origin (Ollama: OLLAMA_ORIGINS, LM Studio: CORS).
 */
import { db, saveDb, now } from './store';
import { reachOf } from '../lib/services/route';
import { t } from '../lib/i18n/index.svelte';

export interface Provider {
  id: string;
  name: string;
  kind: string;
  baseUrl: string;
  model: string;
  visionModel: string;
  sttModel: string;
  jsonMode: boolean;
  imageDetail: string;
  timeoutS: number;
}

export interface Usage {
  tokensIn: number;
  tokensOut: number;
  requests: number;
  cached: number;
  providers: string[];
}
export const newUsage = (): Usage => ({ tokensIn: 0, tokensOut: 0, requests: 0, cached: 0, providers: [] });

let settingsRef: () => any = () => ({});
export const bindSettings = (fn: () => any) => (settingsRef = fn);
const perms = () => settingsRef().permissions ?? {};

/**
 * M10: API keys of the web version. Several apps share the web space, and localStorage is readable by every page of
 * the same origin. Keys are therefore kept in sessionStorage (this tab, gone when it closes) unless the user switches
 * on "Remember keys in this browser". Keys saved by older versions are moved over on first use.
 */
const remember = () => !!settingsRef().ai?.rememberKeysInBrowser;
export const keyFor = (id: string) => {
  const k = `aiomm-key-${id}`;
  const session = sessionStorage.getItem(k);
  if (session) return session;
  const stored = localStorage.getItem(k);
  if (stored && !remember()) {
    sessionStorage.setItem(k, stored);
    localStorage.removeItem(k);
  }
  return stored ?? '';
};
export const setKey = (id: string, key: string) => {
  const k = `aiomm-key-${id}`;
  if (!key) {
    sessionStorage.removeItem(k);
    localStorage.removeItem(k);
    return;
  }
  sessionStorage.setItem(k, key);
  if (remember()) localStorage.setItem(k, key);
  else localStorage.removeItem(k);
};

const denied = (what: string) => new Error(`Permission denied: ${what}`);

export function checkReach(baseUrl: string) {
  const r = reachOf(baseUrl);
  if (r === 'device') return r;
  if (!perms().network) throw denied('network');
  if (r === 'internet' && !perms().remoteAi) throw denied('remoteAi');
  return r;
}

export function providerById(id: string): Provider {
  const p = (settingsRef().ai?.providers ?? []).find((x: Provider) => x.id === id);
  if (!p) throw new Error(`AI provider '${id}' is not configured`);
  return p;
}

/** Requests in flight per provider (double-power load balancing). */
const busy = new Map<string, number>();

export function route(stage: 'vision' | 'reason' | 'verify'): Provider[] {
  const ai = settingsRef().ai ?? {};
  const get = (k: string) => (ai[k] ? (ai.providers ?? []).find((p: Provider) => p.id === ai[k]) : undefined);
  const local = get('localProvider');
  const local2 = ai.localProvider2 !== ai.localProvider ? get('localProvider2') : undefined;
  const remote = get('remoteProvider');
  // "both": the less busy local server first, the other one as fallback.
  const both = () => [local, local2].filter(Boolean).sort((x, y) => (busy.get(x!.id) ?? 0) - (busy.get(y!.id) ?? 0));
  const pick = (w: string) =>
    (w === 'remote' ? [remote] : w === 'cascade' ? [local, remote] : w === 'local2' ? [local2] : w === 'both' ? both() : [local]).filter(Boolean) as Provider[];
  let list: Provider[];
  if (ai.mode === 'remote') list = pick('remote');
  else if (ai.mode === 'double') {
    const d = ai.double ?? {};
    list = pick(stage === 'vision' ? d.vision ?? 'local' : stage === 'reason' ? d.reason ?? 'remote' : d.verify ?? 'cascade');
  } else list = pick('local');
  if (!list.length) throw new Error('No AI provider configured for the selected mode');
  return list;
}

const join = (b: string, p: string) => `${b.replace(/\/+$/, '')}/${p.replace(/^\/+/, '')}`;

async function hash(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function log(p: Provider, endpoint: string, model: string, purpose: string, bytesOut: number, bytesIn: number, images: number, payload: string, tokens: [number, number], ms: number, error?: string, audioSecs?: number) {
  const u = new URL(endpoint);
  db.log.unshift({
    id: db.log.length + 1,
    ts: now(),
    provider: p.name,
    host: u.host,
    endpoint: u.pathname,
    model,
    purpose,
    local: reachOf(p.baseUrl) !== 'internet',
    bytesOut,
    bytesIn,
    images,
    payload,
    audioSecs,
    tokensIn: tokens[0],
    tokensOut: tokens[1],
    ms,
    ok: !error,
    error,
  });
  db.log.length = Math.min(db.log.length, 2000);
  saveDb();
}

export interface Img {
  b64: string;
  w: number;
  h: number;
}

export async function chat(p: Provider, r: { system: string; user: string; images?: Img[]; json?: boolean; maxTokens?: number; purpose: string; vision?: boolean; noCache?: boolean }) {
  if ((p.kind as string) === 'ondevice') throw new Error('On-device models run in the Android app – in the browser use Ollama or LM Studio');
  const reach = checkReach(p.baseUrl);
  const images = r.images ?? [];
  if (images.length && reach !== 'device' && !perms().sendImages) throw denied('sendImages');
  const model = r.vision && p.visionModel ? p.visionModel : p.model;
  if (!model) throw new Error(`No model selected for '${p.name}'`);
  const key = 'chat:' + (await hash([p.kind, p.baseUrl, model, r.system, r.user, r.purpose, ...images.map((i) => i.b64)].join('\0')));
  const useCache = (settingsRef().ai?.cache ?? true) && !r.noCache;
  if (useCache) {
    const hit = readCacheEntry(db.cache, key);
    if (hit) return { ...hit, cached: true, ms: 0 };
  }
  const maxTokens = r.maxTokens || 512;
  const apiKey = keyFor(p.id);
  let endpoint: string;
  let body: any;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (p.kind === 'ollama') {
    endpoint = join(p.baseUrl, 'api/chat');
    const msg: any = { role: 'user', content: r.user };
    if (images.length) msg.images = images.map((i) => i.b64);
    // think: false – thinking models otherwise spend num_predict on reasoning and return empty content.
    // Accepted by non-thinking models too (checked on Ollama 0.40); older servers ignore the key.
    body = { model, stream: false, think: false, messages: [{ role: 'system', content: r.system }, msg], options: { num_predict: maxTokens, temperature: 0.1 } };
    if (r.json && p.jsonMode) body.format = 'json';
  } else if (p.kind === 'anthropic') {
    endpoint = join(p.baseUrl, 'v1/messages');
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body = {
      model,
      max_tokens: maxTokens,
      system: r.system,
      messages: [{ role: 'user', content: [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: i.b64 } })), { type: 'text', text: r.user }] }],
    };
  } else {
    endpoint = join(p.baseUrl, 'chat/completions');
    if (apiKey) headers[p.baseUrl.includes('.azure.com') ? 'api-key' : 'Authorization'] = p.baseUrl.includes('.azure.com') ? apiKey : `Bearer ${apiKey}`;
    const content = images.length
      ? [{ type: 'text', text: r.user }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${i.b64}`, detail: p.imageDetail } }))]
      : r.user;
    body = { model, max_tokens: maxTokens, temperature: 0.1, messages: [{ role: 'system', content: r.system }, { role: 'user', content }] };
    if (r.json && p.jsonMode) body.response_format = { type: 'json_object' };
  }
  const payload =
    `[system] ${r.system.slice(0, 600)}\n[user] ${r.user.slice(0, 3000)}` + images.map((i, n) => `\n[image ${n + 1} – JPEG ${i.w}×${i.h} px, ${Math.round((i.b64.length * 0.75) / 1024)} KB]`).join('');
  const raw = JSON.stringify(body);
  const t0 = performance.now();
  busy.set(p.id, (busy.get(p.id) ?? 0) + 1);
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), (p.timeoutS || 120) * 1000);
    const resp = await fetch(endpoint, { method: 'POST', headers, body: raw, signal: ctl.signal });
    clearTimeout(timer);
    const text = await resp.text();
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${text.slice(0, 400)}`);
    const v = JSON.parse(text);
    let fromThinking = false;
    const [out, ti, to] =
      p.kind === 'ollama'
        ? (() => {
            const [text, thinking] = ollamaReplyText(v);
            fromThinking = thinking;
            return [text, v.prompt_eval_count ?? 0, v.eval_count ?? 0];
          })()
        : p.kind === 'anthropic'
          ? [(v.content ?? []).map((c: any) => c.text ?? '').join(''), v.usage?.input_tokens ?? 0, v.usage?.output_tokens ?? 0]
          : [v.choices?.[0]?.message?.content ?? '', v.usage?.prompt_tokens ?? 0, v.usage?.completion_tokens ?? 0];
    const ms = Math.round(performance.now() - t0);
    log(p, endpoint, model, r.purpose, raw.length, text.length, images.length, payload, [ti, to], ms);
    const res = { text: out, tokensIn: ti, tokensOut: to, ms, cached: false, provider: p.name, model };
    // Never cache an empty/unparsable reply, nor one rescued from the reasoning text (K7).
    if (useCache && !fromThinking && cacheable(out, !!r.json)) db.cache[key] = JSON.stringify(res);
    return res;
  } catch (e) {
    const msg = (e as Error).message === 'Failed to fetch' ? `Failed to reach ${new URL(endpoint).host} (CORS? For Ollama set OLLAMA_ORIGINS, in LM Studio enable CORS)` : String((e as Error).message ?? e);
    log(p, endpoint, model, r.purpose, raw.length, 0, images.length, payload, [0, 0], Math.round(performance.now() - t0), msg);
    throw new Error(msg);
  } finally {
    busy.set(p.id, Math.max(0, (busy.get(p.id) ?? 1) - 1));
  }
}

export async function transcribe(p: Provider, wav: Uint8Array, language?: string) {
  const reach = checkReach(p.baseUrl);
  if (reach !== 'device' && !perms().sendAudio) throw denied('sendAudio');
  const endpoint = p.kind === 'whispercpp' ? join(p.baseUrl, 'inference') : join(p.baseUrl, 'audio/transcriptions');
  const form = new FormData();
  form.append('file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'audio.wav');
  form.append('response_format', 'verbose_json');
  if (p.sttModel) form.append('model', p.sttModel);
  if (language) form.append('language', language);
  const headers: Record<string, string> = {};
  if (keyFor(p.id)) headers.Authorization = `Bearer ${keyFor(p.id)}`;
  const secs = (wav.length - 44) / 32000;
  const t0 = performance.now();
  const resp = await fetch(endpoint, { method: 'POST', body: form, headers });
  const text = await resp.text();
  log(p, endpoint, p.sttModel, 'transcribe', wav.length, text.length, 0, `[audio – WAV 16 kHz mono, ${secs.toFixed(1)} s]`, [0, 0], Math.round(performance.now() - t0), resp.ok ? undefined : text.slice(0, 200), secs);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${text.slice(0, 300)}`);
  const v = JSON.parse(text);
  const segs = (v.segments ?? []).map((s: any) => ({ start: s.start ?? 0, end: s.end ?? 0, text: String(s.text ?? '').trim() }));
  return segs.length ? segs : [{ start: 0, end: secs, text: String(v.text ?? '').trim() }];
}

export async function listModels(p: Provider): Promise<string[]> {
  checkReach(p.baseUrl);
  const headers: Record<string, string> = {};
  const k = keyFor(p.id);
  let url = join(p.baseUrl, 'models');
  if (p.kind === 'ollama') url = join(p.baseUrl, 'api/tags');
  if (p.kind === 'anthropic') (url = join(p.baseUrl, 'v1/models')), Object.assign(headers, { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
  else if (k) headers.Authorization = `Bearer ${k}`;
  if (p.kind === 'whispercpp') return ['whisper'];
  if (p.kind === 'replicate' || p.kind === 'fal') return [];
  if (p.kind === 'comfyui') return ((await (await fetch(join(p.baseUrl, 'models/checkpoints'))).json()) as string[]).sort();
  const v = await (await fetch(url, { headers })).json();
  return (p.kind === 'ollama' ? (v.models ?? []).map((m: any) => m.name) : (v.data ?? []).map((m: any) => m.id)).sort();
}

const PROBES = [
  ['Ollama', 11434, 'ollama', '/api/tags', ''],
  ['oMLX (Apple Silicon)', 1060, 'openai', '/v1/models', '/v1'],
  ['LM Studio', 1234, 'openai', '/v1/models', '/v1'],
  ['llama.cpp / MLX / LocalAI', 8080, 'openai', '/v1/models', '/v1'],
  ['vLLM / mlx-openai-server', 8000, 'openai', '/v1/models', '/v1'],
  ['Jan', 1337, 'openai', '/v1/models', '/v1'],
  ['ComfyUI', 8188, 'comfyui', '/system_stats', ''],
] as const;

const PROBE_KIND: Record<string, { name: string; path: string; base: string }> = {
  ollama: { name: 'Ollama', path: '/api/tags', base: '' },
  openai: { name: 'OpenAI-compatible', path: '/v1/models', base: '/v1' },
  whispercpp: { name: 'whisper.cpp server', path: '/', base: '' },
  comfyui: { name: 'ComfyUI', path: '/system_stats', base: '' },
};
const PROBE_PORT_NAME: Record<string, string> = {
  'ollama:11434': 'Ollama',
  'openai:1060': 'oMLX (Apple Silicon)',
  'openai:1234': 'LM Studio',
  'openai:8080': 'llama.cpp / MLX / LocalAI',
  'openai:8000': 'vLLM / mlx-openai-server',
  'openai:1337': 'Jan',
  'whispercpp:8081': 'whisper.cpp server',
  'comfyui:8188': 'ComfyUI',
};

/** One host:port, same paths as auto-discovery. Permissions follow `checkReach`. Supports optional token for oMLX/OpenAI. */
export async function probe(host: string, port: number, kind: string, token?: string) {
  const spec = PROBE_KIND[kind];
  if (!spec || !host.trim() || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error(spec ? 'Invalid host' : `Protocol '${kind}' cannot be checked this way`);
  const bare = host.trim().replace(/^\[|\]$/g, '');
  const h = bare.includes(':') ? `[${bare}]` : bare;
  const baseUrl = `http://${h}:${port}${spec.base}`;
  const reach = checkReach(baseUrl);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const headers: Record<string, string> = {};
    if (token?.trim()) {
      headers['Authorization'] = `Bearer ${token.trim()}`;
    }
    const r = await fetch(`http://${h}:${port}${spec.path}`, { signal: ctl.signal, headers });
    const text = await r.text();
    if (!r.ok) {
      if (r.status === 401) {
        throw new Error(t('ui.aiErr.unauthorized', { port }));
      }
      throw new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`);
    }
    let models: string[] = [];
    let engine = '';
    if (kind === 'whispercpp') {
      if (!text.toLowerCase().includes('whisper')) throw new Error(`No AI server answered at ${bare}:${port}`);
      models = ['whisper'];
    } else if (kind === 'comfyui') {
      const v = JSON.parse(text);
      if (!v.system) throw new Error(`No AI server answered at ${bare}:${port}`);
    } else {
      const v = JSON.parse(text);
      models = kind === 'ollama' ? (v.models ?? []).map((m: any) => m.name) : (v.data ?? []).map((m: any) => m.id);
      const lower = text.toLowerCase();
      engine = lower.includes('mlx') ? 'mlx' : lower.includes('gguf') || kind === 'ollama' ? 'gguf' : '';
    }
    return { name: PROBE_PORT_NAME[`${kind}:${port}`] ?? spec.name, kind, baseUrl, models, vision: [] as string[], reach, engine };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'Failed to fetch') {
      if (kind === 'ollama' || port === 11434) {
        throw new Error(t('ui.aiErr.ollamaUnreachable', { host: `${bare}:${port}` }));
      } else {
        throw new Error(t('ui.aiErr.serverUnreachable', { host: `${bare}:${port}` }));
      }
    }
    if (msg.startsWith('Permission denied') || msg.startsWith('Protocol ') || msg.startsWith('Invalid host') || msg.startsWith('No AI server') || msg.startsWith('HTTP ')) {
      throw e instanceof Error ? e : new Error(msg);
    }
    throw new Error(`No AI server answered at ${bare}:${port}: ${msg}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Test Ollama CORS and reachability explicitly with clear guidance */
export async function testOllamaCors(baseUrl = 'http://127.0.0.1:11434'): Promise<{ ok: boolean; message: string; models?: string[] }> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, { signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) {
      return { ok: false, message: t('ui.aiErr.ollamaHttp', { status: r.status }) };
    }
    const data = await r.json();
    const models = (data.models ?? []).map((m: any) => m.name);
    return {
      ok: true,
      message: t('ui.aiErr.ollamaOk', { n: models.length, models: models.slice(0, 4).join(', ') || t('ui.aiErr.noModels') }),
      models,
    };
  } catch (e) {
    return {
      ok: false,
      message: t('ui.aiErr.ollamaBlocked'),
    };
  }
}

/** Browser auto-discovery: only this device (LAN scans are not possible from a web page). */
export async function discover() {
  const found: any[] = [];
  await Promise.all(
    PROBES.map(async ([name, port, kind, path, base]) => {
      try {
        const ctl = new AbortController();
        setTimeout(() => ctl.abort(), 1500);
        const headers: Record<string, string> = { Accept: 'application/json' };
        const savedKey = keyFor('omlx');
        if (savedKey && port === 1060) {
          headers['Authorization'] = `Bearer ${savedKey}`;
        }
        const r = await fetch(`http://127.0.0.1:${port}${path}`, { signal: ctl.signal, headers });
        if (r.status === 401 && port === 1060) {
          // oMLX is actively running on port 1060 but requires an API token
          found.push({
            name: 'oMLX (Apple Silicon • Token erforderlich)',
            kind,
            baseUrl: `http://127.0.0.1:${port}${base}`,
            models: [],
            vision: [],
            reach: 'device',
            engine: 'mlx',
            needsToken: true,
          });
          return;
        }
        if (!r.ok) return;
        const v = await r.json();
        const models = kind === 'ollama' ? (v.models ?? []).map((m: any) => m.name) : kind === 'comfyui' ? [] : (v.data ?? []).map((m: any) => m.id);
        found.push({
          name,
          kind,
          baseUrl: `http://127.0.0.1:${port}${base}`,
          models,
          vision: [],
          reach: 'device',
          engine: port === 1060 ? 'mlx' : kind === 'ollama' ? 'gguf' : '',
        });
      } catch {
        /* not running or CORS not allowed */
      }
    }),
  );
  return found;
}

function jsonOk(text: string): boolean {
  try {
    extractJson(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads a cached chat reply. A damaged or empty entry is dropped instead of making every
 * later chat() call throw (K27).
 */
export function readCacheEntry(cache: Record<string, string>, key: string): any | null {
  const raw = cache[key];
  if (!raw) return null;
  try {
    const hit = JSON.parse(raw);
    if (typeof hit?.text === 'string' && hit.text.trim()) return hit;
  } catch {}
  delete cache[key];
  return null;
}

/** Never cache an empty or (for JSON requests) unparsable reply, or it would fail forever. */
export function cacheable(text: string, json: boolean): boolean {
  return !!text.trim() && (!json || jsonOk(text));
}

/**
 * Ollama's answer: `message.content`, or – for servers that ignore `think: false` – the
 * `thinking` text. The flag says whether the fallback was used.
 */
export function ollamaReplyText(v: any): [string, boolean] {
  const content = v?.message?.content ?? '';
  if (typeof content === 'string' && content.trim()) return [content, false];
  const thinking = v?.message?.thinking;
  return typeof thinking === 'string' && thinking.trim() ? [thinking, true] : ['', false];
}

/** Removes `<think>…</think>` blocks that reasoning models emit inline via OpenAI-compatible servers. */
export function stripThink(text: string): string {
  let out = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const open = out.indexOf('<think>');
  if (open >= 0) out = out.slice(0, open);
  const close = out.indexOf('</think>');
  if (close >= 0) out = out.slice(close + '</think>'.length);
  return out;
}

export function extractJson(text: string): any {
  text = stripThink(text);
  if (!text.trim()) throw new Error('AI reply was empty (reasoning model used up its token budget?)');
  try {
    return JSON.parse(text.trim());
  } catch {
    const s = text.search(/[[{]/);
    const close = text[s] === '{' ? '}' : ']';
    const e = text.lastIndexOf(close);
    if (s < 0 || e < s) throw new Error('AI reply contained no JSON');
    return JSON.parse(text.slice(s, e + 1));
  }
}

export const LANG: Record<string, string> = { de: 'German', es: 'Spanish', fr: 'French', pt: 'Portuguese', zh: 'Simplified Chinese', ar: 'Arabic' };
export const langName = (c: string) => LANG[c] ?? 'English';

export function addUsage(u: Usage, r: { tokensIn: number; tokensOut: number; cached: boolean; provider: string; model: string }) {
  u.tokensIn += r.tokensIn;
  u.tokensOut += r.tokensOut;
  u.requests++;
  u.cached += r.cached ? 1 : 0;
  const label = `${r.provider} · ${r.model}`;
  if (!u.providers.includes(label)) u.providers.push(label);
}

// ------------------------------------------------------------------ generative media (port of src-tauri/src/ai/media.rs)

const RESULT_HOSTS = ['replicate.delivery', 'pbxt.replicate.delivery', 'fal.media', 'v3.fal.media', 'v2.fal.media', 'storage.googleapis.com'];

const b64 = (u8: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function mediaHttp(req: { providerId: string; method: string; url: string; json?: unknown; multipart?: { name: string; filename?: string; content_type?: string; b64?: string; text?: string }[]; headers?: [string, string][]; purpose: string; images: number }) {
  const p = providerById(req.providerId);
  const reach = checkReach(p.baseUrl);
  if (req.images > 0 && reach !== 'device' && !perms().sendImages) throw denied('sendImages');
  let url = req.url;
  let own = true;
  if (/^https?:/.test(url)) {
    const u = new URL(url);
    const base = new URL(p.baseUrl);
    own = u.host === base.host;
    if (!own && !RESULT_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) throw new Error(`URL host '${u.hostname}' is not part of provider '${p.name}'`);
  } else url = join(p.baseUrl, url);
  const headers: Record<string, string> = Object.fromEntries(req.headers ?? []);
  const k = keyFor(p.id);
  if (own && k) headers.Authorization = p.kind === 'fal' ? `Key ${k}` : `Bearer ${k}`;
  let body: BodyInit | undefined;
  let bytesOut = 0;
  let preview = `[${req.method}] ${new URL(url).pathname}`;
  if (req.json !== undefined) {
    const s = JSON.stringify(req.json);
    bytesOut = s.length;
    preview += `\n${s.replace(/data:[^"]{40,}/g, '[inline file]').slice(0, 2000)}`;
    headers['Content-Type'] = 'application/json';
    body = s;
  } else if (req.multipart) {
    const fd = new FormData();
    for (const part of req.multipart) {
      if (part.text !== undefined) {
        fd.append(part.name, part.text);
        preview += `\n${part.name}=${part.text.slice(0, 300)}`;
      } else if (part.b64) {
        const data = unb64(part.b64);
        bytesOut += data.length;
        preview += `\n${part.name}=[file ${Math.round(data.length / 1024)} KB]`;
        fd.append(part.name, new Blob([data as BlobPart], { type: part.content_type ?? 'application/octet-stream' }), part.filename ?? 'file');
      }
    }
    body = fd;
  }
  const t0 = performance.now();
  let resp: Response;
  try {
    resp = await fetch(url, { method: req.method, headers, body });
  } catch (e) {
    const msg = `${String(e)} – the service does not allow direct browser access (CORS). Use the desktop app, or start ComfyUI with --enable-cors-header.`;
    log(p, url, '', req.purpose, bytesOut, 0, req.images, preview, [0, 0], Math.round(performance.now() - t0), msg);
    throw new Error(msg);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  const ct = resp.headers.get('content-type') ?? '';
  const err = resp.status >= 400 ? new TextDecoder().decode(buf.slice(0, 300)) : undefined;
  log(p, url, '', req.purpose, bytesOut, buf.length, req.images, preview, [0, 0], Math.round(performance.now() - t0), err);
  let json: unknown;
  if (ct.includes('json')) {
    try {
      json = JSON.parse(new TextDecoder().decode(buf));
    } catch {
      json = undefined;
    }
  }
  return { status: resp.status, json, b64: json === undefined ? b64(buf) : undefined, contentType: ct };
}

/** Streams `/api/pull` of an Ollama server and reports progress. */
export async function ollamaPull(providerId: string, model: string, onProgress: (done: number, total: number, status: string) => void, stop: () => boolean) {
  const p = providerById(providerId);
  checkReach(p.baseUrl);
  const resp = await fetch(join(p.baseUrl, 'api/pull'), { method: 'POST', body: JSON.stringify({ model, stream: true }) });
  if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    if (stop()) return void (await reader.cancel());
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const v = JSON.parse(line);
      if (v.error) throw new Error(v.error);
      onProgress(v.completed ?? 0, v.total ?? 0, v.status ?? '');
    }
  }
}
