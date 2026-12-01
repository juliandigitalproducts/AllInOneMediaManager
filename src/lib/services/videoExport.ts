// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Frame-exact video export for the web video editor.
 *
 * Every frame is rendered into a canvas and encoded with WebCodecs. Mediabunny writes the frames into a regular MP4
 * (H.264 + AAC, "fast start") or WebM (VP9/VP8 + Opus) file. The result does not depend on real time, tab visibility or
 * MediaRecorder. The former MediaRecorder export produced files of under one second, because a canvas that is not on
 * screen delivered almost no frames, and Chrome's fragmented MP4 lacked a total duration.
 *
 * Audio is mixed offline (OfflineAudioContext) from the clips' own files and encoded as one track.
 */
import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  canEncodeVideo,
  canEncodeAudio,
} from 'mediabunny';

export type ExportFormat = 'mp4' | 'webm';

export interface AudioPart {
  url: string;
  /** timeline position in seconds */
  start: number;
  /** offset into the source in seconds */
  inPoint: number;
  duration: number;
  volume: number;
}

export interface ExportPlan {
  format: ExportFormat;
  videoCodec: 'avc' | 'vp9' | 'vp8';
  audioCodec: 'aac' | 'opus' | null;
  /** true when the requested format could not be encoded here and the other one is used instead */
  switched: boolean;
}

export const webCodecsAvailable = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

/** Picks codecs this browser can encode; falls back to the other container when needed. */
export async function planExport(format: ExportFormat, width: number, height: number, fps: number, bitrate: number, withAudio: boolean): Promise<ExportPlan | null> {
  const tryFormat = async (f: ExportFormat): Promise<ExportPlan | null> => {
    const videoCodecs = f === 'mp4' ? (['avc'] as const) : (['vp9', 'vp8'] as const);
    let videoCodec: ExportPlan['videoCodec'] | null = null;
    for (const c of videoCodecs) {
      if (await canEncodeVideo(c, { width, height, bitrate, frameRate: fps }).catch(() => false)) {
        videoCodec = c;
        break;
      }
    }
    if (!videoCodec) return null;
    let audioCodec: ExportPlan['audioCodec'] = null;
    if (withAudio) {
      const ac = f === 'mp4' ? 'aac' : 'opus';
      if (await canEncodeAudio(ac, { numberOfChannels: 2, sampleRate: 48000, bitrate: 192_000 }).catch(() => false)) audioCodec = ac;
      else return null; // keep the sound: try the other container instead
    }
    return { format: f, videoCodec, audioCodec, switched: f !== format };
  };
  return (await tryFormat(format)) ?? (await tryFormat(format === 'mp4' ? 'webm' : 'mp4')) ?? (withAudio ? await planExport(format, width, height, fps, bitrate, false) : null);
}

/** Mixes all audio parts into one stereo AudioBuffer of the project length (null when nothing is audible). */
export async function mixAudio(parts: AudioPart[], duration: number, sampleRate = 48000): Promise<AudioBuffer | null> {
  const audible = parts.filter((p) => p.volume > 0 && p.duration > 0 && p.start < duration);
  if (!audible.length) return null;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * sampleRate)), sampleRate);
  const cache = new Map<string, Promise<AudioBuffer | null>>();
  const decode = (url: string) => {
    if (!cache.has(url)) {
      cache.set(
        url,
        fetch(url)
          .then((r) => r.arrayBuffer())
          .then((b) => ctx.decodeAudioData(b))
          .catch(() => null), // e.g. a video without a sound track
      );
    }
    return cache.get(url)!;
  };
  let any = false;
  for (const p of audible) {
    const buf = await decode(p.url);
    if (!buf) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = p.volume;
    src.connect(gain).connect(ctx.destination);
    const length = Math.min(p.duration, duration - p.start, Math.max(0, buf.duration - p.inPoint));
    if (length <= 0) continue;
    src.start(Math.max(0, p.start), Math.max(0, p.inPoint), length);
    any = true;
  }
  return any ? ctx.startRendering() : null;
}

export interface EncodeOptions {
  plan: ExportPlan;
  width: number;
  height: number;
  fps: number;
  duration: number;
  bitrate: number;
  audio: AudioBuffer | null;
  /** draws the frame at time t (seconds) into `canvas` */
  render: (t: number, canvas: HTMLCanvasElement) => Promise<void> | void;
  onProgress?: (frame: number, total: number) => void;
  isCancelled?: () => boolean;
}

export class ExportCancelled extends Error {}

export async function encodeTimeline(o: EncodeOptions): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = o.width;
  canvas.height = o.height;
  const output = new Output({
    format: o.plan.format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const video = new CanvasSource(canvas, { codec: o.plan.videoCodec, bitrate: o.bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: o.fps });
  let audio: AudioBufferSource | null = null;
  if (o.audio && o.plan.audioCodec) {
    audio = new AudioBufferSource({ codec: o.plan.audioCodec, bitrate: 192_000 });
    output.addAudioTrack(audio);
  }
  await output.start();
  try {
    if (audio && o.audio) await audio.add(o.audio);
    const total = Math.max(1, Math.round(o.duration * o.fps));
    for (let f = 0; f < total; f++) {
      if (o.isCancelled?.()) throw new ExportCancelled();
      const t = f / o.fps;
      await o.render(t, canvas);
      await video.add(t, 1 / o.fps);
      o.onProgress?.(f + 1, total);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  const buf = (output.target as BufferTarget).buffer!;
  return new Blob([buf], { type: o.plan.format === 'mp4' ? 'video/mp4' : 'video/webm' });
}
