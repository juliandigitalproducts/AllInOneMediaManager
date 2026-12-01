// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** A local model used in place. `path` is an absolute file path. `uri` is an Android content URI. */
import type { ProviderConfig } from './schema';

export const MIN_SHARED_MODEL_BYTES = 1_000_000;

export interface SharedModelRef {
  name: string;
  path: string;
  uri: string;
}

export interface OnDeviceAi {
  providers: ProviderConfig[];
  localProvider: string;
  localProvider2: string;
}

export function modelAddress(m: SharedModelRef): string {
  return m.uri || m.path;
}

export function extensionOk(name: string): boolean {
  const lower = name.toLowerCase();
  const ext = lower.endsWith('.litertlm') ? '.litertlm' : lower.endsWith('.task') ? '.task' : '';
  if (!ext) return false;
  const stem = name.slice(0, name.length - ext.length);
  return stem.length > 0 && !name.startsWith('.');
}

function isAbsolute(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\\\') || /^[A-Za-z]:[\\/]/.test(path);
}

/**
 * Same codes as the Rust check. `stat` is omitted for a structural check.
 * The Rust command is what the app trusts for a real file.
 */
export function classifyModelPath(path: string, stat?: { exists: boolean; isFile: boolean; readable: boolean; size: number }): string {
  if (!path.trim()) return 'empty';
  if (!isAbsolute(path)) return 'not-absolute';
  const base = path.split(/[/\\]/).pop() ?? '';
  if (!extensionOk(base)) return 'bad-extension';
  if (!stat) return 'ok';
  if (!stat.exists) return 'missing';
  if (!stat.isFile) return 'not-file';
  if (!stat.readable) return 'unreadable';
  if (stat.size <= MIN_SHARED_MODEL_BYTES) return 'too-small';
  return 'ok';
}

export function statusTextKey(code: string): string {
  switch (code) {
    case 'bad-extension':
      return 'phone.badExtension';
    case 'too-small':
      return 'phone.tooSmall';
    case 'not-absolute':
      return 'phone.notAbsolute';
    case 'ok':
      return '';
    default:
      return 'phone.missing';
  }
}

export function sharedModelsFrom(value: unknown): SharedModelRef[] {
  if (!Array.isArray(value)) return [];
  const out: SharedModelRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const path = typeof rec.path === 'string' ? rec.path.trim() : '';
    const uri = typeof rec.uri === 'string' ? rec.uri.trim() : '';
    if (!path && !uri) continue;
    out.push({ name, path, uri });
  }
  return out;
}

/** Replaces one reference. This only changes the list, never a file on disk. */
export function writeSharedModel(list: SharedModelRef[], next: SharedModelRef, replaceKey: string | null): SharedModelRef[] {
  const nextKey = modelAddress(next);
  return [...list.filter((m) => {
    const key = modelAddress(m);
    if (replaceKey && key === replaceKey) return false;
    if (nextKey && key === nextKey) return false;
    return true;
  }), next];
}

export function removeSharedModel(list: SharedModelRef[], key: string): SharedModelRef[] {
  return list.filter((m) => modelAddress(m) !== key && m.name !== key);
}

export function ensureOnDevice(ai: OnDeviceAi, file: string, vision: boolean, providerName: string) {
  let p = ai.providers.find((x) => x.id === 'ondevice');
  if (!p) {
    ai.providers = [...ai.providers, { id: 'ondevice', name: providerName, kind: 'ondevice', baseUrl: 'ondevice://device', model: '', visionModel: '', sttModel: '', jsonMode: false, imageDetail: 'low', timeoutS: 900, priceIn: 0, priceOut: 0 }];
    p = ai.providers[ai.providers.length - 1];
  }
  if (!p) return;
  if (vision) {
    p.visionModel = file;
    if (!p.model) p.model = file;
  } else p.model = file;
  if (!ai.localProvider) ai.localProvider = 'ondevice';
  else if (ai.localProvider !== 'ondevice' && !ai.localProvider2) ai.localProvider2 = 'ondevice';
}

export function retargetOnDevice(ai: OnDeviceAi, from: string | null, to: string, name: string, providerName: string) {
  ensureOnDevice(ai, to, /gemma-?3n/i.test(name), providerName);
  if (!from || from === to) return;
  const p = ai.providers.find((x) => x.id === 'ondevice');
  if (!p) return;
  if (p.model === from) p.model = to;
  if (p.visionModel === from) p.visionModel = to;
}

export function clearOnDevice(ai: { providers: { id: string; model: string; visionModel: string }[] }, keys: string[]) {
  const p = ai.providers.find((x) => x.id === 'ondevice');
  if (!p) return;
  if (keys.includes(p.model)) p.model = '';
  if (keys.includes(p.visionModel)) p.visionModel = '';
}
