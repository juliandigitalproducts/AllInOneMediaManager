// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Provider management helpers (adding discovered/preset connections, model heuristics). */
import { settings } from '../stores/settings.svelte';
import { PROVIDER_PRESETS, type ProviderConfig } from '../settings/schema';
import { assignAllRoles } from '../settings/simpleMode';
import { reachOf } from './route';
import { rank } from './modelCatalog';

import { api } from './api';

export interface Found {
  name: string;
  kind: ProviderConfig['kind'];
  baseUrl: string;
  models: string[];
  vision?: string[];
  reach: 'device' | 'lan' | 'internet';
  engine: string;
}

const VISION_HINTS = ['vl', 'vision', 'llava', 'gemma3', 'gemma-3', 'minicpm-v', 'moondream', 'pixtral', 'bakllava', 'qwen2.5-vl', 'qwen2.5vl', 'qwen3-vl', 'internvl', 'smolvlm', 'gpt-4o', 'gpt-4.1', 'gpt-5', 'claude', 'gemini'];
const STT_HINTS = ['whisper', 'parakeet', 'stt', 'transcribe'];

export const isVision = (m: string) => VISION_HINTS.some((h) => m.toLowerCase().includes(h));
export const isStt = (m: string) => STT_HINTS.some((h) => m.toLowerCase().includes(h));

/** Chooses the best installed model per role (known models ranked by the catalog). */
export function pickModels(models: string[], vision: string[] = []) {
  const chat = models.filter((m) => !isStt(m) && !/embed/i.test(m));
  const isVis = (m: string) => vision.includes(m) || isVision(m);
  const best = (list: string[], purpose: 'text' | 'vision') => [...list].sort((a, b) => rank(b, purpose) - rank(a, purpose))[0];
  const text = chat.filter((m) => !isVis(m));
  const vis = chat.filter((m) => vision.includes(m)).length ? chat.filter((m) => vision.includes(m)) : chat.filter(isVision);
  return {
    model: best(text, 'text') ?? best(vis, 'vision') ?? chat[0] ?? '',
    visionModel: best(vis, 'vision') ?? '',
    sttModel: best(models.filter(isStt), 'text') ?? '',
  };
}

export function newProvider(partial: Partial<ProviderConfig>): ProviderConfig {
  return {
    id: `p-${crypto.randomUUID().slice(0, 8)}`,
    name: 'AI',
    kind: 'openai',
    baseUrl: '',
    model: '',
    visionModel: '',
    sttModel: '',
    jsonMode: true,
    imageDetail: 'low',
    timeoutS: 120,
    priceIn: 0,
    priceOut: 0,
    ...partial,
  };
}

export function fromPreset(preset: string): ProviderConfig {
  const p = PROVIDER_PRESETS.find((x) => x.preset === preset)!;
  const { needsKey: _n, local: _l, ...rest } = p;
  return newProvider(rest);
}

/**
 * The preset this connection still is. Kind and base URL must both match, so
 * renaming or pointing a preset at another address does not keep its API-key hint.
 * When two presets share an address, the stored preset id wins.
 */
export function matchingPreset(p: ProviderConfig) {
  const matches = PROVIDER_PRESETS.filter((x) => x.kind === p.kind && x.baseUrl === p.baseUrl);
  if (!matches.length) return undefined;
  return matches.find((x) => x.preset === p.preset) ?? matches[0];
}

/** Base URL a manual host/port/protocol would use (OpenAI-compatible servers live under /v1). */
export function manualBaseUrl(host: string, port: number, kind: ProviderConfig['kind']): string {
  const bare = host.trim().replace(/^\[|\]$/g, '');
  const h = bare.includes(':') ? `[${bare}]` : bare;
  const suffix = kind === 'openai' ? '/v1' : '';
  return `http://${h}:${port}${suffix}`;
}

/** Same role fill as a discovered server: speech, then the first free local slot. */
function assignDiscoveredRoles(p: ProviderConfig) {
  const ai = settings.value.ai;
  if (p.kind === 'whispercpp' || (p.sttModel && !ai.sttProvider)) ai.sttProvider ||= p.id;
  if (p.kind !== 'whispercpp' && !ai.localProvider && reachOf(p.baseUrl) !== 'internet') ai.localProvider = p.id;
}

function commitProvider(p: ProviderConfig): ProviderConfig {
  const ai = settings.value.ai;
  ai.providers = [...ai.providers, p];
  // Image/video back-ends (ComfyUI) are used by the AI studio only, never for chat roles.
  if (p.kind === 'comfyui') {
    settings.save();
    return p;
  }
  if (settings.value.simpleMode) assignAllRoles(ai);
  else assignDiscoveredRoles(p);
  settings.save();
  return p;
}

export function addDiscovered(f: Found): ProviderConfig {
  const ai = settings.value.ai;
  const existing = (ai.providers as ProviderConfig[]).find((p) => p.baseUrl === f.baseUrl);
  if (existing) return existing;
  const name = f.engine === 'mlx' ? `${f.name} (MLX)` : f.name;
  const p = newProvider({ name, kind: f.kind, baseUrl: f.baseUrl, ...pickModels(f.models, f.vision) });
  return commitProvider(p);
}

export interface ManualInput {
  host: string;
  port: number;
  kind: ProviderConfig['kind'];
  /** Text model typed in the form. Empty lets the probe choose. */
  model?: string;
  /** Optional API token or Bearer token for OpenAI/oMLX endpoints */
  token?: string;
  /** Answer of the connection check, when the server responded. */
  found?: Found | null;
}

/** Adds a server the user typed. Models and roles follow the same rules as auto-discovery. */
export function addManual(input: ManualInput): ProviderConfig {
  const ai = settings.value.ai;
  const baseUrl = input.found?.baseUrl || manualBaseUrl(input.host, input.port, input.kind);
  const existing = (ai.providers as ProviderConfig[]).find((p) => p.baseUrl === baseUrl);
  if (existing) {
    if (input.token?.trim()) api.call('key_set', { provider: existing.id, key: input.token.trim() });
    return existing;
  }
  const kind = (input.found?.kind as ProviderConfig['kind']) || input.kind;
  const models = input.found?.models?.length ? input.found.models : input.model?.trim() ? [input.model.trim()] : [];
  const vision = input.found?.vision ?? [];
  const picked = pickModels(models, vision);
  const chosen = input.model?.trim();
  if (chosen) {
    picked.model = chosen;
    if (!picked.visionModel && (vision.includes(chosen) || isVision(chosen))) picked.visionModel = chosen;
    if (isStt(chosen) && !picked.sttModel) picked.sttModel = chosen;
  }
  const rawName = input.found ? (input.found.engine === 'mlx' ? `${input.found.name} (MLX)` : input.found.name) : `${input.host.trim()}:${input.port}`;
  const p = newProvider({ name: rawName, kind, baseUrl, ...picked });
  const committed = commitProvider(p);
  if (input.token?.trim()) {
    api.call('key_set', { provider: committed.id, key: input.token.trim() });
  }
  return committed;
}
