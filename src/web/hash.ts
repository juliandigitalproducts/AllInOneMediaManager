// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** TypeScript port of src-tauri/src/media/hash.rs (same algorithms, same hex format). */
export const THUMB = 64;

export interface FrameSig {
  t: number;
  ph: string;
  ph16: string;
  dh: string;
  ah: string;
  ph_t: string[];
  rgb: [number, number, number];
  luma: number;
  flat: number;
}

type Bits = bigint[];

function fromBools(bits: boolean[]): Bits {
  const words: bigint[] = new Array(Math.ceil(bits.length / 64)).fill(0n);
  bits.forEach((b, i) => {
    if (b) words[i >> 6] |= 1n << BigInt(i & 63);
  });
  return words;
}

export const toHex = (w: Bits) => w.map((x) => x.toString(16).padStart(16, '0')).join('');
export const fromHex = (s: string): Bits => (s.match(/.{16}/g) ?? []).map((h) => BigInt('0x' + h));

function popcount(x: bigint) {
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
}

export function hamming(a: string, b: string): number {
  const x = fromHex(a);
  const y = fromHex(b);
  let d = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) d += popcount(x[i] ^ y[i]);
  return d;
}

export function rgbToGray(rgb: Uint8Array | Uint8ClampedArray, stride = 3): Float32Array {
  const n = rgb.length / stride;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.299 * rgb[i * stride] + 0.587 * rgb[i * stride + 1] + 0.114 * rgb[i * stride + 2];
  return out;
}

export function resizeArea(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh);
  const sx = sw / dw;
  const sy = sh / dh;
  for (let dy = 0; dy < dh; dy++) {
    const y0 = dy * sy;
    const y1 = y0 + sy;
    for (let dx = 0; dx < dw; dx++) {
      const x0 = dx * sx;
      const x1 = x0 + sx;
      let acc = 0;
      let ws = 0;
      for (let y = Math.floor(y0); y < y1 && y < sh; y++) {
        const wy = Math.max(0, Math.min(y1, y + 1) - Math.max(y0, y));
        for (let x = Math.floor(x0); x < x1 && x < sw; x++) {
          const wx = Math.max(0, Math.min(x1, x + 1) - Math.max(x0, x));
          acc += src[y * sw + x] * wx * wy;
          ws += wx * wy;
        }
      }
      out[dy * dw + dx] = ws ? acc / ws : 0;
    }
  }
  return out;
}

function ahash(g: Float32Array) {
  const s = resizeArea(g, THUMB, THUMB, 8, 8);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return toHex(fromBools([...s].map((v) => v > mean)));
}

function dhash(g: Float32Array) {
  const s = resizeArea(g, THUMB, THUMB, 9, 8);
  const bits: boolean[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(s[y * 9 + x] > s[y * 9 + x + 1]);
  return toHex(fromBools(bits));
}

const dctCache = new Map<number, Float32Array>();
function dctMatrix(n: number) {
  let m = dctCache.get(n);
  if (m) return m;
  m = new Float32Array(n * n);
  for (let u = 0; u < n; u++) {
    const scale = u === 0 ? Math.sqrt(1 / n) : Math.sqrt(2 / n);
    for (let x = 0; x < n; x++) m[u * n + x] = scale * Math.cos((Math.PI * (2 * x + 1) * u) / (2 * n));
  }
  dctCache.set(n, m);
  return m;
}

export function phash(g: Float32Array, size: number) {
  const n = size >= 16 ? 64 : 32;
  size = Math.min(size, n / 2);
  const img = n === THUMB ? g : resizeArea(g, THUMB, THUMB, n, n);
  const m = dctMatrix(n);
  const tmp = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let u = 0; u < size; u++) {
      let s = 0;
      for (let x = 0; x < n; x++) s += m[u * n + x] * img[y * n + x];
      tmp[y * n + u] = s;
    }
  const coeffs: number[] = [];
  for (let v = 0; v < size; v++)
    for (let u = 0; u < size; u++) {
      let s = 0;
      for (let y = 0; y < n; y++) s += m[v * n + y] * tmp[y * n + u];
      coeffs.push(s);
    }
  const sorted = coeffs.slice(1).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  return toHex(fromBools(coeffs.map((c) => c > median)));
}

function dihedral(g: Float32Array): Float32Array[] {
  const n = THUMB;
  const out: Float32Array[] = [];
  for (let t = 0; t < 8; t++) {
    const v = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [sx, sy] = [[x, y], [y, n - 1 - x], [n - 1 - x, n - 1 - y], [n - 1 - y, x], [n - 1 - x, y], [y, x], [x, n - 1 - y], [n - 1 - y, n - 1 - x]][t];
        v[y * n + x] = g[sy * n + sx];
      }
    out.push(v);
  }
  return out;
}

export function laplacianVariance(g: Float32Array, w: number, h: number) {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const l = g[y * w + x - 1] + g[y * w + x + 1] + g[(y - 1) * w + x] + g[(y + 1) * w + x] - 4 * g[y * w + x];
      sum += l;
      sq += l * l;
      n++;
    }
  const mean = sum / n;
  return sq / n - mean * mean;
}

export function frameSignature(rgb: Uint8Array, t: number, transforms: boolean): FrameSig {
  const g = rgbToGray(rgb);
  const mean = g.reduce((a, b) => a + b, 0) / g.length;
  const sd = Math.sqrt(g.reduce((a, v) => a + (v - mean) ** 2, 0) / g.length);
  const c = [0, 0, 0];
  for (let i = 0; i < rgb.length; i += 3) (c[0] += rgb[i]), (c[1] += rgb[i + 1]), (c[2] += rgb[i + 2]);
  const px = rgb.length / 3;
  return {
    t,
    ph: phash(g, 8),
    ph16: phash(g, 16),
    dh: dhash(g),
    ah: ahash(g),
    ph_t: transforms ? dihedral(g).map((d) => phash(d, 8)) : [],
    rgb: [c[0] / px, c[1] / px, c[2] / px],
    luma: mean,
    flat: sd,
  };
}

export function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
