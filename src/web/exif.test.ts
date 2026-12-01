// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, expect, it } from 'vitest';
import { readExif, stripGpsJpeg } from './exif';

/** Minimal JPEG with an Exif block: IFD0 → GPS IFD (latitude ref, latitude and longitude rationals). */
function jpegWithGps(): Uint8Array {
  const tiff = new Uint8Array(120);
  const dv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49, 0x2a, 0x00]);
  dv.setUint32(4, 8, true);
  // IFD0: one entry, GPSInfo → offset 26
  dv.setUint16(8, 1, true);
  dv.setUint16(10, 0x8825, true);
  dv.setUint16(12, 4, true);
  dv.setUint32(14, 1, true);
  dv.setUint32(18, 26, true);
  dv.setUint32(22, 0, true);
  // GPS IFD: LatitudeRef "N", Latitude and Longitude (3 rationals each, at 68 and 92)
  dv.setUint16(26, 3, true);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    dv.setUint16(at, tag, true);
    dv.setUint16(at + 2, type, true);
    dv.setUint32(at + 4, count, true);
    dv.setUint32(at + 8, value, true);
  };
  entry(28, 1, 2, 2, 0);
  tiff.set([0x4e, 0], 36);
  entry(40, 2, 5, 3, 68);
  entry(52, 4, 5, 3, 92);
  dv.setUint32(64, 0, true);
  [52, 1, 31, 1, 0, 1, 13, 1, 24, 1, 0, 1].forEach((v, i) => dv.setUint32(68 + i * 4, v, true));
  const exif = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
  const len = exif.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...exif, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9]);
}

function buildMetadataTiff(): Uint8Array {
  const buf = new Uint8Array(400);
  const dv = new DataView(buf.buffer);
  // Header: 'II', 42, offset to IFD0 (8)
  buf.set([0x49, 0x49, 0x2a, 0x00]);
  dv.setUint32(4, 8, true);

  // IFD0: 6 entries
  // 1. Make (0x010f) -> at 200 ("Sony")
  // 2. Model (0x0110) -> at 210 ("Alpha 7")
  // 3. Software (0x0131) -> at 225 ("AIOMM")
  // 4. Artist (0x013b) -> at 240 ("Martin")
  // 5. Copyright (0x8298) -> at 255 ("(C) 2026")
  // 6. ExifOffset (0x8769) -> at 86 (Exif IFD)
  dv.setUint16(8, 6, true);
  const entry = (at: number, tag: number, type: number, count: number, val: number) => {
    dv.setUint16(at, tag, true);
    dv.setUint16(at + 2, type, true);
    dv.setUint32(at + 4, count, true);
    dv.setUint32(at + 8, val, true);
  };
  entry(10, 0x010f, 2, 5, 200);
  entry(22, 0x0110, 2, 8, 210);
  entry(34, 0x0131, 2, 7, 225);
  entry(46, 0x013b, 2, 7, 240);
  entry(58, 0x8298, 2, 9, 255);
  entry(70, 0x8769, 4, 1, 86);
  dv.setUint32(82, 0, true); // next IFD

  // Exif IFD at offset 86: 6 entries
  // 1. ISO (0x8827) SHORT = 400
  // 2. FNumber (0x829d) RATIONAL -> at 170 (28/10 = 2.8)
  // 3. ExposureTime (0x829a) RATIONAL -> at 178 (1/125)
  // 4. FocalLength (0x920a) RATIONAL -> at 186 (50/1 = 50mm)
  // 5. Flash (0x9209) SHORT = 16
  // 6. LensModel (0xa434) ASCII -> at 270 ("FE 50mm F1.8")
  dv.setUint16(86, 6, true);
  entry(88, 0x8827, 3, 1, 400);
  entry(100, 0x829d, 5, 1, 170);
  entry(112, 0x829a, 5, 1, 178);
  entry(124, 0x920a, 5, 1, 186);
  entry(136, 0x9209, 3, 1, 16);
  entry(148, 0xa434, 2, 13, 270);
  dv.setUint32(160, 0, true);

  // Rationals:
  // FNumber: 28, 10
  dv.setUint32(170, 28, true);
  dv.setUint32(174, 10, true);
  // ExposureTime: 1, 125
  dv.setUint32(178, 1, true);
  dv.setUint32(182, 125, true);
  // FocalLength: 50, 1
  dv.setUint32(186, 50, true);
  dv.setUint32(190, 1, true);

  // Strings:
  const enc = (str: string, off: number) => {
    for (let i = 0; i < str.length; i++) buf[off + i] = str.charCodeAt(i);
    buf[off + str.length] = 0;
  };
  enc('Sony', 200);
  enc('Alpha 7', 210);
  enc('AIOMM', 225);
  enc('Martin', 240);
  enc('(C) 2026', 255);
  enc('FE 50mm F1.8', 270);

  return buf;
}

function makePngWithExif(tiff: Uint8Array): Uint8Array {
  // PNG signature: 8 bytes
  const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  // eXIf chunk: 4 bytes length, 'eXIf' (4 bytes), tiff data, 4 bytes CRC
  const chunkLen = tiff.length;
  const chunk = new Uint8Array(8 + chunkLen + 4);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, chunkLen); // Big-endian length
  chunk[4] = 0x65; // 'e'
  chunk[5] = 0x58; // 'X'
  chunk[6] = 0x49; // 'I'
  chunk[7] = 0x66; // 'f'
  chunk.set(tiff, 8);
  // CRC dummy
  dv.setUint32(8 + chunkLen, 0x12345678);
  // IEND chunk
  const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  return new Uint8Array([...header, ...chunk, ...iend]);
}

function makeWebpWithExif(tiff: Uint8Array): Uint8Array {
  // RIFF header (12 bytes): 'RIFF', file size, 'WEBP'
  // EXIF chunk: 'EXIF', 4 bytes LE length, tiff data, (pad byte if odd)
  const exifChunkSize = tiff.length;
  const pad = exifChunkSize & 1;
  const totalRiff = 4 + 8 + exifChunkSize + pad;
  const out = new Uint8Array(12 + 8 + exifChunkSize + pad);
  const dv = new DataView(out.buffer);
  // 'RIFF'
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  dv.setUint32(4, totalRiff, true);
  // 'WEBP'
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  // 'EXIF'
  out.set([0x45, 0x58, 0x49, 0x46], 12);
  dv.setUint32(16, exifChunkSize, true);
  out.set(tiff, 20);
  return out;
}

describe('stripGpsJpeg', () => {
  it('removes the location but keeps the file layout', async () => {
    const src = jpegWithGps();
    expect((await readExif(new File([src as BlobPart], 'a.jpg'))).gps?.[0]).toBeCloseTo(52.5167, 3);
    const out = stripGpsJpeg(src);
    expect(out.length).toBe(src.length);
    expect((await readExif(new File([out as BlobPart], 'a.jpg'))).gps).toBeUndefined();
    // The coordinates themselves are gone, not just unreferenced (TIFF starts at byte 12).
    expect(out.slice(12 + 68, 12 + 116).every((x) => x === 0)).toBe(true);
    // Image data after the Exif block is untouched.
    expect([...out.slice(-5)]).toEqual([...src.slice(-5)]);
    // The original buffer is not modified.
    expect((await readExif(new File([src as BlobPart], 'a.jpg'))).gps).toBeDefined();
  });

  it('leaves JPEGs without Exif unchanged', () => {
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9]);
    expect([...stripGpsJpeg(plain)]).toEqual([...plain]);
  });
});

describe('readExif comprehensive metadata', () => {
  it('extracts camera, lens, exposure, artist, copyright, and tags from JPEG', async () => {
    const tiff = buildMetadataTiff();
    const exif = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
    const len = exif.length + 2;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...exif, 0xff, 0xd9]);
    const res = await readExif(new File([jpeg as BlobPart], 'photo.jpg'));

    expect(res.make).toBe('Sony');
    expect(res.model).toBe('Alpha 7');
    expect(res.camera).toBe('Sony Alpha 7');
    expect(res.software).toBe('AIOMM');
    expect(res.artist).toBe('Martin');
    expect(res.creator).toBe('Martin');
    expect(res.copyright).toBe('(C) 2026');
    expect(res.lensModel).toBe('FE 50mm F1.8');
    expect(res.lens).toBe('FE 50mm F1.8');
    expect(res.iso).toBe(400);
    expect(res.fNumber).toBe(2.8);
    expect(res.exposureTime).toBe('1/125 s');
    expect(res.focalLength).toBe(50);
    expect(res.flash).toBe(16);
    expect(res.tags).toBeDefined();
    expect(res.tags?.camera).toBe('Sony Alpha 7');
    expect(res.tags?.lensModel).toBe('FE 50mm F1.8');
    expect(res.tags?.iso).toBe(400);
  });

  it('extracts EXIF metadata from PNG eXIf chunk', async () => {
    const tiff = buildMetadataTiff();
    const png = makePngWithExif(tiff);
    const res = await readExif(new File([png as BlobPart], 'photo.png'));

    expect(res.make).toBe('Sony');
    expect(res.model).toBe('Alpha 7');
    expect(res.lensModel).toBe('FE 50mm F1.8');
    expect(res.software).toBe('AIOMM');
    expect(res.artist).toBe('Martin');
    expect(res.iso).toBe(400);
    expect(res.fNumber).toBe(2.8);
    expect(res.exposureTime).toBe('1/125 s');
  });

  it('extracts EXIF metadata from WebP EXIF chunk', async () => {
    const tiff = buildMetadataTiff();
    const webp = makeWebpWithExif(tiff);
    const res = await readExif(new File([webp as BlobPart], 'photo.webp'));

    expect(res.make).toBe('Sony');
    expect(res.model).toBe('Alpha 7');
    expect(res.lensModel).toBe('FE 50mm F1.8');
    expect(res.software).toBe('AIOMM');
    expect(res.artist).toBe('Martin');
    expect(res.iso).toBe(400);
    expect(res.fNumber).toBe(2.8);
    expect(res.exposureTime).toBe('1/125 s');
  });
});
