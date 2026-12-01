// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/api', () => ({
  api: {
    settingsGet: vi.fn(async () => ({})),
    settingsSet: vi.fn(async () => {}),
    call: vi.fn(),
  },
}));

import { defaultSettings, getPath, PROFILE_VALUES, TOOL_PRESETS, type ProviderConfig } from '../settings/schema';
import { addManual, fromPreset, matchingPreset, type Found } from '../services/providers';
import { settings } from './settings.svelte';

function provider(partial: Partial<ProviderConfig>): ProviderConfig {
  return {
    id: partial.id ?? 'p',
    name: partial.name ?? 'AI',
    kind: partial.kind ?? 'ollama',
    baseUrl: partial.baseUrl ?? 'http://127.0.0.1:11434',
    model: partial.model ?? '',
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

const found = (partial: Partial<Found>): Found => ({
  name: 'Ollama',
  kind: 'ollama',
  baseUrl: 'http://127.0.0.1:11434',
  models: ['llama3.2', 'qwen2.5vl:7b', 'whisper'],
  vision: ['qwen2.5vl:7b'],
  reach: 'device',
  engine: 'gguf',
  ...partial,
});

beforeEach(() => {
  settings.value = defaultSettings();
});

describe('simple mode', () => {
  it('starts off', () => {
    expect(defaultSettings().simpleMode).toBe(false);
  });

  it('applySimpleMode sets the balanced profile, simple tool presets and clears overrides', () => {
    settings.value.ai.profile = 'thorough';
    settings.value.overrides = { 'tools.cover.skipStart': true };
    settings.value.toolModes = { upscale: 'custom', duplicates: 'advanced' };
    settings.value.ai.providers = [
      provider({ id: 'local', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' }),
      provider({ id: 'cloud', kind: 'openai', baseUrl: 'https://api.openai.com/v1' }),
    ];
    settings.set('tools.upscale.factor', '4');
    settings.applySimpleMode();
    expect(settings.value.simpleMode).toBe(true);
    expect(settings.value.ai.profile).toBe('balanced');
    expect(settings.value.overrides).toEqual({});
    expect(settings.value.toolModes.upscale).toBe('simple');
    expect(settings.value.toolModes.duplicates).toBe('simple');
    for (const tool of Object.keys(TOOL_PRESETS)) expect(settings.value.toolModes[tool]).toBe('simple');
    for (const [tool, presets] of Object.entries(TOOL_PRESETS)) {
      for (const [k, v] of Object.entries(presets.balanced)) expect(getPath(settings.value, `tools.${tool}.${k}`)).toEqual(v);
    }
    for (const [k, v] of Object.entries(PROFILE_VALUES.balanced)) expect(getPath(settings.value, k)).toEqual(v);
    expect(settings.value.ai.localProvider).toBe('local');
    expect(settings.value.ai.remoteProvider).toBe('cloud');
  });

  it('a hand edit ends simple mode the way a profile value becomes manual', () => {
    settings.applySimpleMode();
    settings.set('tools.upscale.factor', '4');
    expect(settings.value.simpleMode).toBe(false);
    expect(settings.value.ai.profile).toBe('balanced');

    settings.applySimpleMode();
    settings.set('ai.imageMaxSide', 100);
    expect(settings.value.simpleMode).toBe(false);
    expect(settings.value.ai.profile).toBe('manual');

    settings.applySimpleMode();
    settings.applyProfile('fast');
    expect(settings.value.simpleMode).toBe(false);
    expect(settings.value.ai.profile).toBe('fast');

    settings.applySimpleMode();
    settings.set('ai.localProvider', 'x');
    expect(settings.value.simpleMode).toBe(false);
  });

  it('does not end simple mode for sources, permissions or the mode switch', () => {
    settings.applySimpleMode();
    settings.set('lastSources', ['/photos']);
    settings.set('permissions.network', true);
    settings.set('ai.mode', 'remote');
    settings.set('general.theme', 'dark');
    expect(settings.value.simpleMode).toBe(true);
    expect(settings.value.ai.mode).toBe('remote');
  });

  it('set() cannot turn simple mode on', () => {
    settings.set('simpleMode', true);
    expect(settings.value.simpleMode).toBe(false);
    settings.applySimpleMode();
    settings.set('simpleMode', false);
    expect(settings.value.simpleMode).toBe(false);
  });
});

describe('addManual', () => {
  it('picks models and assigns the local role like a discovered server', () => {
    const p = addManual({ host: '127.0.0.1', port: 11434, kind: 'ollama', found: found({}) });
    expect(p.baseUrl).toBe('http://127.0.0.1:11434');
    expect(p.kind).toBe('ollama');
    expect(p.model).toBe('llama3.2');
    expect(p.visionModel).toBe('qwen2.5vl:7b');
    expect(p.sttModel).toBe('whisper');
    expect(settings.value.ai.localProvider).toBe(p.id);
    expect(settings.value.ai.providers).toContain(p);
    expect(addManual({ host: '127.0.0.1', port: 11434, kind: 'ollama', found: found({}) }).id).toBe(p.id);
  });

  it('keeps the model typed in the form', () => {
    const p = addManual({
      host: '127.0.0.1',
      port: 1234,
      kind: 'openai',
      model: 'my-custom',
      found: found({ name: 'LM Studio', kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', models: ['a', 'b'], vision: [], engine: '' }),
    });
    expect(p.model).toBe('my-custom');
    expect(p.baseUrl).toBe('http://127.0.0.1:1234/v1');
  });

  it('assigns a remote role automatically while simple mode is on', () => {
    settings.applySimpleMode();
    const p = addManual({
      host: 'api.openai.com',
      port: 443,
      kind: 'openai',
      model: 'gpt',
      found: found({ name: 'OpenAI-compatible', kind: 'openai', baseUrl: 'http://api.openai.com:443/v1', models: ['gpt'], vision: [], reach: 'internet', engine: '' }),
    });
    expect(settings.value.simpleMode).toBe(true);
    expect(settings.value.ai.remoteProvider).toBe(p.id);
  });
});

describe('matchingPreset', () => {
  it('does not keep an API-key hint after the address changes', () => {
    const p = fromPreset('openai');
    expect(matchingPreset(p)?.needsKey).toBe(true);
    p.baseUrl = 'http://127.0.0.1:1234/v1';
    p.name = 'OpenAI';
    expect(matchingPreset(p)?.needsKey).toBe(false);
    expect(matchingPreset(p)?.preset).toBe('lmstudio');
  });

  it('does not match a preset by name alone', () => {
    const p = fromPreset('custom');
    p.baseUrl = 'http://127.0.0.1:9/v1';
    expect(matchingPreset(p)).toBeUndefined();
  });

  it('keeps presets that share an address apart', () => {
    expect(matchingPreset(fromPreset('mlx'))?.preset).toBe('mlx');
    expect(matchingPreset(fromPreset('llamacpp'))?.preset).toBe('llamacpp');
  });
});
