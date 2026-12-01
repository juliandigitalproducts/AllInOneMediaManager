// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * On-device face detection and 128-d face descriptors.
 * Uses @vladmandic/face-api (MIT, © Vladimir Mandic; based on face-api.js by
 * Vincent Mühler, MIT) with TensorFlow.js (Apache-2.0). Models are bundled –
 * no image ever leaves the device for person recognition.
 */
import { loadImage, loadVideo, mediaUrl, samplePositions, seek, yieldUI } from './media';

type FaceApi = typeof import('@vladmandic/face-api/dist/face-api.esm.js');
// Loaded lazily: TensorFlow.js is large and only needed by the People tool.
let faceapi: FaceApi;
let ready: Promise<void> | null = null;
let readyFor = '';

/**
 * Loads the networks and runs one warm-up pass. The first inference compiles
 * the GPU shaders (can take many seconds); doing it here, behind a visible
 * "preparing models" step, keeps the per-image loop responsive.
 * `modelDir` (optional) is a local folder with face-api compatible weights
 * (`*-weights_manifest.json` + `.bin`); missing files fall back to the bundled ones.
 */
export function initFaces(modelDir = ''): Promise<void> {
  if (ready && readyFor === modelDir) return ready;
  readyFor = modelDir;
  ready = (async () => {
    faceapi = await import('@vladmandic/face-api/dist/face-api.esm.js');
    await (faceapi.tf as any).ready?.();
    const custom = modelDir && !import.meta.env.VITE_WEB ? mediaUrl(modelDir.replace(/[\\/]+$/, '')) : '';
    const load = async (net: any) => {
      if (custom) {
        try {
          await net.loadFromUri(custom);
          return;
        } catch {
          /* not present in the custom folder – use the bundled model */
        }
      }
      await net.loadFromUri(import.meta.env.VITE_WEB ? './models' : '/models');
    };
    await Promise.all([faceapi.nets.ssdMobilenetv1, faceapi.nets.tinyFaceDetector, faceapi.nets.faceLandmark68Net, faceapi.nets.faceRecognitionNet].map(load));
    const warm = document.createElement('canvas');
    warm.width = warm.height = 160;
    await faceapi.detectAllFaces(warm, new faceapi.SsdMobilenetv1Options()).withFaceLandmarks().withFaceDescriptors();
  })();
  ready.catch(() => (ready = null));
  return ready;
}

export interface FaceOptions {
  detector: 'ssd' | 'tiny' | 'customModel';
  modelDir?: string;
  minScore: number;
  inputSize: number;
  minFacePx: number;
  videoFrames: number;
  /** UltraFast: a coarse tiny-detector pass first; only frames with faces get the full model. */
  ultraFast?: boolean;
}

export interface Face {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  descriptor: number[];
}

function detectorOptions(o: FaceOptions) {
  return o.detector === 'tiny'
    ? new faceapi.TinyFaceDetectorOptions({ inputSize: o.inputSize, scoreThreshold: o.minScore })
    : new faceapi.SsdMobilenetv1Options({ minConfidence: o.minScore });
}

async function detect(src: HTMLImageElement | HTMLCanvasElement, t: number, o: FaceOptions, w: number, h: number): Promise<Face[]> {
  const results = await faceapi.detectAllFaces(src as any, detectorOptions(o)).withFaceLandmarks().withFaceDescriptors();
  return results
    .filter((r: any) => r.detection.box.width >= o.minFacePx && r.detection.box.height >= o.minFacePx)
    .map((r: any) => ({
      t,
      x: r.detection.box.x / w,
      y: r.detection.box.y / h,
      w: r.detection.box.width / w,
      h: r.detection.box.height / h,
      score: r.detection.score,
      descriptor: Array.from(r.descriptor as Float32Array),
    }));
}

/**
 * Coarse pre-check: tiny detector on a ≤416 px copy, no landmarks/descriptors.
 * It is tuned to rather find too many faces than miss one (low score threshold),
 * the full model then confirms them.
 */
async function anyFace(src: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, w: number, h: number): Promise<boolean> {
  const s = Math.min(1, 416 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  // Low threshold on purpose: this is only a pre-check, a miss here loses the face for good (old black-and-white
  // photos score low); false alarms just cost one full detection.
  const r = await faceapi.detectAllFaces(c as any, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.15 }));
  return r.length > 0;
}

/** Large photos are scaled to ≤1600 px first: faster, and detection quality is unaffected. */
function scaled(src: HTMLImageElement | HTMLVideoElement, w: number, h: number) {
  const s = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export async function facesFor(path: string, kind: string, o: FaceOptions): Promise<Face[]> {
  await initFaces(o.detector === 'customModel' ? o.modelDir : '');
  if (kind === 'video') {
    const v = await loadVideo(path);
    const out: Face[] = [];
    for (const t of samplePositions(v.duration, o.videoFrames, 3, 3)) {
      await seek(v, t);
      await yieldUI();
      if (o.ultraFast && !(await anyFace(v, v.videoWidth, v.videoHeight))) continue;
      const c = scaled(v, v.videoWidth, v.videoHeight);
      out.push(...(await detect(c, t, o, c.width, c.height)));
    }
    v.removeAttribute('src');
    v.load();
    return out;
  }
  const img = await loadImage(path);
  if (o.ultraFast && !(await anyFace(img, img.naturalWidth, img.naturalHeight))) return [];
  const c = scaled(img, img.naturalWidth, img.naturalHeight);
  return detect(c, 0, o, c.width, c.height);
}

/** Fast face boxes (tiny detector, no descriptors) – used to rank video cover frames. */
export async function faceBoxes(c: HTMLCanvasElement): Promise<{ score: number; area: number }[]> {
  await initFaces();
  const r = await faceapi.detectAllFaces(c as any, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }));
  return r.map((d: any) => ({ score: d.score, area: (d.box.width * d.box.height) / (c.width * c.height) }));
}
