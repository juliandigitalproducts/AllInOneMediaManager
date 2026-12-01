// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
// The example files (public/samples, scripts/make-samples.py) carry camera, date and GPS data that the tools
// rely on – the EXIF reader must see them.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { readExif } from './exif';

const sample = (name: string) => {
  const b = fs.readFileSync(path.join(__dirname, '../../public/samples', name));
  return new File([b], name);
};

describe('EXIF of the example files', () => {
  it('reads date, camera and GPS', async () => {
    const r = await readExif(sample('IMG_2041.JPG'));
    expect(r.takenAt && new Date(r.takenAt * 1000).toISOString()).toBe('2024-07-14T10:22:05.000Z');
    expect(r.camera).toContain('Beispielkamera 1');
    expect(r.gps?.[0]).toBeCloseTo(54.9079, 3);
    expect(r.gps?.[1]).toBeCloseTo(8.3036, 3);
  });
  it('reads the date of a photo without camera data', async () => {
    const r = await readExif(sample('IMG-20240512-WA0003.jpg'));
    expect(r.takenAt && new Date(r.takenAt * 1000).toISOString()).toBe('2024-05-12T15:03:00.000Z');
  });
});
