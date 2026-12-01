// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { fillWorkflow, firstUrl } from './genai';
import { WORKFLOWS } from './workflows';
import { fit, rank, recommend } from './modelCatalog';

describe('ComfyUI workflow placeholders', () => {
  it('keeps the value type for whole placeholders and interpolates inside strings', () => {
    const wf = fillWorkflow({ a: { inputs: { seed: '{{seed}}', text: 'a {{prompt}} b', keep: '{{unknown}}', link: ['1', 0] } } }, { seed: 42, prompt: 'cat' });
    expect(wf.a.inputs).toEqual({ seed: 42, text: 'a cat b', keep: '{{unknown}}', link: ['1', 0] });
  });

  it('fills every placeholder of the built-in workflows', () => {
    const vars = { image: 'x.png', prompt: 'p', negative: 'n', seed: 1, steps: 20, cfg: 6, strength: 0.5, checkpoint: 'c', upscaleModel: 'u', width: 1024, height: 576, frames: 25, motionBucket: 127, fps: 8 };
    for (const wf of Object.values(WORKFLOWS)) expect(JSON.stringify(fillWorkflow(wf, vars))).not.toMatch(/\{\{\w+\}\}/);
  });
});

describe('result URLs', () => {
  it('finds the first file URL in typical provider outputs', () => {
    expect(firstUrl('https://replicate.delivery/a.png')).toBe('https://replicate.delivery/a.png');
    expect(firstUrl(['https://x/1.mp4', 'https://x/2.mp4'])).toBe('https://x/1.mp4');
    expect(firstUrl({ images: [{ url: 'https://fal.media/i.png', width: 1 }] })).toBe('https://fal.media/i.png');
    expect(firstUrl({ video: { url: 'https://fal.media/v.mp4' } })).toBe('https://fal.media/v.mp4');
    expect(firstUrl({ status: 'ok', seed: 3 })).toBeUndefined();
  });
});

describe('model advisor', () => {
  it('recommends models that fit the memory', () => {
    const r8 = recommend('vision', 8)!;
    expect(fit(r8.pick, 8)).toBe('good');
    expect(recommend('vision', 64)!.pick.score).toBeGreaterThan(r8.pick.score);
  });

  it('ranks installed models by the catalog', () => {
    expect(rank('qwen2.5vl:7b', 'vision')).toBeGreaterThan(rank('moondream:1.8b', 'vision'));
    expect(rank('some-unknown-model', 'text')).toBe(0);
  });
});
