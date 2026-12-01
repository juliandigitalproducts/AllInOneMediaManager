// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Image decoding with fallbacks. Browsers report every file they cannot read with the same message ("The source
 * image cannot be decoded") – for TIFF scans, HEIC photos from iPhones (outside Safari) or files whose name does not
 * match their content (a "QR-Code.png" that is really a TIFF). Here the real format is read from the first bytes:
 * - TIFF is decoded in JavaScript (UTIF, MIT),
 * - truncated files fall back to an <img> element, which still shows the readable part,
 * - everything else ends in an UnsupportedImageError naming the real format, so tools can skip such files with a
 *   clear note instead of reporting an analysis error.
 */
import UTIF from 'utif';
import { t } from '../i18n/index.svelte';

export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp' | 'avif' | 'heic' | 'tiff' | 'raw' | 'svg' | 'ico' | 'pdf' | 'unknown';

export function sniffFormat(b: Uint8Array): ImageFormat {
  const s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
  if (s(0, 3) === 'GIF') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
  if (s(0, 2) === 'BM') return 'bmp';
  if (s(0, 4) === 'FUJI') return 'raw';
  if (b[0] === 0x49 && b[1] === 0x49 && ((b[2] === 0x52 && b[3] === 0x4f) || (b[2] === 0x55 && b[3] === 0x00))) return 'raw';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)) {
    if (b[8] === 0x43 && b[9] === 0x52) return 'raw'; // Canon CR2
    return 'tiff';
  }
  if (s(4, 4) === 'ftyp') {
    const brand = s(8, 4);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
    if (brand === 'crx ') return 'raw'; // Canon CR3
  }
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'ico';
  if (s(0, 4) === '%PDF') return 'pdf';
  if (/<svg|<\?xml/i.test(s(0, 256))) return 'svg';
  return 'unknown';
}

export class UnsupportedImageError extends Error {
  constructor(public format: ImageFormat) {
    super(t('media.unsupported', { format: format === 'unknown' ? '?' : format.toUpperCase() }));
    this.name = 'UnsupportedImageError';
  }
}

function tiffToBitmap(buf: ArrayBuffer): Promise<ImageBitmap> {
  const ifds = UTIF.decode(buf);
  const page = ifds.find((i: any) => i.t256 && i.t257) ?? ifds[0];
  UTIF.decodeImage(buf, page, ifds);
  const rgba = UTIF.toRGBA8(page);
  const data = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, page.width * page.height * 4), page.width, page.height);
  return createImageBitmap(data);
}

function imgElementBitmap(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  return new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('img'));
  })
    .then(() => (img.naturalWidth ? createImageBitmap(img) : Promise.reject(new Error('empty'))))
    .finally(() => URL.revokeObjectURL(url));
}

export async function extractEmbeddedRawJpeg(buf: ArrayBuffer): Promise<ImageBitmap | null> {
  const bytes = new Uint8Array(buf);
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < bytes.length - 4; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      for (let j = i + 100; j < Math.min(bytes.length, i + 50000000); j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          const len = j + 2 - i;
          if (len > bestLen && len > 10000) {
            bestStart = i;
            bestLen = len;
          }
          i = j + 1;
          break;
        }
      }
    }
  }
  if (bestStart >= 0 && bestLen > 0) {
    const slice = bytes.subarray(bestStart, bestStart + bestLen);
    try {
      return await createImageBitmap(new Blob([slice], { type: 'image/jpeg' }));
    } catch {
      return null;
    }
  }
  return null;
}

/** Decodes any image blob the browser or our fallbacks can read; throws UnsupportedImageError otherwise. */
export async function decodeBitmap(blob: Blob, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, options);
  } catch {
    const head = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
    const format = sniffFormat(head);
    if (format === 'tiff' || format === 'raw') {
      try {
        return await tiffToBitmap(await blob.arrayBuffer());
      } catch {
        const rawBmp = await extractEmbeddedRawJpeg(await blob.arrayBuffer());
        if (rawBmp) return rawBmp;
        throw new UnsupportedImageError(format);
      }
    }
    const rawBmp = await extractEmbeddedRawJpeg(await blob.arrayBuffer());
    if (rawBmp) return rawBmp;
    try {
      return await imgElementBitmap(blob);
    } catch {
      throw new UnsupportedImageError(format);
    }
  }
}

/** Same as decodeBitmap, but returns an <img> element (for code that needs one), decoded from a PNG copy. */
export async function decodeImageElement(blob: Blob): Promise<HTMLImageElement> {
  const bmp = await decodeBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const png = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('toBlob'))), 'image/png'));
  const img = new Image();
  img.src = URL.createObjectURL(png);
  await img.decode();
  return img;
}
