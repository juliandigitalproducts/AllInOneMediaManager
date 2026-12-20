// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import {
  rectIoU,
  getSafeRenderScale,
  checkSimdSupport,
  getBaseUrl,
  getVendorUrl
} from './pdfRedactor';

describe('PDF Redactor & OCR Service', () => {
  it('measures box overlap for the text-layer/OCR de-duplication', () => {
    expect(rectIoU([0, 0, 10, 10], [0, 0, 10, 10])).toBe(1);
    expect(rectIoU([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0);
    // Same word, OCR box slightly shifted: well above the 0.45 de-dup threshold
    expect(rectIoU([100, 50, 160, 62], [101, 51, 161, 63])).toBeGreaterThan(0.45);
    // Neighbouring word on the same line: no overlap
    expect(rectIoU([100, 50, 160, 62], [165, 50, 220, 62])).toBe(0);
  });

  it('calculates safe render scale within max dimensions', () => {
    // Standard A4: 595 x 842 at 2.0x scale -> 1190 x 1684, well within 3200
    const scaleStandard = getSafeRenderScale(595, 842, 2.0, 3200);
    expect(scaleStandard).toBe(2.0);

    // Large map/blueprint: 3000 x 4000 at 2.0x scale -> 6000 x 8000, exceeds 3200
    const scaleLarge = getSafeRenderScale(3000, 4000, 2.0, 3200);
    expect(scaleLarge).toBeLessThan(1.0);
    expect(4000 * scaleLarge).toBeLessThanOrEqual(3200);
  });

  it('runs SIMD detection safely in node/environment', () => {
    const hasSimd = checkSimdSupport();
    expect(typeof hasSimd).toBe('boolean');
  });

  it('generates vendor URLs correctly', () => {
    const base = getBaseUrl();
    expect(typeof base).toBe('string');
    const workerUrl = getVendorUrl('worker.min.js');
    expect(workerUrl).toContain('worker.min.js');
  });
});

describe('buildRedactedPdfBlob (pdf-lib export)', () => {
  // Minimal JPEG header (SOI + SOF0 + EOI): enough for pdf-lib to read size and colour space.
  const fakeJpeg = (w: number, h: number) =>
    new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03,
      0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);

  it('writes one page per source page with the original point size and burns all boxes', async () => {
    const fills: number[][] = [];
    const g = globalThis as any;
    const prevDocument = g.document;
    g.document = {
      createElement: () => {
        const canvas: any = {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: '',
            fillRect: (...a: number[]) => fills.push(a)
          }),
          toBlob: (cb: (b: Blob) => void) => cb(new Blob([fakeJpeg(canvas.width, canvas.height)]))
        };
        return canvas;
      }
    };
    try {
      const sizes = [[595, 842], [842, 595]];
      const pdfDoc = {
        getPage: async (n: number) => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: sizes[n - 1][0] * scale, height: sizes[n - 1][1] * scale }),
          render: () => ({ promise: Promise.resolve() })
        })
      };
      const { buildRedactedPdfBlob } = await import('./pdfRedactor');
      const fileModel: any = {
        pdfDoc,
        pages: [
          { pageIndex: 0, width: 595, height: 842, text: '', words: [], entities: [
            { enabled: true, rects: [[10, 10, 50, 20]] },
            { enabled: false, rects: [[60, 60, 90, 70]] }
          ], manualRects: [[100, 100, 200, 120]] },
          { pageIndex: 1, width: 842, height: 595, text: '', words: [], entities: [] }
        ]
      };
      const { blob, redactedCount } = await buildRedactedPdfBlob(fileModel);
      expect(redactedCount).toBe(2);
      expect(blob.type).toBe('application/pdf');

      const { PDFDocument } = await import('pdf-lib');
      const out = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
      expect(out.getPageCount()).toBe(2);
      expect(out.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
      expect(out.getPage(1).getSize()).toEqual({ width: 842, height: 595 });
      // White background per page + two black boxes on page 1.
      expect(fills.length).toBe(4);

      // Same regression as BlackMyData B1 (code review X3): every output page – also the unredacted page 2 – is a
      // freshly rendered image. Nothing of the source (shared /Resources, fonts, scan images) is copied over.
      const { PDFName, PDFDict, PDFRawStream } = await import('pdf-lib');
      const objects = out.context.enumerateIndirectObjects().map(([, o]) => o);
      const images = objects.filter((o) => o instanceof PDFRawStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image');
      expect(images.length).toBe(2);
      for (const img of images) expect(String((img as any).dict.get(PDFName.of('Filter')))).toBe('/DCTDecode');
      expect(objects.some((o) => o instanceof PDFDict && String(o.get(PDFName.of('Type'))) === '/Font')).toBe(false);
      for (const pg of out.getPages()) {
        const res = pg.node.Resources();
        const fonts = res?.get(PDFName.of('Font'));
        expect(fonts === undefined || (fonts instanceof PDFDict && fonts.keys().length === 0)).toBe(true);
        expect(pg.node.get(PDFName.of('Annots'))).toBeUndefined();
      }
    } finally {
      g.document = prevDocument;
    }
  });
});
