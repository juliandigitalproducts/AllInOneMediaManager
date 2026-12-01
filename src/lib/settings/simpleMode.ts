// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Simple mode: one balanced setup. The user picks models; roles follow from
 * where each connection runs. A later hand edit (see `handTuned`) turns it off.
 */
import { PROFILE_KEYS, PROFILE_VALUES, setPath, TOOL_PRESETS, TOOL_USE_PRESETS, type ProviderConfig } from './schema';
import { reachOf } from '../services/route';

const GENERATIVE = ['comfyui', 'replicate', 'fal'];

/** Fills the four roles from the current connections. Generative back-ends stay out of chat roles. */
export function assignAllRoles(ai: { providers?: ProviderConfig[]; localProvider: string; localProvider2: string; remoteProvider: string; sttProvider: string }) {
  const list = (ai.providers ?? []).filter((p) => !GENERATIVE.includes(p.kind));
  const local = list.filter((p) => p.kind !== 'whispercpp' && reachOf(p.baseUrl) !== 'internet');
  const remote = list.filter((p) => p.kind !== 'whispercpp' && reachOf(p.baseUrl) === 'internet');
  const stt = list.filter((p) => p.kind === 'whispercpp' || !!p.sttModel);
  ai.localProvider = local[0]?.id ?? '';
  ai.localProvider2 = local.find((p) => p.id !== ai.localProvider)?.id ?? '';
  ai.remoteProvider = remote[0]?.id ?? '';
  ai.sttProvider = stt[0]?.id ?? '';
}

/**
 * A hand edit of a value simple mode owns. Bookkeeping (sources, permissions,
 * theme, the AI mode switch) is not one of those values.
 */
export function handTuned(path: string): boolean {
  if (path === 'ai.mode') return false;
  return path.startsWith('tools.') || path.startsWith('ai.') || PROFILE_KEYS.includes(path);
}

/** Writes the balanced simple setup onto a settings object. Does not persist. */
export function applySimpleModeTo(value: Record<string, any>) {
  value.simpleMode = true;
  value.ai.profile = 'balanced';
  for (const [k, val] of Object.entries(PROFILE_VALUES.balanced)) setPath(value, k, val);
  value.overrides = {};
  const modes: Record<string, 'simple' | 'advanced' | 'custom'> = {};
  for (const tool of Object.keys(value.toolModes ?? {})) modes[tool] = 'simple';
  for (const [tool, presets] of Object.entries(TOOL_PRESETS)) {
    modes[tool] = 'simple';
    for (const [k, val] of Object.entries(presets.balanced)) setPath(value, `tools.${tool}.${k}`, val);
  }
  for (const [tool, presets] of Object.entries(TOOL_USE_PRESETS)) {
    modes[tool] = 'simple';
    const rec = presets.find((p) => p.recommended) ?? presets[0];
    for (const [k, val] of Object.entries(rec.values)) setPath(value, `tools.${tool}.${k}`, val);
  }
  value.toolModes = modes;
  assignAllRoles(value.ai);
}
