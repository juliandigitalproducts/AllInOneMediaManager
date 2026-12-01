// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Minimal EXIF reader (JPEG/TIFF APP1, PNG eXIf, WebP EXIF): capture date, camera, GPS, orientation, full metadata. */
export interface Exif {
  takenAt?: number;
  camera?: string;
  make?: string;
  model?: string;
  lensModel?: string;
  lens?: string;
  software?: string;
  artist?: string;
  creator?: string;
  copyright?: string;
  iso?: number;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: string;
  flash?: number;
  gps?: [number, number];
  orientation: number;
  tags?: Record<string, any>;
}

export async function readExif(file: File): Promise<Exif> {
  const out: Exif = { orientation: 1 };
  const sliceSize = Math.min(file.size, 512 * 1024);
  const buf = new DataView(await file.slice(0, sliceSize).arrayBuffer());
  if (buf.byteLength < 4) return out;

  // 1. JPEG (0xff, 0xd8)
  if (buf.getUint16(0) === 0xffd8) {
    let off = 2;
    while (off + 4 < buf.byteLength) {
      const marker = buf.getUint16(off);
      const len = buf.getUint16(off + 2);
      if (marker === 0xffe1 && off + 10 <= buf.byteLength && buf.getUint32(off + 4) === 0x45786966) {
        parseTiff(buf, off + 10, out);
        break;
      }
      if (marker === 0xffda) break;
      off += 2 + len;
    }
    return out;
  }

  // 2. PNG (0x89, 'P', 'N', 'G')
  if (buf.byteLength >= 8 && buf.getUint32(0) === 0x89504e47 && buf.getUint32(4) === 0x0d0a1a0a) {
    let off = 8;
    while (off + 8 <= buf.byteLength) {
      const chunkLen = buf.getUint32(off);
      const chunkType = String.fromCharCode(
        buf.getUint8(off + 4),
        buf.getUint8(off + 5),
        buf.getUint8(off + 6),
        buf.getUint8(off + 7),
      );
      const dataOff = off + 8;
      if (chunkType === 'eXIf') {
        if (dataOff + Math.min(chunkLen, 8) <= buf.byteLength) {
          let tiffBase = dataOff;
          if (chunkLen >= 6 && buf.getUint32(dataOff) === 0x45786966 && buf.getUint16(dataOff + 4) === 0x0000) {
            tiffBase = dataOff + 6;
          }
          parseTiff(buf, tiffBase, out);
        }
        break;
      }
      if (chunkType === 'IEND') break;
      const nextOff = off + 12 + chunkLen;
      if (nextOff > buf.byteLength || nextOff <= off) break;
      off = nextOff;
    }
    return out;
  }

  // 3. WebP (RIFF .... WEBP)
  if (buf.byteLength >= 12 && buf.getUint32(0) === 0x52494646 && buf.getUint32(8) === 0x57454250) {
    let off = 12;
    while (off + 8 <= buf.byteLength) {
      const chunkType = String.fromCharCode(
        buf.getUint8(off),
        buf.getUint8(off + 1),
        buf.getUint8(off + 2),
        buf.getUint8(off + 3),
      );
      const chunkSize = buf.getUint32(off + 4, true);
      const dataOff = off + 8;
      if (chunkType === 'EXIF') {
        if (dataOff + Math.min(chunkSize, 8) <= buf.byteLength) {
          let tiffBase = dataOff;
          if (chunkSize >= 6 && buf.getUint32(dataOff) === 0x45786966 && buf.getUint16(dataOff + 4) === 0x0000) {
            tiffBase = dataOff + 6;
          }
          parseTiff(buf, tiffBase, out);
        }
        break;
      }
      const paddedSize = chunkSize + (chunkSize & 1);
      const nextOff = off + 8 + paddedSize;
      if (nextOff > buf.byteLength || nextOff <= off) break;
      off = nextOff;
    }
    return out;
  }

  // 4. Raw TIFF ('II*' or 'MM*')
  if (buf.byteLength >= 8) {
    const magic = buf.getUint16(0);
    if (magic === 0x4949 || magic === 0x4d4d) {
      parseTiff(buf, 0, out);
      return out;
    }
  }

  return out;
}

function parseTiff(v: DataView, base: number, out: Exif) {
  if (base + 8 > v.byteLength) return;
  const magic = v.getUint16(base);
  if (magic !== 0x4949 && magic !== 0x4d4d) return;
  const le = magic === 0x4949;
  if (v.getUint16(base + 2, le) !== 0x002a) return;

  const u16 = (o: number) => (base + o + 2 <= v.byteLength ? v.getUint16(base + o, le) : 0);
  const u32 = (o: number) => (base + o + 4 <= v.byteLength ? v.getUint32(base + o, le) : 0);

  const str = (o: number, n: number) => {
    let s = '';
    for (let i = 0; i < n; i++) {
      if (base + o + i >= v.byteLength) break;
      const c = v.getUint8(base + o + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };

  const rat = (o: number) => {
    const num = u32(o);
    const den = u32(o + 4) || 1;
    return num / den;
  };

  const readIfd = (o: number, target: Record<number, { type: number; count: number; valOff: number }>) => {
    if (o <= 0 || base + o + 2 > v.byteLength) return;
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      if (base + e + 12 > v.byteLength) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      const typeSize = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] ?? 1;
      const size = typeSize * count;
      const valOff = size > 4 ? u32(e + 8) : e + 8;
      target[tag] = { type, count, valOff };
    }
  };

  try {
    const ifd0: Record<number, { type: number; count: number; valOff: number }> = {};
    readIfd(u32(4), ifd0);

    const exifSub: Record<number, { type: number; count: number; valOff: number }> = {};
    if (ifd0[0x8769]) {
      readIfd(u32(ifd0[0x8769].valOff), exifSub);
    }

    const allTags: Record<string, any> = {};

    // 1. Date / capture time
    const dateTag = exifSub[0x9003] ?? exifSub[0x9004] ?? ifd0[0x0132];
    if (dateTag) {
      const s = str(dateTag.valOff, dateTag.count);
      allTags.dateTime = s;
      const m = s.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
      if (m) {
        out.takenAt = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
        allTags.takenAt = out.takenAt;
      }
    }

    // 2. Camera: Make & Model
    if (ifd0[0x010f]) {
      out.make = str(ifd0[0x010f].valOff, ifd0[0x010f].count) || undefined;
      if (out.make) allTags.make = out.make;
    }
    if (ifd0[0x0110]) {
      out.model = str(ifd0[0x0110].valOff, ifd0[0x0110].count) || undefined;
      if (out.model) allTags.model = out.model;
    }
    const make = out.make ?? '';
    const model = out.model ?? '';
    out.camera = model.startsWith(make) ? model : [make, model].filter(Boolean).join(' ') || undefined;
    if (out.camera) allTags.camera = out.camera;

    // 3. Orientation
    const orientTag = ifd0[0x0112] ?? exifSub[0x0112];
    if (orientTag) {
      out.orientation = u16(orientTag.valOff) || 1;
      allTags.orientation = out.orientation;
    }

    // 4. LensModel (0xa434 in Exif IFD, fallback 0xa433)
    const lensTag = exifSub[0xa434] ?? ifd0[0xa434] ?? exifSub[0xa433];
    if (lensTag) {
      const l = str(lensTag.valOff, lensTag.count);
      if (l) {
        out.lensModel = l;
        out.lens = l;
        allTags.lensModel = l;
      }
    }

    // 5. Software (0x0131 in IFD0)
    if (ifd0[0x0131]) {
      out.software = str(ifd0[0x0131].valOff, ifd0[0x0131].count) || undefined;
      if (out.software) allTags.software = out.software;
    }

    // 6. Artist (0x013b in IFD0)
    if (ifd0[0x013b]) {
      const art = str(ifd0[0x013b].valOff, ifd0[0x013b].count) || undefined;
      if (art) {
        out.artist = art;
        out.creator = art;
        allTags.artist = art;
      }
    }

    // 7. Copyright (0x8298 in IFD0)
    if (ifd0[0x8298]) {
      out.copyright = str(ifd0[0x8298].valOff, ifd0[0x8298].count) || undefined;
      if (out.copyright) allTags.copyright = out.copyright;
    }

    // 8. ISO (0x8827 in Exif IFD)
    const isoTag = exifSub[0x8827];
    if (isoTag) {
      out.iso = (isoTag.type === 4 ? u32(isoTag.valOff) : u16(isoTag.valOff)) || undefined;
      if (out.iso) allTags.iso = out.iso;
    }

    // 9. FNumber (0x829d in Exif IFD)
    const fnTag = exifSub[0x829d];
    if (fnTag) {
      const fn = rat(fnTag.valOff);
      if (fn > 0) {
        out.fNumber = Math.round(fn * 100) / 100;
        allTags.fNumber = out.fNumber;
      }
    }

    // 10. ExposureTime (0x829a in Exif IFD)
    const expTag = exifSub[0x829a];
    if (expTag) {
      const num = u32(expTag.valOff);
      const den = u32(expTag.valOff + 4) || 1;
      if (num && den) {
        out.exposureTime = num === 1 ? `1/${den} s` : `${(num / den).toFixed(2)} s`;
        allTags.exposureTime = out.exposureTime;
      }
    }

    // 11. FocalLength (0x920a in Exif IFD)
    const flTag = exifSub[0x920a];
    if (flTag) {
      const fl = rat(flTag.valOff);
      if (fl > 0) {
        out.focalLength = Math.round(fl * 10) / 10;
        allTags.focalLength = out.focalLength;
      }
    }

    // 12. Flash (0x9209 in Exif IFD)
    const flashTag = exifSub[0x9209];
    if (flashTag) {
      out.flash = u16(flashTag.valOff);
      allTags.flash = out.flash;
    }

    // 13. GPS (0x8825 in IFD0)
    if (ifd0[0x8825]) {
      const gpsSub: Record<number, { type: number; count: number; valOff: number }> = {};
      readIfd(u32(ifd0[0x8825].valOff), gpsSub);
      if (gpsSub[2] && gpsSub[4]) {
        const dms = (o: number) => rat(o) + rat(o + 8) / 60 + rat(o + 16) / 3600;
        let lat = dms(gpsSub[2].valOff);
        let lon = dms(gpsSub[4].valOff);
        if (gpsSub[1] && str(gpsSub[1].valOff, 2) === 'S') lat = -lat;
        if (gpsSub[3] && str(gpsSub[3].valOff, 2) === 'W') lon = -lon;
        if (Math.abs(lat) > 1e-6 || Math.abs(lon) > 1e-6) {
          out.gps = [lat, lon];
          allTags.gps = out.gps;
        }
      }
    }

    out.tags = allTags;
  } catch {
    /* malformed EXIF – ignore */
  }
}

/** Same filename date patterns as the desktop app. */
export function dateFromFilename(name: string): number | undefined {
  const re = /((?:19|20)\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[\sT_-]*(?:um|at|à|a las|às)?[\sT_-]*(\d{2})[-_.:h]?(\d{2})[-_.:m]?(\d{2}))?/g;
  for (const m of name.matchAll(re)) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const ts = Date.UTC(y, mo - 1, d, m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0) / 1000;
    if (ts < Date.now() / 1000 + 86400) return ts;
  }
  return undefined;
}

export function sniff(b: Uint8Array): string | undefined {
  const s = (sig: number[], o = 0) => sig.every((x, i) => b[o + i] === x);
  const ascii = (o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));
  if (s([0xff, 0xd8, 0xff])) return 'jpg';
  if (s([0x89, 0x50, 0x4e, 0x47])) return 'png';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF') return { WEBP: 'webp', 'AVI ': 'avi', WAVE: 'wav' }[ascii(8, 4)];
  if (s([0x1a, 0x45, 0xdf, 0xa3])) return 'mkv';
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4);
    if (/^(heic|heix|mif1|msf1)$/.test(brand)) return 'heic';
    if (/^avi[fs]$/.test(brand)) return 'avif';
    if (brand === 'qt  ') return 'mov';
    return 'mp4';
  }
  if (ascii(0, 2) === 'BM') return 'bmp';
  return undefined;
}

/**
 * Removes only the GPS data from a JPEG: the GPS IFD inside the Exif block is
 * zeroed in place (entries and their values), so all other offsets stay valid.
 */
export function stripGpsJpeg(src: Uint8Array): Uint8Array {
  const b = src.slice();
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) break;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 10)) === 'Exif\0\0') {
      const t = i + 10;
      const dv = new DataView(b.buffer, b.byteOffset);
      const le = b[t] === 0x49;
      const u16 = (o: number) => dv.getUint16(t + o, le);
      const u32 = (o: number) => dv.getUint32(t + o, le);
      const inside = (o: number, n: number) => o >= 0 && t + o + n <= i + 2 + len;
      const ifd0 = u32(4);
      if (!inside(ifd0, 2)) return b;
      for (let k = 0; k < u16(ifd0); k++) {
        const e = ifd0 + 2 + k * 12;
        if (!inside(e, 12) || u16(e) !== 0x8825) continue;
        const gps = u32(e + 8);
        if (!inside(gps, 2)) return b;
        const n = u16(gps);
        const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
        for (let g = 0; g < n; g++) {
          const ge = gps + 2 + g * 12;
          if (!inside(ge, 12)) break;
          const size = (SIZE[u16(ge + 2)] ?? 1) * u32(ge + 4);
          if (size > 4 && inside(u32(ge + 8), size)) b.fill(0, t + u32(ge + 8), t + u32(ge + 8) + size);
          b.fill(0, t + ge, t + ge + 12);
        }
        dv.setUint16(t + gps, 0, le);
      }
      return b;
    }
    i += 2 + len;
  }
  return b;
}
