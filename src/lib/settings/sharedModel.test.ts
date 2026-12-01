// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { defaultSettings, mergeDefaults } from './schema';
import { classifyModelPath, clearOnDevice, ensureOnDevice, modelAddress, removeSharedModel, sharedModelsFrom, statusTextKey, writeSharedModel, type SharedModelRef } from './sharedModel';

const ref = (partial: Partial<SharedModelRef>): SharedModelRef => ({ name: 'gemma-3n.task', path: '/models/gemma-3n.task', uri: '', ...partial });

describe('shared model settings', () => {
  it('starts empty and keeps a stored reference', () => {
    const defaults = defaultSettings();
    expect(defaults.ai.sharedModels).toEqual([]);
    const stored = ref({});
    const merged = mergeDefaults({ ai: { sharedModels: [stored], mode: 'remote' } }, defaults);
    expect(merged.ai.sharedModels).toEqual([stored]);
    expect(merged.ai.mode).toBe('remote');
    expect(merged.ai.profile).toBe('balanced');
    expect(merged.ai.providers).toEqual([]);
  });

  it('drops entries that have neither a path nor a uri', () => {
    expect(sharedModelsFrom([{ name: 'a.task', path: '  ', uri: '' }, { name: 'b.task', path: '', uri: 'content://b' }, 'nope', null])).toEqual([{ name: 'b.task', path: '', uri: 'content://b' }]);
    expect(sharedModelsFrom(undefined)).toEqual([]);
  });

  it('writes and removes a reference without a file operation', () => {
    const first = ref({ name: 'a.task', path: '/data/a.task' });
    const second = ref({ name: 'b.task', path: '/data/b.task' });
    const replaced = writeSharedModel([first], second, modelAddress(first));
    expect(replaced).toEqual([second]);
    expect(removeSharedModel(replaced, '/data/b.task')).toEqual([]);
    expect(modelAddress(ref({ path: '', uri: 'content://m' }))).toBe('content://m');
  });

  it('selects the on-device provider from the shared address', () => {
    const ai = { providers: [], localProvider: '', localProvider2: '' };
    ensureOnDevice(ai, '/models/gemma-3n.task', true, 'On this phone');
    expect(ai.providers[0].id).toBe('ondevice');
    expect(ai.providers[0].model).toBe('/models/gemma-3n.task');
    expect(ai.providers[0].visionModel).toBe('/models/gemma-3n.task');
    expect(ai.localProvider).toBe('ondevice');
    clearOnDevice(ai, ['/models/gemma-3n.task']);
    expect(ai.providers[0].model).toBe('');
    expect(ai.providers[0].visionModel).toBe('');
  });
});

describe('model path checks', () => {
  const stat = { exists: true, isFile: true, readable: true, size: 1_000_001 };

  it('matches the codes used before a file is opened', () => {
    expect(classifyModelPath('')).toBe('empty');
    expect(classifyModelPath('gemma.task')).toBe('not-absolute');
    expect(classifyModelPath('/tmp/model.onnx')).toBe('bad-extension');
    expect(classifyModelPath('/tmp/.task')).toBe('bad-extension');
    expect(classifyModelPath('/tmp/gemma-3n.TASK')).toBe('ok');
    expect(classifyModelPath('C:\\Models\\gemma.task')).toBe('ok');
    expect(classifyModelPath('/tmp/gemma.task', { ...stat, exists: false })).toBe('missing');
    expect(classifyModelPath('/tmp/gemma.task', { ...stat, isFile: false })).toBe('not-file');
    expect(classifyModelPath('/tmp/gemma.task', { ...stat, readable: false })).toBe('unreadable');
    expect(classifyModelPath('/tmp/gemma.task', { ...stat, size: 10 })).toBe('too-small');
    expect(classifyModelPath('/tmp/gemma.task', stat)).toBe('ok');
    expect(statusTextKey('missing')).toBe('phone.missing');
    expect(statusTextKey('bad-extension')).toBe('phone.badExtension');
    expect(statusTextKey('ok')).toBe('');
  });
});
