// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import { detectPiiRules } from './pii';
import { findDocumentBounds, findTextGapRows } from './ocrLayout';

// Invented data (no real person or shop), shaped like the OCR of a photographed invoice
// (two columns on one line, folds, misread letters).
const INVOICE_OCR = [
  'Bill To   Florian Weber     Ship To  Florian Wcbor',
  '  Sonnenhaldebtick 10      Sonnenhaldebiick 10   os',
  ' Musteringen, 54321    Musteringen, 54321',
  ' Germany Germany',
  '   Tel: +4915799P042     pr',
  ' “haa: KORBMLTS AE',
  'Musterfirma ALPHA Monitor Arm x2'
].join('\n');

const found = (text: string) =>
  detectPiiRules(text, {}, {}, { first_names: new Set(), last_names: new Set() }, 'high').map((m) => `${m.category}:${m.text}`);

describe('PII rules for OCR of photographed documents', () => {
  const result = found(INVOICE_OCR);

  it('takes a labelled phone number even with misread digits', () => {
    expect(result).toContain('phone:+4915799P042');
    expect(found('Telefonat am Montag mit Kunde').some((r) => r.startsWith('phone:'))).toBe(false);
  });

  it('takes misspelled streets above a PLZ line, per column', () => {
    expect(result).toContain('address:Sonnenhaldebtick 10');
    expect(result).toContain('address:Sonnenhaldebiick 10');
    expect(result).toContain('address:Musteringen, 54321');
    expect(result.some((r) => /54321\s{4,}Musteringen/.test(r))).toBe(false);
  });

  it('redacts the misread surname after a known first name', () => {
    expect(result).toContain('name:Florian Weber');
    expect(result).toContain('name:Florian Wcbor');
    expect(found('Florian Weber kam.\nFlorian und Anna').some((r) => r === 'name:Florian und')).toBe(false);
  });

  it('keeps house numbers inside their column', () => {
    const cols = found('RZ          Sonnenhaldeblick 10                      A fe        apts\n  Musteringen, 54321');
    expect(cols).toContain('address:Sonnenhaldeblick 10');
    expect(found('Hauptstraße 10a, Lindenweg 4 b und Am Markt 10-12')).toEqual(
      expect.arrayContaining(['address:Hauptstraße 10a', 'address:Lindenweg 4 b'])
    );
  });

  it('ignores product words and unlabelled capital words', () => {
    expect(result.some((r) => r.includes('Monitor'))).toBe(false);
    expect(result.some((r) => r.includes('KORBMLTS'))).toBe(false);
    expect(found('BIC: COBADEFFXXX')).toContain('iban:COBADEFFXXX');
  });
});

describe('OCR layout helpers', () => {
  it('cuts stripes in the gap between text lines', () => {
    // Text rows 0–39 and 60–99, gap 40–59; the target 45 moves into the gap.
    const dark = Array.from({ length: 100 }, (_, y) => (y >= 40 && y < 60 ? 0 : 50));
    const [cut] = findTextGapRows(dark, [45], 20, 3);
    expect(cut).toBeGreaterThanOrEqual(43);
    expect(cut).toBeLessThanOrEqual(56);
  });

  it('finds a bright sheet on a darker background, and nothing on a plain page', () => {
    const w = 400;
    const h = 600;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sheet = x >= 80 && x < 320 && y >= 100 && y < 500;
        const v = sheet ? 245 : 150;
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    }
    const b = findDocumentBounds(rgba, w, h)!;
    expect(b).not.toBeNull();
    expect(b.x0).toBeLessThanOrEqual(80);
    expect(b.x1).toBeGreaterThanOrEqual(320);
    expect(b.x1 - b.x0).toBeLessThan(w * 0.8);
    expect(findDocumentBounds(new Uint8ClampedArray(w * h * 4).fill(250), w, h)).toBeNull();
  });
});
