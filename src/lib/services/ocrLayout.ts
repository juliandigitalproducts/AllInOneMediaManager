// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Page-layout helpers for OCR of scans and photographed documents
 * (same logic as BlackMyData 1.5.x, ocr_utils.js).
 */

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Finds the sheet of paper in a photo (e.g. an invoice lying on a carpet).
 * The background is textured and darker than the paper; OCR on it produces
 * pages of garbage and costs time. Works on a ~240 px block-mean grid:
 * Otsu threshold on brightness, largest bright 4-connected region, its
 * bounding box plus a small margin. Returns null when no clear sheet is found
 * or it already fills the page (normal scans and digital PDFs).
 */
export function findDocumentBounds(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Bounds | null {
  if (!rgba || width < 200 || height < 200) return null;
  const block = Math.max(2, Math.ceil(Math.max(width, height) / 240));
  const gw = Math.floor(width / block);
  const gh = Math.floor(height / block);
  const lum = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let sum = 0;
      let n = 0;
      for (let y = gy * block; y < (gy + 1) * block; y += 2) {
        let p = (y * width + gx * block) * 4;
        for (let x = 0; x < block; x += 2, p += 8) {
          sum += (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
          n++;
        }
      }
      lum[gy * gw + gx] = sum / n;
    }
  }

  // Otsu threshold on the block means.
  const hist = new Float64Array(256);
  for (let i = 0; i < lum.length; i++) hist[Math.min(255, Math.round(lum[i]))]++;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 200;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = lum.length - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
    }
  }

  // Largest bright region; text inside the sheet is mostly averaged away by the blocks.
  const seen = new Uint8Array(lum.length);
  const queue = new Int32Array(lum.length);
  let bestBox: [number, number, number, number] | null = null;
  let bestCount = 0;
  for (let start = 0; start < lum.length; start++) {
    if (seen[start] || lum[start] <= threshold) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    let x0 = gw;
    let y0 = gh;
    let x1 = 0;
    let y1 = 0;
    let count = 0;
    while (head < tail) {
      const i = queue[head++];
      const x = i % gw;
      const y = (i / gw) | 0;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const j of nb) {
        if (j >= 0 && !seen[j] && lum[j] > threshold) {
          seen[j] = 1;
          queue[tail++] = j;
        }
      }
    }
    if (count > bestCount) {
      bestCount = count;
      bestBox = [x0, y0, x1, y1];
    }
  }
  if (!bestBox) return null;

  const boxArea = (bestBox[2] - bestBox[0] + 1) * (bestBox[3] - bestBox[1] + 1);
  const share = boxArea / (gw * gh);
  // A sheet must be large, compact and clearly smaller than the page.
  if (share < 0.15 || share > 0.88 || bestCount / boxArea < 0.55) return null;

  const margin = 2;
  return {
    x0: Math.max(0, (bestBox[0] - margin) * block),
    y0: Math.max(0, (bestBox[1] - margin) * block),
    x1: Math.min(width, (bestBox[2] + 1 + margin) * block),
    y1: Math.min(height, (bestBox[3] + 1 + margin) * block)
  };
}

/**
 * Picks row positions near the requested cut lines that run through the
 * whitespace between text lines, so parallel OCR stripes never cut a line
 * of text in half. Searches ±searchPx around each target for the row band
 * with the fewest dark pixels. `dark` holds one dark-pixel count per row.
 */
export function findTextGapRows(dark: ArrayLike<number>, targets: number[], searchPx: number, band = 5): number[] {
  const h = dark.length;
  const prefix = new Float64Array(h + 1);
  for (let y = 0; y < h; y++) prefix[y + 1] = prefix[y] + dark[y];
  const bandSum = (y: number) => prefix[Math.min(h, y + band + 1)] - prefix[Math.max(0, y - band)];
  return targets.map((t) => {
    let bestY = t;
    let bestVal = Infinity;
    for (let y = Math.max(1, t - searchPx); y <= Math.min(h - 2, t + searchPx); y++) {
      const v = bandSum(y) + Math.abs(y - t) * 0.001; // tie-break: closest to the target
      if (v < bestVal) {
        bestVal = v;
        bestY = y;
      }
    }
    return bestY;
  });
}
