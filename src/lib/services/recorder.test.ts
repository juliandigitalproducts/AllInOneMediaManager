// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { afterEach, expect, it, vi } from 'vitest';
import { recordCanvas, recordPlan } from './recorder';
import { loadImage } from './media';

vi.mock('./media', () => ({ loadImage: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function renderer() {
  const close = vi.fn(async () => {});
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  const ctx = { drawImage() {}, fillRect() {} };
  vi.stubGlobal('document', { createElement: () => ({ captureStream: () => stream, getContext: () => ctx }) });
  vi.stubGlobal('AudioContext', class {
    createMediaStreamDestination() { return { stream }; }
    close = close;
  });
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported() { return true; }
    state = 'inactive';
    onstop?: () => void;
    ondataavailable?: (event: { data: Blob }) => void;
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['last chunk']) });
      this.onstop?.();
    }
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  return { close, stop };
}

const image = { id: 1, kind: 'image', path: 'example.jpg', caption: '', start: 0, end: 3 };
const options = { width: 64, height: 64, fps: 24, transition: 0, withAudio: false };

it('discards partial output if cancelled during the last clip', async () => {
  const { close, stop } = renderer();
  vi.mocked(loadImage).mockResolvedValue({ naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement);
  let cancelled = false;
  await expect(recordPlan([image], { ...options, onProgress: () => { cancelled = true; }, shouldStop: () => cancelled }))
    .rejects.toThrow('Cancelled');
  expect(close).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalledOnce();
});

it('releases the recorder stream and audio context on decode failure', async () => {
  const { close, stop } = renderer();
  vi.mocked(loadImage).mockRejectedValue(new Error('Decode failed'));
  await expect(recordPlan([image], options)).rejects.toThrow('Decode failed');
  expect(close).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalledOnce();
});

it('waits for the final data and releases tracks after a successful recording', async () => {
  const { stop } = renderer();
  const canvas = document.createElement('canvas');
  const result = await recordCanvas(canvas, 24, 8_000_000, async () => {});
  expect(result.ext).toBe('mp4');
  expect(result.blob.type).toBe('video/mp4');
  expect(await result.blob.text()).toBe('last chunk');
  expect(stop).toHaveBeenCalledOnce();
});
