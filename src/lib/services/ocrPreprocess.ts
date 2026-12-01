// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Image preprocessing for OCR of scans and photos: contrast stretch, Sauvola
 * binarization and deskew (same algorithms as BlackMyData 1.5.x, ocr_utils.js,
 * "precise" mode). Photographed documents with shadows and folds are read far
 * better after this than from the raw colour image.
 */

export function rotatePoint(x: number, y: number, angleRad: number, cx: number, cy: number): [number, number] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = x - cx;
  const dy = y - cy;
  return [
    cx + dx * cos - dy * sin,
    cy + dx * sin + dy * cos
  ];
}

export function rotateBoxToAABB(box: number[], angleRad: number, cx: number, cy: number, clampW = Infinity, clampH = Infinity): [number, number, number, number] {
  if (!angleRad || Math.abs(angleRad) < 1e-4) {
    return [
      Math.max(0, box[0]),
      Math.max(0, box[1]),
      Math.min(clampW, box[2]),
      Math.min(clampH, box[3])
    ];
  }

  const [x0, y0, x1, y1] = box;
  const corners = [
    rotatePoint(x0, y0, angleRad, cx, cy),
    rotatePoint(x1, y0, angleRad, cx, cy),
    rotatePoint(x1, y1, angleRad, cx, cy),
    rotatePoint(x0, y1, angleRad, cx, cy)
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < 4; i++) {
    const [px, py] = corners[i];
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }

  return [
    Math.max(0, Math.round(minX * 100) / 100),
    Math.max(0, Math.round(minY * 100) / 100),
    Math.min(clampW, Math.round(maxX * 100) / 100),
    Math.min(clampH, Math.round(maxY * 100) / 100)
  ];
}

export function rgbaToGrayscale(data: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const totalPixels = width * height;
  const gray = new Uint8Array(totalPixels);
  let p = 0;
  for (let i = 0; i < totalPixels; i++) {
    // 0.299*R + 0.587*G + 0.114*B
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
    p += 4;
  }
  return gray;
}

export function contrastStretchGrayscale(gray: Uint8Array, width: number, height: number): Uint8Array {
  const totalPixels = width * height;
  const hist = new Int32Array(256);
  for (let i = 0; i < totalPixels; i++) {
    hist[gray[i]]++;
  }

  const pLowCount = Math.floor(totalPixels * 0.01);
  const pHighCount = Math.floor(totalPixels * 0.99);

  let lowVal = 0;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= pLowCount) {
      lowVal = i;
      break;
    }
  }

  let highVal = 255;
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc >= totalPixels - pHighCount) {
      highVal = i;
      break;
    }
  }

  if (highVal <= lowVal) return gray;

  const scale = 255 / (highVal - lowVal);
  const stretched = new Uint8Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const v = gray[i];
    if (v <= lowVal) stretched[i] = 0;
    else if (v >= highVal) stretched[i] = 255;
    else stretched[i] = Math.min(255, Math.max(0, Math.round((v - lowVal) * scale)));
  }
  return stretched;
}

export function sauvolaBinarize(gray: Uint8Array, width: number, height: number, windowSize = 31, k = 0.32, R = 128): Uint8Array {
  const totalPixels = width * height;
  const radius = Math.floor(windowSize / 2);

  // Compute integral image and integral image of squares
  // Using Float64Array to prevent overflow on large images (e.g. 3500x2500)
  const intW = width + 1;
  const intH = height + 1;
  const intSum = new Float64Array(intW * intH);
  const intSqSum = new Float64Array(intW * intH);

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    let rowSqSum = 0;
    const srcRowOffset = y * width;
    const intRowOffset = (y + 1) * intW;
    const prevIntRowOffset = y * intW;

    for (let x = 0; x < width; x++) {
      const val = gray[srcRowOffset + x];
      rowSum += val;
      rowSqSum += val * val;

      const idx = intRowOffset + (x + 1);
      const prevIdx = prevIntRowOffset + (x + 1);
      intSum[idx] = intSum[prevIdx] + rowSum;
      intSqSum[idx] = intSqSum[prevIdx] + rowSqSum;
    }
  }

  const binary = new Uint8Array(totalPixels);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const rowOffset = y * width;

    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);

      const area = (x1 - x0 + 1) * (y1 - y0 + 1);

      // Rect sum from integral image: D - B - C + A
      const A_idx = y0 * intW + x0;
      const B_idx = y0 * intW + (x1 + 1);
      const C_idx = (y1 + 1) * intW + x0;
      const D_idx = (y1 + 1) * intW + (x1 + 1);

      const sum = intSum[D_idx] - intSum[B_idx] - intSum[C_idx] + intSum[A_idx];
      const sqSum = intSqSum[D_idx] - intSqSum[B_idx] - intSqSum[C_idx] + intSqSum[A_idx];

      const mean = sum / area;
      const variance = Math.max(0, (sqSum / area) - (mean * mean));
      const std = Math.sqrt(variance);

      const threshold = mean * (1 + k * ((std / R) - 1));
      const pixelVal = gray[rowOffset + x];

      // 0 = black (text), 255 = white (background)
      binary[rowOffset + x] = pixelVal <= threshold ? 0 : 255;
    }
  }

  return binary;
}

export function estimateDeskewAngle(binary: Uint8Array, width: number, height: number, maxAngleDeg = 4.5, stepDeg = 0.25): number {
  if (!binary || width < 100 || height < 100) return 0;

  // We evaluate variance of horizontal row sums at rotated angles.
  // When text lines are horizontal, rows containing text have high density
  // and inter-line spaces have 0 density, resulting in maximum variance.
  const cx = width / 2;
  const cy = height / 2;

  let bestAngle = 0;
  let maxVariance = -1;

  // Use a vertical sampling step for efficiency
  const sampleYStep = Math.max(1, Math.floor(height / 400));
  const sampleXStep = Math.max(1, Math.floor(width / 300));

  const numAngles = Math.floor((maxAngleDeg * 2) / stepDeg) + 1;

  for (let a = 0; a < numAngles; a++) {
    const angleDeg = -maxAngleDeg + a * stepDeg;
    const angleRad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);

    const numBins = Math.floor(height / (sampleYStep * 2));
    const bins = new Float32Array(numBins);

    let totalPoints = 0;
    let sumDensity = 0;

    for (let y = Math.floor(height * 0.1); y < Math.floor(height * 0.9); y += sampleYStep) {
      const dy = y - cy;
      const rowOffset = y * width;
      for (let x = Math.floor(width * 0.1); x < Math.floor(width * 0.9); x += sampleXStep) {
        // Check if pixel is dark (text)
        if (binary[rowOffset + x] < 128) {
          const dx = x - cx;
          // Projected Y
          const rotY = cy - dx * sin + dy * cos;
          const binIdx = Math.floor((rotY / height) * numBins);
          if (binIdx >= 0 && binIdx < numBins) {
            bins[binIdx]++;
            totalPoints++;
            sumDensity++;
          }
        }
      }
    }

    if (totalPoints < 100) continue;

    const mean = sumDensity / numBins;
    let variance = 0;
    for (let b = 0; b < numBins; b++) {
      const diff = bins[b] - mean;
      variance += diff * diff;
    }

    if (variance > maxVariance) {
      maxVariance = variance;
      bestAngle = angleDeg;
    }
  }

  // Ignore tiny angles (< 0.35 deg) to prevent unnecessary resampling blur
  if (Math.abs(bestAngle) < 0.35) {
    return 0;
  }

  return Math.round(bestAngle * 100) / 100;
}

export interface PreparedOcrImage {
  canvas: HTMLCanvasElement;
  /** Rotation applied to straighten the page (radians); boxes found on `canvas` are rotated back by -angle. */
  angleRad: number;
  cx: number;
  cy: number;
}

/** Binarizes (and, if the page is tilted, straightens) a canvas for Tesseract. */
export function prepareCanvasForOcr(src: HTMLCanvasElement, deskew = true): PreparedOcrImage {
  const w = src.width;
  const h = src.height;
  const cx = w / 2;
  const cy = h / 2;
  const data = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  const binary = sauvolaBinarize(contrastStretchGrayscale(rgbaToGrayscale(data, w, h), w, h), w, h);
  const skewDeg = deskew ? estimateDeskewAngle(binary, w, h) : 0;
  const angleRad = Math.abs(skewDeg) >= 0.35 ? (-skewDeg * Math.PI) / 180 : 0;

  const bin = document.createElement('canvas');
  bin.width = w;
  bin.height = h;
  const binCtx = bin.getContext('2d')!;
  const img = binCtx.createImageData(w, h);
  for (let i = 0, p = 0; i < binary.length; i++, p += 4) {
    img.data[p] = img.data[p + 1] = img.data[p + 2] = binary[i];
    img.data[p + 3] = 255;
  }
  binCtx.putImageData(img, 0, 0);
  if (!angleRad) return { canvas: bin, angleRad: 0, cx, cy };

  const rot = document.createElement('canvas');
  rot.width = w;
  rot.height = h;
  const rotCtx = rot.getContext('2d')!;
  rotCtx.fillStyle = '#ffffff';
  rotCtx.fillRect(0, 0, w, h);
  rotCtx.translate(cx, cy);
  rotCtx.rotate(angleRad);
  rotCtx.drawImage(bin, -cx, -cy);
  return { canvas: rot, angleRad, cx, cy };
}
