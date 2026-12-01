// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Web build backend: implements every command the UI invokes, in the browser.
 * It mirrors the Rust core (src-tauri/src) – same options, same result shapes.
 * Media never leaves the device; only AI/lookup requests you allow are sent.
 */
import { db, loadDb, now, resetDb, saveDb, type WebFace, type WebMedia } from './store';
import * as fs from './files';
import { planRenames } from './renamePlan';
import { frameSignature, hamming, b64ToBytes, rgbToGray, laplacianVariance, THUMB, type FrameSig } from './hash';
import { dateFromFilename, readExif, sniff, stripGpsJpeg } from './exif';
import * as ai from './ai';
import { emit } from './shims/event';
import { embedMp4Cover } from '../lib/services/mp4Cover';
import { decodeBitmap } from '../lib/services/imageDecode';

const IMAGE = ['jpg', 'jpeg', 'jpe', 'png', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff'];
const VIDEO = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', '3gp', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts'];
const kindOf = (ext: string) => (IMAGE.includes(ext) ? 'image' : VIDEO.includes(ext) ? 'video' : undefined);
const extOf = (p: string) => (p.match(/\.([^./]+)$/)?.[1] ?? '').toLowerCase();
const nameOf = (p: string) => p.split('/').pop() ?? p;
const stemOf = (p: string) => nameOf(p).replace(/\.[^.]*$/, '');
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/'));

let settings: any = {};
ai.bindSettings(() => settings);
const perms = () => settings.permissions ?? {};
const need = (flag: string) => {
  if (!perms()[flag]) throw new Error(`Permission denied: ${flag}`);
};

const cancelled = new Set<string>();
const progress = (job: string, phase: string, done: number, total: number, message = '') => emit('job-progress', { job, phase, done, total, message });
const tick = () => new Promise((r) => setTimeout(r, 0));

function toItem(m: WebMedia) {
  const { sig, vsig, facesScanned: _f, ...rest } = m;
  const pids = db.faces.filter((f) => f.mediaId === m.id).map((f) => f.personId).filter((p) => p != null);
  const persons = Array.from(new Set(pids.map((id) => db.persons.find((p) => p.id === id)?.name || `Person #${id}`))) as string[];
  return { ...rest, categoryManual: !!m.categoryManual, hasSig: !!(sig || vsig), persons };
}

/** Size relative to the keeper in percent (−50 = half as big); `sizeDelta` divides by the smaller file and is only for
 * the tolerance check. Same as `size_vs_keeper_pct` in src-tauri/src/tools/duplicates.rs. */
export function sizeVsKeeperPct(keeper: number, other: number): number {
  return keeper > 0 ? ((other - keeper) / keeper) * 100 : 0;
}

function under(roots: string[]): WebMedia[] {
  const all = Object.values(db.media);
  if (!roots.length) return all;
  return all.filter((m) => roots.some((r) => m.path === r || m.path.startsWith(r.endsWith('/') ? r : r + '/')));
}

// ------------------------------------------------------------------ scanning

/**
 * Dates are stored as "wall clock seen as UTC", like EXIF (which has no time zone): 21:10 on the camera is
 * 21:10 in every file name. File times are real instants, so they are moved into the same convention.
 */
const wallClock = (epochSec: number) => epochSec - new Date(epochSec * 1000).getTimezoneOffset() * 60;

/** EXIF only (date, camera, place) – for tools that need no pixels. */
async function readMeta(file: File, m: WebMedia) {
  const ex = await readExif(file);
  m.takenAt = ex.takenAt ?? dateFromFilename(nameOf(m.path));
  m.camera = ex.camera;
  m.make = ex.make;
  m.model = ex.model;
  if (ex.gps) [m.gpsLat, m.gpsLon] = ex.gps;
}

async function analyseImage(file: File, m: WebMedia) {
  const ex = await readExif(file);
  m.takenAt = ex.takenAt ?? dateFromFilename(nameOf(m.path));
  m.camera = ex.camera;
  m.make = ex.make;
  m.model = ex.model;
  m.lensModel = ex.lensModel ?? ex.lens;
  m.lens = ex.lensModel ?? ex.lens;
  m.software = ex.software;
  m.artist = ex.artist ?? ex.creator;
  m.creator = ex.artist ?? ex.creator;
  m.copyright = ex.copyright;
  m.iso = ex.iso;
  m.focalLength = ex.focalLength;
  m.fNumber = ex.fNumber;
  m.exposureTime = ex.exposureTime;
  m.flash = ex.flash;
  m.meta = ex.tags;
  if (ex.gps) [m.gpsLat, m.gpsLon] = ex.gps;
  const bmp = await decodeBitmap(file, { imageOrientation: 'from-image' } as any);
  m.width = bmp.width;
  m.height = bmp.height;
  const s = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s));
  const h = Math.max(1, Math.round(bmp.height * s));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  const gray = rgbToGray(ctx.getImageData(0, 0, w, h).data, 4);
  m.sharpness = laplacianVariance(gray, w, h);
  m.luma = gray.reduce((a, b) => a + b, 0) / gray.length;
  const t = new OffscreenCanvas(THUMB, THUMB);
  const tctx = t.getContext('2d', { willReadFrequently: true })!;
  tctx.imageSmoothingQuality = 'high';
  tctx.drawImage(c, 0, 0, THUMB, THUMB);
  const rgba = tctx.getImageData(0, 0, THUMB, THUMB).data;
  const rgb = new Uint8Array(THUMB * THUMB * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) (rgb[j] = rgba[i]), (rgb[j + 1] = rgba[i + 1]), (rgb[j + 2] = rgba[i + 2]);
  m.sig = frameSignature(rgb, 0, true);
  bmp.close();
}

async function scan(job: string, o: any) {
  const res = { found: 0, indexed: 0, unchanged: 0, pending: [] as any[], errors: [] as [string, string][], ids: [] as number[] };
  const byPath = new Map(Object.values(db.media).map((m) => [m.path, m]));
  const minSize = o.minSize ?? 0;
  const maxSize = o.maxSize ?? 0;
  const exclude: string[] = (o.exclude ?? []).filter((x: string) => x.trim()).map((x: string) => x.toLowerCase());
  progress(job, 'walk', 0, 0);
  const todo: { m: WebMedia; file: File }[] = [];
  for (const src of o.sources ?? []) {
    for await (const { path, file } of fs.walk(src, o.recursive ?? true, o.includeHidden ?? false)) {
      if (cancelled.has(job)) throw new Error('Cancelled');
      const ext = extOf(path);
      const kind = kindOf(ext);
      if (!kind || !(o.kinds ?? ['image', 'video']).includes(kind)) continue;
      if (file.size < minSize || (maxSize && file.size > maxSize)) continue;
      if (exclude.some((x) => path.toLowerCase().includes(x))) continue;
      res.found++;
      const mtime = Math.floor(file.lastModified / 1000);
      let m = byPath.get(path);
      if (m && m.size === file.size && m.mtime === mtime && (m.sig || m.vsig || !o.signatures)) {
        res.ids.push(m.id);
        res.unchanged++;
        continue;
      }
      if (!m) {
        m = { id: db.nextId++, path, kind, ext, size: file.size, mtime, tags: [] };
        db.media[m.id] = m;
      } else Object.assign(m, { size: file.size, mtime, sig: undefined, vsig: undefined, facesScanned: false, decodeError: undefined });
      res.ids.push(m.id);
      todo.push({ m, file });
    }
  }
  for (const [k, { m, file }] of todo.entries()) {
    if (cancelled.has(job)) break;
    if (k % 4 === 0) (progress(job, 'analyze', k, todo.length, m.path), await tick());
    m.qhash = `${file.size}-${file.lastModified}`;
    if (!o.signatures) {
      // No pixels, but the date, camera and place still come from EXIF (renaming, sorting by date …).
      if (m.kind === 'image') await readMeta(file, m).catch(() => (m.takenAt ??= dateFromFilename(nameOf(m.path))));
      else m.takenAt ??= dateFromFilename(nameOf(m.path)) ?? wallClock(m.mtime);
      continue;
    }
    if (m.kind === 'video') {
      m.takenAt ??= dateFromFilename(nameOf(m.path)) ?? wallClock(m.mtime);
      res.pending.push({ id: m.id, path: m.path, kind: 'video', frames: o.videoFrames ?? 12 });
      continue;
    }
    try {
      await analyseImage(file, m);
      res.indexed++;
    } catch (e) {
      m.decodeError = String((e as Error).message ?? e);
      res.errors.push([m.path, m.decodeError]);
    }
  }
  saveDb();
  progress(job, 'done', todo.length, todo.length);
  return res;
}

// ------------------------------------------------------------------ duplicates (port of tools/duplicates.rs)

function imageDistance(a: FrameSig, b: FrameSig, o: any) {
  const ph = () => (o.rotationInvariant && a.ph_t?.length ? Math.min(...a.ph_t.map((t) => hamming(t, b.ph))) : hamming(a.ph, b.ph));
  switch (o.algorithm) {
    case 'phash16':
      return hamming(a.ph16, b.ph16) / 4;
    case 'dhash':
      return hamming(a.dh, b.dh);
    case 'ahash':
      return hamming(a.ah, b.ah);
    case 'combined':
      return (ph() + hamming(a.dh, b.dh)) / 2;
    default:
      return ph();
  }
}

const sizeDelta = (a: number, b: number) => (Math.max(a, b) - Math.min(a, b)) / Math.max(1, Math.min(a, b)) * 100;
const aspect = (m: WebMedia) => (m.width && m.height ? Math.max(m.width, m.height) / Math.min(m.width, m.height) : undefined);

function videoMatch(a: any, b: any, o: any, maxD: number): [number, number] {
  const usable = (v: any) => {
    const all: FrameSig[] = v.frames;
    const kept = o.ignoreFlatFrames ? all.filter((f) => f.flat >= o.flatThreshold) : all;
    return (kept.length * 3 >= all.length ? kept : all).map((f) => f.ph);
  };
  const fa = usable(a);
  const fb = usable(b);
  if (!fa.length || !fb.length) return [0, 64];
  let d: number[];
  if (o.alignment === 'aligned' && fa.length === fb.length) d = fa.map((x, i) => hamming(x, fb[i]));
  else {
    const one = (p: string[], q: string[]) => p.map((x) => Math.min(...q.map((y) => hamming(x, y))));
    d = [...one(fa, fb), ...one(fb, fa)];
  }
  const ratio = d.filter((x) => x <= maxD).length / d.length;
  d.sort((x, y) => x - y);
  return [ratio, d[d.length >> 1]];
}

function keepCmp(a: WebMedia, b: WebMedia, o: any): number {
  const pref = (m: WebMedia) => (o.preferredFolders ?? []).some((f: string) => f && m.path.startsWith(f));
  for (const rule of o.keepRules ?? []) {
    const c =
      rule === 'preferred' ? +pref(b) - +pref(a)
      : rule === 'resolution' ? (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)
      : rule === 'size' ? b.size - a.size
      : rule === 'smallest' ? a.size - b.size
      : rule === 'bitrate' ? b.size / Math.max(0.1, b.duration ?? 1) - a.size / Math.max(0.1, a.duration ?? 1)
      : rule === 'sharpness' ? (b.sharpness ?? 0) - (a.sharpness ?? 0)
      : rule === 'oldest' ? (a.takenAt ?? wallClock(a.mtime)) - (b.takenAt ?? wallClock(b.mtime))
      : rule === 'newest' ? (b.takenAt ?? wallClock(b.mtime)) - (a.takenAt ?? wallClock(a.mtime))
      : rule === 'metadata' ? +!!b.takenAt + +!!b.camera + +!!b.gpsLat - (+!!a.takenAt + +!!a.camera + +!!a.gpsLat)
      : rule === 'shortpath' ? a.path.length - b.path.length
      : 0;
    if (c) return c;
  }
  return a.path.localeCompare(b.path);
}

async function duplicates(job: string, o: any) {
  const c = under(o.roots ?? []).filter((m) => (m.kind === 'image' && o.images) || (m.kind === 'video' && o.videos));
  const missing = c.filter((m) => !m.sig && !m.vsig).length;
  const n = c.length;
  const parent = c.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const pairDist = new Map<string, number>();
  const exact = new Set<string>();
  const key = (i: number, j: number) => `${Math.min(i, j)}:${Math.max(i, j)}`;
  // exact: same size + same content hash (SHA-256 of the file)
  const bySize = new Map<number, number[]>();
  c.forEach((m, i) => bySize.set(m.size, [...(bySize.get(m.size) ?? []), i]));
  for (const group of bySize.values()) {
    if (group.length < 2) continue;
    const hashes = new Map<string, number>();
    for (const i of group) {
      const f = fs.fileFor(c[i].path);
      if (!f) continue;
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16)).join('');
      if (hashes.has(h)) {
        const j = hashes.get(h)!;
        parent[find(i)] = find(j);
        exact.add(key(i, j));
        pairDist.set(key(i, j), 0);
      } else hashes.set(h, i);
    }
  }
  const rejected = new Set((o.rejected ?? []).map(([a, b]: number[]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
  const uncertain: { a: number; b: number; d: number }[] = [];
  if (!o.exactOnly) {
    for (let i = 0; i < n; i++) {
      if (i % 50 === 0) (progress(job, 'compare', i, n), await tick());
      if (cancelled.has(job)) throw new Error('Cancelled');
      for (let j = i + 1; j < n; j++) {
        const a = c[i];
        const b = c[j];
        if (exact.has(key(i, j)) || rejected.has(`${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`)) continue;
        if (a.sig && b.sig) {
          const d = imageDistance(a.sig, b.sig, o);
          if (d > o.imageMaxDistance + o.aiBand) continue;
          const xa = aspect(a);
          const xb = aspect(b);
          if (o.aspectTolerance > 0 && xa && xb && Math.abs(xa - xb) / Math.max(xa, xb) > o.aspectTolerance) continue;
          if (o.colorTolerance > 0 && Math.hypot(...a.sig.rgb.map((v: number, k: number) => v - b.sig.rgb[k])) > o.colorTolerance) continue;
          if (o.sizeTolerancePct > 0 && sizeDelta(a.size, b.size) > o.sizeTolerancePct) continue;
          if (d <= o.imageMaxDistance) (parent[find(i)] = find(j)), pairDist.set(key(i, j), d);
          else uncertain.push({ a: i, b: j, d });
        } else if (a.vsig && b.vsig) {
          if (a.duration && b.duration && Math.abs(a.duration - b.duration) > Math.max(o.durationToleranceS, (o.durationTolerancePct / 100) * Math.max(a.duration, b.duration))) continue;
          if (o.videoSizeTolerancePct > 0 && sizeDelta(a.size, b.size) > o.videoSizeTolerancePct) continue;
          const [ratio, med] = videoMatch(a.vsig, b.vsig, o, o.videoMaxDistance);
          if (ratio >= o.videoMinMatch) (parent[find(i)] = find(j)), pairDist.set(key(i, j), med);
          else if (o.aiBand > 0) {
            const [r2, m2] = videoMatch(a.vsig, b.vsig, o, o.videoMaxDistance + o.aiBand);
            if (r2 >= o.videoMinMatch) uncertain.push({ a: i, b: j, d: m2 });
          }
        }
      }
    }
  }
  const idx = new Map(c.map((m, i) => [m.id, i]));
  const aiNodes = new Set<number>();
  for (const [x, y] of o.confirmed ?? []) {
    const i = idx.get(x);
    const j = idx.get(y);
    if (i == null || j == null) continue;
    parent[find(i)] = find(j);
    aiNodes.add(i).add(j);
  }
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) buckets.set(find(i), [...(buckets.get(find(i)) ?? []), i]);
  const groups = [...buckets.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      g.sort((x, y) => keepCmp(c[x], c[y], o));
      const keeper = g[0];
      const items = g.map((k) => ({
        media: toItem(c[k]),
        keep: k === keeper,
        distance: k === keeper ? 0 : pairDist.get(key(keeper, k)) ?? (c[keeper].sig && c[k].sig ? imageDistance(c[keeper].sig, c[k].sig, o) : -1),
        sizeDeltaPct: sizeVsKeeperPct(c[keeper].size, c[k].size),
      }));
      return {
        kind: c[keeper].kind,
        exact: g.slice(1).every((k) => exact.has(key(keeper, k))),
        aiConfirmed: g.some((k) => aiNodes.has(k)),
        items,
        reclaimable: items.filter((i) => !i.keep).reduce((a, i) => a + i.media.size, 0),
      };
    })
    .sort((a, b) => b.reclaimable - a.reclaimable);
  const confirmedSet = new Set((o.confirmed ?? []).map(([x, y]: number[]) => `${Math.min(x, y)}:${Math.max(x, y)}`));
  return {
    groups,
    uncertain: uncertain
      .filter((u) => !confirmedSet.has(`${Math.min(c[u.a].id, c[u.b].id)}:${Math.max(c[u.a].id, c[u.b].id)}`))
      .sort((x, y) => x.d - y.d)
      .map((u) => ({ a: toItem(c[u.a]), b: toItem(c[u.b]), distance: u.d })),
    compared: n,
    missingSignatures: missing,
    reclaimable: groups.reduce((a, g) => a + g.reclaimable, 0),
  };
}

// ------------------------------------------------------------------ file operations

async function filesApply(actions: { op: string; src: string; dst?: string }[]) {
  // Permissions are checked before the first file, so the app can ask for them instead of failing file by file.
  if (actions.some((a) => a.op === 'trash')) need('deleteFiles');
  if (actions.some((a) => a.op === 'move' || a.op === 'rename')) need('modifyFiles');
  const batch = crypto.randomUUID();
  const res = { batch, ok: 0, failed: [] as [string, string][] };
  // A renames to B while B renames to C (numbering, swapped names …): move every such file to a temporary name
  // first, so no target is still occupied and nothing gets a " (2)" suffix the preview did not show.
  const from = new Map<string, string>();
  const sources = new Set(actions.filter((a) => a.op === 'move' || a.op === 'rename').map((a) => a.src));
  if (actions.some((a) => (a.op === 'move' || a.op === 'rename') && a.dst !== a.src && sources.has(a.dst!))) {
    for (const a of actions) {
      if ((a.op !== 'move' && a.op !== 'rename') || a.dst === a.src) continue;
      try {
        const tmp = `${dirOf(a.src)}/.aiomm-tmp-${crypto.randomUUID().slice(0, 8)}-${nameOf(a.src)}`;
        from.set(a.src, await fs.moveFile(a.src, tmp));
      } catch (e) {
        res.failed.push([a.src, String((e as Error).message ?? e)]);
      }
    }
    // M11: like the desktop version – if staging failed, every already staged file goes back to its name and
    // nothing else happens (files used to stay hidden as .aiomm-tmp-…).
    if (res.failed.length > 0) {
      for (const [orig, tmp] of from) {
        try {
          await fs.moveFile(tmp, orig);
        } catch (e) {
          res.failed.push([orig, `could not restore from ${tmp}: ${String((e as Error).message ?? e)}`]);
        }
      }
      saveDb();
      return res;
    }
  }
  for (const a of actions) {
    if (res.failed.some(([f]) => f === a.src)) continue;
    try {
      let dst: string | null = null;
      if (a.op === 'trash') {
        need('deleteFiles');
        if (fs.isLoose(a.src)) {
          await fs.removeFile(a.src);
          for (const m of Object.values(db.media)) if (m.path === a.src) delete db.media[m.id];
          dst = null;
        } else {
          dst = await fs.moveFile(a.src, fs.trashPath(a.src));
          for (const m of Object.values(db.media)) if (m.path === a.src) delete db.media[m.id];
        }
      } else if (a.op === 'move' || a.op === 'rename') {
        need('modifyFiles');
        dst = a.dst === a.src ? a.src : await fs.moveFile(from.get(a.src) ?? a.src, a.dst!);
        for (const m of Object.values(db.media)) if (m.path === a.src) m.path = dst;
      } else if (a.op === 'copy') {
        dst = await fs.writeFile(a.dst!, fs.fileFor(a.src)!);
      }
      db.journal.push({ id: db.journal.length + 1, batch, ts: now(), op: a.op, src: a.src, dst, undone: false });
      res.ok++;
    } catch (e) {
      res.failed.push([a.src, String((e as Error).message ?? e)]);
      // A staged file whose move failed is put back under its original name.
      const staged = from.get(a.src);
      if (staged) {
        try {
          await fs.moveFile(staged, a.src);
        } catch {
          /* reported above */
        }
      }
    }
  }
  saveDb();
  return res;
}

async function undo(batch: string) {
  const res = { batch, ok: 0, failed: [] as [string, string][] };
  for (const j of db.journal.filter((x) => x.batch === batch && !x.undone).reverse()) {
    try {
      if (j.op === 'copy' && j.dst) await fs.removeFile(j.dst);
      else if (j.dst) await fs.moveFile(j.dst, j.src);
      for (const m of Object.values(db.media)) if (m.path === j.dst) m.path = j.src;
      j.undone = true;
      res.ok++;
    } catch (e) {
      res.failed.push([j.src, String((e as Error).message ?? e)]);
    }
  }
  saveDb();
  return res;
}

// ------------------------------------------------------------------ persons (port of tools/persons.rs)

const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));

function cluster(o: any) {
  // Like the desktop app: faces assigned by hand stay where they are and keep their person alive.
  const unnamed = new Set(db.persons.filter((p) => !p.name).map((p) => p.id));
  for (const f of db.faces) if (!f.manual && f.personId != null && (!o.keepNamed || unnamed.has(f.personId))) f.personId = null;
  const used = new Set(db.faces.map((f) => f.personId).filter((p) => p != null));
  db.persons = db.persons.filter((p) => used.has(p.id));
  const seeds: { pid: number; c: number[]; n: number }[] = [];
  for (const p of db.persons) {
    const fs_ = db.faces.filter((f) => f.personId === p.id);
    if (!fs_.length) continue;
    const c = fs_[0].descriptor.map((_, k) => fs_.reduce((s, f) => s + f.descriptor[k], 0) / fs_.length);
    seeds.push({ pid: p.id, c, n: fs_.length });
  }
  const cent = seeds.map((s) => ({ c: [...s.c], n: s.n, pid: s.pid as number | null, members: [] as number[] }));
  for (const f of db.faces.filter((f) => f.personId == null && !f.manual && f.score >= o.minScore).sort((a, b) => b.score - a.score)) {
    let best = -1;
    let bd = Infinity;
    cent.forEach((c, i) => {
      const d = dist(c.c, f.descriptor);
      if (d < bd) (bd = d), (best = i);
    });
    if (best >= 0 && bd < o.threshold) {
      const c = cent[best];
      c.c = c.c.map((v, k) => (v * c.n + f.descriptor[k]) / (c.n + 1));
      c.n++;
      c.members.push(f.id);
    } else cent.push({ c: [...f.descriptor], n: 1, pid: null, members: [f.id] });
  }
  let created = 0;
  for (const c of cent) {
    if (c.pid == null) {
      if (c.members.length < Math.max(1, o.minFaces)) continue;
      c.pid = db.nextId++;
      db.persons.push({ id: c.pid, name: null, source: 'auto', created: now() });
      created++;
    }
    for (const fid of c.members) {
      const f = db.faces.find((x) => x.id === fid);
      if (f) f.personId = c.pid;
    }
  }
  saveDb();
  return created;
}

function personsList(samples: number, roots: string[]) {
  const allowed = roots.length ? new Set(under(roots).map((m) => m.id)) : null;
  return db.persons
    .map((p) => {
      const faces = db.faces.filter((f) => f.personId === p.id && (!allowed || allowed.has(f.mediaId))).sort((a, b) => b.score - a.score);
      return {
        id: p.id,
        name: p.name,
        source: p.source,
        faces: faces.length,
        media: new Set(faces.map((f) => f.mediaId)).size,
        samples: faces.slice(0, Math.max(1, samples)).map((f) => ({ faceId: f.id, mediaId: f.mediaId, path: db.media[f.mediaId]?.path ?? '', kind: db.media[f.mediaId]?.kind ?? 'image', t: f.t, x: f.x, y: f.y, w: f.w, h: f.h })),
      };
    })
    .filter((p) => p.faces > 0)
    .sort((a, b) => +!a.name - +!b.name || b.faces - a.faces);
}

// ------------------------------------------------------------------ intro (port of tools/intro.rs)

function longestRun(a: [string, boolean][], b: [string, boolean][], maxD: number): [number, number, number] {
  let best: [number, number, number] = [0, 0, 0];
  for (let off = -(b.length - 1); off < a.length; off++) {
    let run = 0;
    let start = 0;
    let informative = 0;
    for (let i = Math.max(0, off); i < a.length && i - off < b.length; i++) {
      const fa = a[i];
      const fb = b[i - off];
      const m = fa[1] || fb[1] ? fa[1] && fb[1] && run > 0 : hamming(fa[0], fb[0]) <= maxD;
      if (m) {
        if (!run) (start = i), (informative = 0);
        run++;
        if (!fa[1]) informative++;
        if (informative >= 2 && run > best[2]) best = [start, start - off, run];
      } else run = 0;
    }
  }
  return best;
}

function introDetect(o: any) {
  const tls = o.ids.map((id: number) => {
    const raw = db.cache[`intro:${id}:${o.window}:${o.interval}`];
    const tl = raw ? (JSON.parse(raw) as [string, number, number][]) : null;
    return { m: db.media[id], tl: tl?.map(([h, luma, flat]) => [h, flat < 4, luma] as [string, boolean, number]) };
  });
  return tls.map(({ m, tl }: any, i: number) => {
    const base = { id: m.id, path: m.path, duration: m.duration, start: 0, end: 0, confidence: 0, support: 0, found: false };
    if (!tl) return base;
    if (o.mode === 'single') {
      for (let k = Math.ceil(o.minIntro / o.interval); k < Math.min(tl.length, Math.ceil(o.maxIntro / o.interval)); k++) {
        if (tl[k][2] <= o.blackLuma && tl[k][1]) {
          let e = k;
          while (e < tl.length && tl[e][2] <= o.blackLuma && tl[e][1]) e++;
          return { ...base, end: e * o.interval, confidence: 0.5, found: true };
        }
      }
      return base;
    }
    const runs: [number, number][] = [];
    tls.forEach((other: any, j: number) => {
      if (i === j || !other.tl) return;
      const [sa, , len] = longestRun(tl, other.tl, o.maxDistance);
      const secs = len * o.interval;
      if (secs >= o.minIntro && secs <= o.maxIntro) runs.push([sa * o.interval, (sa + len) * o.interval]);
    });
    const others = Math.max(1, tls.filter((x: any) => x.tl).length - 1);
    let best: [number, number, number] | null = null;
    for (const [, e] of runs) {
      const mem = runs.filter((r) => Math.abs(r[1] - e) <= 2 * o.interval);
      const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
      const cand: [number, number, number] = [mem.length, med(mem.map((r) => r[0])), med(mem.map((r) => r[1]))];
      if (!best || cand[0] > best[0]) best = cand;
    }
    if (best && best[0] / others >= o.minSupport) return { ...base, start: best[1] <= o.interval * 2 ? 0 : best[1], end: best[2], confidence: best[0] / others, support: best[0], found: true };
    return base;
  });
}

// ------------------------------------------------------------------ library helpers (port of tools/library.rs)

const sanitize = (s: string) => (s.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+|\.+$/g, '') || '_').slice(0, 120);

function personNames(id: number) {
  const counts = new Map<number, number>();
  for (const f of db.faces) if (f.mediaId === id && f.personId != null) counts.set(f.personId, (counts.get(f.personId) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([pid]) => db.persons.find((p) => p.id === pid)?.name).filter(Boolean) as string[];
}

/** `{date}` comes before `{name}` in the pattern (e.g. the preset "Date before the name"). */
function dateBeforeName(tpl: string) {
  const d = tpl.indexOf('{date}');
  const n = tpl.indexOf('{name}');
  return d >= 0 && n > d;
}

/** A name that already starts with the date being put in front loses that date (emulator report A8). */
function withoutDatePrefix(stem: string, date: string) {
  if (!stem.startsWith(date)) return stem;
  const rest = stem.slice(date.length);
  const trimmed = rest.replace(/^[_\- ]+/, '');
  return rest !== trimmed && trimmed ? trimmed : stem;
}

function render(tpl: string, m: WebMedia, unknown: string, counter: number, pad: number) {
  const d = new Date((m.takenAt ?? wallClock(m.mtime)) * 1000);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const persons = personNames(m.id);
  const or = (v?: string) => (v && v.trim() ? v : unknown);
  const map: Record<string, () => string> = {
    year: () => String(d.getUTCFullYear()),
    month: () => p2(d.getUTCMonth() + 1),
    day: () => p2(d.getUTCDate()),
    date: () => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`,
    time: () => `${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`,
    category: () => or(m.category),
    place: () => or(m.place?.split(',')[0]?.trim()),
    country: () => or(m.place?.split(',').pop()?.trim()),
    camera: () => or(m.camera),
    person: () => or(persons[0]),
    persons: () => or(persons.join(', ')),
    kind: () => m.kind,
    ext: () => m.ext,
    name: () => (dateBeforeName(tpl) ? withoutDatePrefix(stemOf(m.path), map.date()) : stemOf(m.path)),
    folder: () => nameOf(dirOf(m.path)),
    w: () => String(m.width ?? 0),
    h: () => String(m.height ?? 0),
    orientation: () => ((m.width ?? 0) > (m.height ?? 0) ? 'landscape' : (m.width ?? 0) < (m.height ?? 0) ? 'portrait' : 'square'),
    counter: () => String(counter).padStart(pad, '0'),
  };
  return tpl.replace(/\{(\w+)\}/g, (all, k) => (map[k] ? sanitize(map[k]()) : all));
}

function stripJpeg(b: Uint8Array, keepIcc: boolean): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i + 4 <= b.length) {
    const marker = b[i + 1];
    if (marker === 0xda) return new Uint8Array([...out, ...b.subarray(i)]);
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i, i + 2 + len);
    const head = String.fromCharCode(...seg.subarray(4, 15));
    const drop = (marker >= 0xe1 && marker <= 0xef && !(marker === 0xe2 && head.startsWith('ICC_PROFILE') && keepIcc)) || marker === 0xfe;
    if (!drop) out.push(...seg);
    i += 2 + len;
  }
  throw new Error('JPEG without image data');
}

/** Re-encodes a damaged image in the browser (decoders show what is still readable). */
async function reencodeImage(file: Blob, png: boolean): Promise<Blob> {
  // createImageBitmap rejects truncated files; an <img> element still shows the readable part.
  const src: ImageBitmap | HTMLImageElement = await createImageBitmap(file).catch(async () => {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await new Promise<void>((r) => {
        img.onload = img.onerror = () => r();
        if (img.complete) r();
      });
      if (!img.naturalWidth) throw new Error('The image could not be decoded at all');
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
  const c = document.createElement('canvas');
  c.width = 'naturalWidth' in src ? src.naturalWidth : src.width;
  c.height = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const x = c.getContext('2d')!;
  if (!png) (x.fillStyle = '#fff'), x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0);
  if ('close' in src) src.close();
  return new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('encoding failed'))), png ? 'image/png' : 'image/jpeg', 0.95));
}

/** Writes next to the source when the folder is writable, otherwise offers a download. */
async function writeOrDownload(path: string, blob: Blob): Promise<string> {
  try {
    return await fs.writeFile(path, blob);
  } catch {
    await fs.download(nameOf(path), blob);
    return nameOf(path);
  }
}

function stripPng(b: Uint8Array, keepIcc: boolean): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = new DataView(b.buffer, b.byteOffset + i, 4).getUint32(0);
    const kind = String.fromCharCode(...b.subarray(i + 4, i + 8));
    const end = i + 12 + len;
    if (!['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(kind) && !(kind === 'iCCP' && !keepIcc)) parts.push(b.subarray(i, end));
    i = end;
    if (kind === 'IEND') break;
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
}

// ------------------------------------------------------------------ AI tasks (port of ai/mod.rs)

async function describe(id: number, images: ai.Img[], o: any) {
  const m = db.media[id];
  const usage = ai.newUsage();
  const keys = ['"c":caption (max 12 words)', `"t":[up to ${Math.min(20, Math.max(1, o.maxTags))} short lowercase tags]`];
  if (o.ocr) keys.push('"o":clearly readable text in the image, else ""');
  if (o.people) keys.push('"p":number of people visible');
  if (o.landmarks) keys.push('"l":well-known landmark or place if certain, else ""');
  keys.push('"q":your confidence 0..1');
  let best: any = null;
  let lastErr: unknown;
  for (const p of ai.route('vision')) {
    try {
      const local = ai.checkReach(p.baseUrl) !== 'internet';
      let user = `Language for c,t: ${ai.langName(o.lang)}. Keys: {${keys.join(', ')}}.`;
      if (m.kind === 'video') user += ` The image is a grid of ${Math.max(1, o.frames)} frames from one video, in time order.`;
      if (o.includeFilename && (local || perms().sendFilenames)) user += ` Context: file "${nameOf(m.path)}"`;
      const r = await ai.chat(p, { system: 'You label personal photos and videos for an offline organizer. Answer with one compact JSON object, no prose.', user, images, json: true, maxTokens: 300, purpose: 'describe', vision: true });
      ai.addUsage(usage, r);
      const v = ai.extractJson(r.text);
      const d = { caption: String(v.c ?? '').trim(), tags: (v.t ?? []).map((x: any) => String(x).trim().toLowerCase()).filter(Boolean), ocr: String(v.o ?? ''), people: +v.p || 0, landmark: String(v.l ?? ''), confidence: Math.min(1, Math.max(0, v.q ?? 0.5)) };
      if (!best || d.confidence >= best.confidence) best = d;
      if (best.confidence >= (settings.ai?.double?.escalateBelow ?? 0.6)) break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!best) throw lastErr ?? new Error('No AI result');
  Object.assign(m, { caption: best.caption, tags: best.tags, ocr: best.ocr });
  if (!m.place && best.landmark) m.place = best.landmark;
  saveDb();
  return { ...best, usage, escalated: false };
}

function itemLine(m: WebMedia, allowNames: boolean) {
  const parts: string[] = [];
  if (m.caption) parts.push(m.caption);
  if (m.tags.length) parts.push(m.tags.slice(0, 8).join(','));
  if (m.ocr) parts.push('text:' + m.ocr.slice(0, 60));
  if (!parts.length && allowNames) parts.push(`${nameOf(dirOf(m.path))}/${stemOf(m.path)}`);
  return parts.length ? `${m.kind === 'video' ? 'v' : 'i'}|${parts.join('|')}` : null;
}

const NOT_NAMES = new Set(['leute', 'freunde', 'zusammen', 'alle', 'welt', 'everyone', 'guys', 'world', 'here', 'hier', 'heute', 'today', 'sorry', 'mama', 'papa', 'gut', 'good', 'okay', 'ok']);
function namesHeuristic(segs: { start: number; end: number; text: string }[]) {
  const re = /(?:(?:ich bin|ich heiße|ich heisse|mein name ist|das ist|hier ist|my name is|i am|i'm|this is|me llamo|soy|je m'appelle|je suis|meu nome é|eu sou)\s+)(\p{Lu}[\p{Ll}'-]+(?:\s\p{Lu}[\p{Ll}'-]+)?)|(?:我叫|我是)(\p{Script=Han}{2,4})|(?:اسمي|أنا)\s+(\p{Script=Arabic}{2,})/giu;
  const out: { name: string; t: number }[] = [];
  for (const s of segs)
    for (const m of s.text.matchAll(re)) {
      const name = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (!name || !/^\p{Lu}|\p{Script=Han}|\p{Script=Arabic}/u.test(name) || NOT_NAMES.has(name.split(' ')[0].toLowerCase())) continue;
      if (!out.some((h) => h.name === name)) out.push({ name, t: (s.start + s.end) / 2 });
    }
  return out;
}

// ------------------------------------------------------------------ dispatcher

let started: Promise<void> | null = null;
function start() {
  started ??= (async () => {
    await Promise.all([loadDb(), fs.restoreRoots()]);
    settings = JSON.parse(localStorage.getItem('aiomm-settings') ?? '{}');
  })();
  return started;
}

const unsupported = (what: string) => {
  throw new Error(`${what} is not available in the web version – please use the desktop app.`);
};

export async function dispatch(cmd: string, a: any): Promise<unknown> {
  await start();
  switch (cmd) {
    case 'settings_get':
      return settings;
    case 'settings_set':
      settings = a.settings;
      localStorage.setItem('aiomm-settings', JSON.stringify(settings));
      return null;
    case 'job_cancel':
      cancelled.add(a.job);
      return null;
    case 'platform_info': {
      const ua = navigator.userAgent;
      return {
        os: 'web',
        arch: 'browser',
        mobile: /Android|iPhone|iPad/i.test(ua),
        ffmpeg: null,
        dataDir: 'IndexedDB (this browser)',
        roots: fs.listRoots(),
        aiHint: /Mac/.test(ua) ? 'apple-silicon' : /Android|iPhone|iPad/.test(ua) ? 'mobile' : 'x86_64',
        // Browsers report at most 8 GB (privacy rounding); the advisor lets the user correct it.
        memoryGb: (navigator as any).deviceMemory,
      };
    }
    case 'fs_list': {
      const exts = ((a.extensions as string[] | undefined) ?? []).map((e) => e.replace(/^\./, '').toLowerCase()).filter(Boolean);
      return (await fs.listDir(a.path))
        .map((e) => {
          const ext = extOf(e.name);
          const kind = e.isDir ? undefined : exts.length ? (exts.includes(ext) ? 'model' : undefined) : kindOf(ext);
          return { ...e, kind };
        })
        .filter((e) => e.isDir || e.kind);
    }
    case 'fs_parent':
      return a.path.split('/').length > 2 ? dirOf(a.path) : null;
    case 'scan_sources':
      try {
        return await scan(a.job, a.options);
      } finally {
        cancelled.delete(a.job);
      }
    case 'media_submit_frames': {
      const m = db.media[a.id];
      if (!m) return null;
      if (a.error) return void ((m.decodeError = a.error), saveDb());
      const sigs = a.frames.map((f: any) => frameSignature(b64ToBytes(f.rgb), f.t, m.kind === 'image'));
      if (m.kind === 'image') Object.assign(m, { sig: sigs[0], width: a.width ?? m.width, height: a.height ?? m.height, luma: sigs[0]?.luma });
      else Object.assign(m, { vsig: { dur: a.duration ?? 0, frames: sigs }, duration: a.duration, width: a.width ?? m.width, height: a.height ?? m.height });
      saveDb();
      return null;
    }
    case 'media_list': {
      const q = a.q ?? {};
      let items = q.ids?.length ? q.ids.map((id: number) => db.media[id]).filter(Boolean) : under(q.roots ?? []).sort((x, y) => (y.takenAt ?? wallClock(y.mtime)) - (x.takenAt ?? wallClock(x.mtime)));
      if (q.kind) items = items.filter((m: WebMedia) => m.kind === q.kind);
      if (q.category) items = items.filter((m: WebMedia) => m.category === q.category);
      if (q.person != null) {
        const ids = new Set(db.faces.filter((f) => f.personId === q.person).map((f) => f.mediaId));
        items = items.filter((m: WebMedia) => ids.has(m.id));
      }
      if (q.text?.trim()) {
        const words = q.text.toLowerCase().split(/\s+/).filter(Boolean);
        items = items.filter((m: WebMedia) => {
          const pids = db.faces.filter((f) => f.mediaId === m.id).map((f) => f.personId).filter((p) => p != null);
          const personNames = pids.map((id) => db.persons.find((p) => p.id === id)?.name).filter(Boolean);
          const hay = [m.path, m.caption, m.tags.join(' '), m.ocr, m.category, m.place, ...personNames].join(' ').toLowerCase();
          return words.every((w: string) => hay.includes(w));
        });
      }
      return items.slice(q.offset ?? 0, (q.offset ?? 0) + (q.limit || 1e9)).map(toItem);
    }
    case 'media_prune':
      return 0;
    case 'index_clear':
      resetDb(!a.includeAiCache, !a.includeLog);
      return null;
    case 'files_apply':
      return filesApply(a.actions);
    case 'journal_batches': {
      const by = new Map<string, any>();
      for (const j of db.journal) {
        const b = by.get(j.batch) ?? { batch: j.batch, ts: j.ts, count: 0, ops: new Set(), undoable: true };
        b.count++;
        b.ops.add(j.op);
        b.ts = Math.max(b.ts, j.ts);
        if (j.undone) b.undoable = false;
        by.set(j.batch, b);
      }
      return [...by.values()].map((b) => ({ ...b, ops: [...b.ops].join(',') })).sort((x, y) => y.ts - x.ts).slice(0, 50);
    }
    case 'journal_undo':
      return undo(a.batch);
    case 'duplicates_find':
      try {
        return await duplicates(a.job, a.options);
      } finally {
        cancelled.delete(a.job);
      }
    case 'faces_store': {
      // A face assigned by hand keeps its person when the file is analysed again (same frame, boxes overlap).
      const manual = db.faces.filter((f) => f.mediaId === a.mediaId && f.manual);
      const iou = (p: WebFace, q: any) => {
        const ix = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        const iy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
        return ix <= 0 || iy <= 0 ? 0 : (ix * iy) / (p.w * p.h + q.w * q.h - ix * iy);
      };
      db.faces = db.faces.filter((f) => f.mediaId !== a.mediaId);
      for (const f of a.faces) {
        const k = manual.findIndex((m) => Math.abs(m.t - f.t) < 0.05 && iou(m, f) > 0.5);
        const keep = k >= 0 ? manual.splice(k, 1)[0] : null;
        db.faces.push({ id: db.nextId++, mediaId: a.mediaId, ...f, personId: keep?.personId ?? null, manual: !!keep });
      }
      if (db.media[a.mediaId]) db.media[a.mediaId].facesScanned = true;
      saveDb();
      return a.faces.length;
    }
    case 'faces_done':
      return a.ids.filter((id: number) => db.media[id]?.facesScanned);
    case 'persons_cluster':
      return cluster(a.options);
    case 'persons_list':
      return personsList(a.samples, a.roots ?? []);
    case 'person_rename': {
      const p = db.persons.find((x) => x.id === a.id);
      if (p) (p.name = a.name?.trim() || null), (p.source = 'manual');
      saveDb();
      return null;
    }
    case 'person_merge':
      for (const s of a.sources.filter((s: number) => s !== a.target)) {
        db.faces.forEach((f) => f.personId === s && (f.personId = a.target));
        db.persons = db.persons.filter((p) => p.id !== s);
      }
      saveDb();
      return null;
    case 'face_assign': {
      const name = String(a.newName ?? '').trim();
      let pid: number | null = a.personId ?? null;
      if (name) db.persons.push({ id: (pid = db.nextId++), name, source: 'manual', created: now() });
      else if (pid != null && !db.persons.some((p) => p.id === pid)) throw new Error('person not found');
      for (const f of db.faces) if (a.faceIds.includes(f.id)) (f.personId = pid), (f.manual = true);
      const used = new Set(db.faces.map((f) => f.personId).filter((p) => p != null));
      db.persons = db.persons.filter((p) => used.has(p.id));
      saveDb();
      return pid;
    }
    case 'persons_from_speech': {
      const faces = db.faces.filter((f) => f.mediaId === a.mediaId);
      return a.names.map((hit: any) => {
        const near = faces.filter((f) => hit.t < 0 || Math.abs(f.t - hit.t) <= a.window).map((f) => f.personId).filter((p) => p != null);
        const pool = near.length ? near : faces.map((f) => f.personId).filter((p) => p != null);
        const counts = new Map<number, number>();
        pool.forEach((p) => counts.set(p!, (counts.get(p!) ?? 0) + 1));
        const ranked = [...counts.entries()].sort((x, y) => y[1] - x[1]);
        if (!ranked.length || (ranked.length > 1 && ranked[0][1] < ranked[1][1] * 2)) return { name: hit.name, personId: null, applied: false, reason: 'ambiguous' };
        const p = db.persons.find((x) => x.id === ranked[0][0])!;
        if (p.name && !a.overwrite) return { name: hit.name, personId: p.id, applied: false, reason: 'already named' };
        p.name = hit.name;
        p.source = 'voice';
        saveDb();
        return { name: hit.name, personId: p.id, applied: true, reason: '' };
      });
    }
    case 'intro_timeline':
      return !!db.cache[`intro:${a.id}:${a.window}:${a.interval}`];
    case 'intro_submit_frames':
      db.cache[`intro:${a.id}:${a.window}:${a.interval}`] = JSON.stringify(
        a.frames.map((f: any) => {
          const s = frameSignature(b64ToBytes(f.rgb), f.t, false);
          return [s.ph, s.luma, s.flat];
        }),
      );
      saveDb();
      return null;
    case 'intro_detect':
      return introDetect(a.options);
    case 'intro_cut':
    case 'montage_render':
      return unsupported('ffmpeg rendering');
    case 'save_bytes': {
      need('modifyFiles');
      const blob = new Blob([b64ToBytes(a.b64) as BlobPart]);
      if (a.path.startsWith('/~download/') || !a.path.startsWith('/')) return void (await fs.download(nameOf(a.path), blob));
      try {
        return await fs.writeFile(a.path, blob);
      } catch {
        await fs.download(nameOf(a.path), blob);
        return nameOf(a.path);
      }
    }
    case 'maint_check': {
      const o = a.options;
      const issues: any[] = [];
      for (const m of under(o.roots)) {
        const item = toItem(m);
        const add = (kind: string, detail: string, fixes: string[]) => issues.push({ media: item, kind, detail, fixes });
        if (o.empty && m.size === 0) {
          add('empty', '0 bytes', ['trash']);
          continue;
        }
        const f = fs.fileFor(m.path);
        if (o.extension && f) {
          const real = sniff(new Uint8Array(await f.slice(0, 32).arrayBuffer()));
          const norm = (e: string) => ({ jpeg: 'jpg', jpe: 'jpg', tiff: 'tif', heif: 'heic', m4v: 'mp4', mov: 'mp4', '3gp': 'mp4' })[e] ?? e;
          if (real && norm(real) !== norm(m.ext)) add('extension', `.${m.ext} → .${real}`, ['fixExtension']);
        }
        if (o.decode && m.decodeError) add(m.kind === 'video' ? 'video' : 'decode', m.decodeError, m.kind === 'video' ? ['reencodeVideo', 'trash'] : ['reencodeImage', 'trash']);
        else if (o.decode && f && m.kind === 'image' && m.size > 0) {
          // Browsers show truncated images without complaint – check the end markers like the desktop app.
          const tail = new Uint8Array(await f.slice(Math.max(0, m.size - 64)).arrayBuffer());
          const has = (seq: number[]) => tail.some((_, k) => seq.every((v, j) => tail[k + j] === v));
          const ext = m.ext.toLowerCase();
          const missing = ['jpg', 'jpeg', 'jpe'].includes(ext) ? !has([0xff, 0xd9]) && 'JPEG end marker (FFD9) missing' : ext === 'png' ? !has([0x49, 0x45, 0x4e, 0x44]) && 'PNG end chunk (IEND) missing' : ext === 'gif' ? tail[tail.length - 1] !== 0x3b && 'GIF trailer missing' : false;
          if (missing) add('truncated', missing, ['reencodeImage']);
        }
        if (o.dates && !m.takenAt) add('noDate', '', ['setDateFromMtime']);
        if (o.gps && m.gpsLat != null) add('gps', `${m.gpsLat.toFixed(4)}, ${m.gpsLon?.toFixed(4)}`, ['stripGps']);
      }
      return issues;
    }
    case 'maint_repair': {
      need('modifyFiles');
      const o = a.options ?? { suffix: '_repaired', replaceOriginals: false };
      const out = [];
      for (const r of a.repairs) {
        const m = db.media[r.id];
        let output = '';
        try {
          if (r.action === 'fixExtension') {
            const real = sniff(new Uint8Array(await fs.fileFor(m.path)!.slice(0, 32).arrayBuffer()));
            const res = await filesApply([{ op: 'rename', src: m.path, dst: m.path.replace(/\.[^.]*$/, '.' + real) }]);
            if (res.failed.length) throw new Error(res.failed[0][1]);
          } else if (r.action === 'setDateFromMtime') m.takenAt = m.mtime;
          else if (r.action === 'trash') {
            const res = await filesApply([{ op: 'trash', src: m.path }]);
            if (res.failed.length) throw new Error(res.failed[0][1]);
          } else if (r.action === 'reencodeImage') {
            const png = m.ext === 'png';
            output = await writeOrDownload(`${dirOf(m.path)}/${stemOf(m.path)}${o.suffix}.${png ? 'png' : 'jpg'}`, await reencodeImage(fs.fileFor(m.path)!, png));
          } else if (r.action === 'remuxVideo' || r.action === 'reencodeVideo') {
            // No ffmpeg in the browser: the video is played once and recorded again (takes as long as the video).
            const { recordTrim } = await import('../lib/services/recorder');
            const { blob, ext } = await recordTrim(m.path, 0, undefined, () => cancelled.has(a.job), (d, tt) => progress(a.job, 'record', Math.round(d), Math.round(tt), m.path));
            output = await writeOrDownload(`${dirOf(m.path)}/${stemOf(m.path)}${o.suffix}.${ext}`, blob);
          } else if (r.action === 'stripGps') {
            if (!['jpg', 'jpeg', 'jpe'].includes(m.ext)) unsupported(`Removing GPS from .${m.ext}`);
            const clean = stripGpsJpeg(new Uint8Array(await fs.fileFor(m.path)!.arrayBuffer()));
            await fs.overwriteFile(m.path, new Blob([clean as BlobPart]));
            (m.gpsLat = undefined), (m.gpsLon = undefined);
          } else unsupported(r.action === 'setMtime' ? 'Changing the file date' : r.action);
          if (output && o.replaceOriginals && output.includes('/')) {
            const res = await filesApply([{ op: 'trash', src: m.path }]);
            if (res.failed.length) throw new Error(res.failed[0][1]);
          }
          out.push({ id: r.id, action: r.action, ok: true, output });
        } catch (e) {
          out.push({ id: r.id, action: r.action, ok: false, error: String((e as Error).message ?? e) });
        }
      }
      saveDb();
      return out;
    }
    case 'sort_plan': {
      const o = a.options;
      return o.ids.map((id: number, i: number) => {
        const m = db.media[id];
        const segs = o.template.split(/[\\/]/).filter((s: string) => s.trim()).map((s: string) => render(s, m, o.unknown, i + 1, 4));
        const name = o.keepName ? nameOf(m.path) : `${render('{date}_{time}_{name}', m, o.unknown, i + 1, 4)}.${m.ext}`;
        return { id, src: m.path, dst: [o.targetDir, ...segs, name].join('/') };
      });
    }
    case 'rename_preview': {
      const o = a.options;
      const items = o.ids.map((id: number) => db.media[id]).filter(Boolean);
      if (o.order === 'date') items.sort((x: WebMedia, y: WebMedia) => (x.takenAt ?? wallClock(x.mtime)) - (y.takenAt ?? wallClock(y.mtime)));
      if (o.order === 'name') items.sort((x: WebMedia, y: WebMedia) => x.path.localeCompare(y.path));
      const stems = items.map((m: WebMedia, i: number) => render(o.pattern, m, o.unknown, o.start + i, Math.min(8, Math.max(1, o.pad))));
      // Names of other indexed files (the browser sees no others) block a target.
      return planRenames(items, stems, new Set(Object.values(db.media).map((m) => m.path)));
    }
    case 'quality_find': {
      const o = a.options;
      return under(o.roots)
        .filter((m) => m.kind === 'image')
        .map((m) => {
          const reasons = [];
          if (m.sharpness != null && m.sharpness < o.sharpnessMax) reasons.push('blurry');
          if (m.luma != null && m.luma < o.darkMax) reasons.push('dark');
          if (m.luma != null && m.luma > o.brightMin) reasons.push('bright');
          if (o.minPixels > 0 && (m.width ?? Infinity) * (m.height ?? 1) < o.minPixels) reasons.push('small');
          return { media: toItem(m), reasons };
        })
        .filter((h) => h.reasons.length)
        .sort((x, y) => (x.media.sharpness ?? 0) - (y.media.sharpness ?? 0));
    }
    case 'privacy_strip': {
      need('modifyFiles');
      const o = a.options;
      const out = [];
      for (const id of o.ids) {
        const m = db.media[id];
        try {
          const bytes = new Uint8Array(await fs.fileFor(m.path)!.arrayBuffer());
          const isJpeg = ['jpg', 'jpeg', 'jpe'].includes(m.ext);
          if (o.gpsOnly && !isJpeg) unsupported(`Removing only GPS from .${m.ext}`);
          const clean = o.gpsOnly ? stripGpsJpeg(bytes) : m.ext === 'png' ? stripPng(bytes, o.keepIcc) : ['jpg', 'jpeg', 'jpe'].includes(m.ext) ? stripJpeg(bytes, o.keepIcc) : unsupported(`.${m.ext}`);
          const target = o.asCopy ? `${dirOf(m.path)}/${stemOf(m.path)}_clean.${m.ext}` : m.path;
          const written = o.asCopy ? await fs.writeFile(target, new Blob([clean as BlobPart])) : await fs.overwriteFile(m.path, new Blob([clean as BlobPart]));
          if (!o.asCopy) (m.gpsLat = undefined), (m.gpsLon = undefined);
          out.push({ id, ok: true, output: written, savedBytes: bytes.length - (clean as Uint8Array).length });
        } catch (e) {
          out.push({ id, ok: false, output: '', savedBytes: 0, error: String((e as Error).message ?? e) });
        }
      }
      saveDb();
      return out;
    }
    case 'xmp_write': {
      need('modifyFiles');
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      for (const id of a.ids) {
        const m = db.media[id];
        const kw = [...m.tags, ...personNames(id), ...(m.category ? [m.category] : [])].map((k) => `<rdf:li>${esc(k)}</rdf:li>`).join('');
        const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(m.caption ?? '')}</rdf:li></rdf:Alt></dc:description><dc:subject><rdf:Bag>${kw}</rdf:Bag></dc:subject></rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>\n`;
        await fs.writeFile(`${dirOf(m.path)}/${stemOf(m.path)}.xmp`, xmp);
      }
      return a.ids.length;
    }
    case 'storage_stats': {
      const items = under(a.roots ?? []);
      const add = (o: any, k: string, s: number) => ((o[k] ??= [0, 0]), o[k][0]++, (o[k][1] += s));
      const s: any = { totalFiles: items.length, totalBytes: 0, byKind: {}, byExt: {}, byYear: {}, byCategory: {}, largest: [], withoutDate: 0, withGps: 0, analysed: 0 };
      for (const m of items) {
        s.totalBytes += m.size;
        add(s.byKind, m.kind, m.size);
        add(s.byExt, m.ext, m.size);
        add(s.byYear, m.takenAt ? String(new Date(m.takenAt * 1000).getUTCFullYear()) : '?', m.size);
        if (m.category) s.byCategory[m.category] = (s.byCategory[m.category] ?? 0) + 1;
        s.withoutDate += m.takenAt ? 0 : 1;
        s.withGps += m.gpsLat != null ? 1 : 0;
        s.analysed += m.caption ? 1 : 0;
      }
      s.largest = [...items].sort((x, y) => y.size - x.size).slice(0, 30).map(toItem);
      return s;
    }
    case 'library_overview': {
      const all = Object.values(db.media);
      const categories: Record<string, number> = {};
      for (const m of all) if (m.category) categories[m.category] = (categories[m.category] ?? 0) + 1;
      return { media: all.length, images: all.filter((m) => m.kind === 'image').length, videos: all.filter((m) => m.kind === 'video').length, persons: db.persons.length, analysed: all.filter((m) => m.caption).length, categories };
    }
    case 'ai_describe':
      return describe(a.id, a.images, a.options);
    case 'ai_verify_pair': {
      const usage = ai.newUsage();
      let last: any = null;
      for (const p of ai.route('verify')) {
        const what = a.kind === 'video' ? 'two frame grids from two videos (left/right)' : 'two images side by side (left/right)';
        const r = await ai.chat(p, {
          system: 'You compare media for a duplicate finder. Answer with compact JSON only.',
          user: `The picture shows ${what}. Are they the same shot/content (re-encoded, resized, cropped slightly or recompressed counts as same; a different moment or angle is NOT the same)? Return {"s":true|false,"q":confidence 0..1,"r":"max 8 words"}.`,
          images: [a.image],
          json: true,
          maxTokens: 60,
          purpose: 'verify-duplicate',
          vision: true,
        });
        ai.addUsage(usage, r);
        const v = ai.extractJson(r.text);
        last = { same: !!v.s, confidence: v.q ?? 0.5, reason: String(v.r ?? '') };
        if (last.confidence >= (settings.ai?.double?.escalateBelow ?? 0.6)) break;
      }
      return { ...last, usage };
    }
    case 'ai_taxonomy': {
      const o = a.options;
      const p = ai.route('reason')[0];
      const allow = ai.checkReach(p.baseUrl) !== 'internet' || perms().sendFilenames;
      let lines = [...new Set(o.ids.map((id: number) => db.media[id] && itemLine(db.media[id], allow)).filter(Boolean) as string[])].sort();
      const sample = Math.min(400, Math.max(10, o.sample));
      if (lines.length > sample) lines = Array.from({ length: sample }, (_, i) => lines[Math.floor((i * lines.length) / sample)]);
      if (!lines.length) throw new Error('Analyse media first (no descriptions available)');
      const r = await ai.chat(p, {
        system: 'You design folder categories for a personal media library. Answer with compact JSON only.',
        user: `Propose exactly ${Math.min(80, Math.max(2, o.count))} mutually exclusive, practical categories in ${ai.langName(o.lang)} covering these items (i=image, v=video).${o.hint ? ` User wish: ${o.hint}.` : ''} Return {"c":[names]}.\n${lines.join('\n')}`,
        json: true,
        maxTokens: 40 + o.count * 12,
        purpose: 'taxonomy',
      });
      const usage = ai.newUsage();
      ai.addUsage(usage, r);
      const v = ai.extractJson(r.text);
      return { categories: (v.c ?? v ?? []).map((x: any) => String(x).trim()).filter(Boolean), usage };
    }
    case 'ai_categorize': {
      const o = a.options;
      const p = ai.route('reason')[0];
      const allow = ai.checkReach(p.baseUrl) !== 'internet' || perms().sendFilenames;
      const usage = ai.newUsage();
      const assigned: Record<number, string> = {};
      const skipped: number[] = [];
      const todo = o.ids
        .map((id: number) => db.media[id])
        .filter((m: WebMedia) => m && !m.categoryManual && (o.overwrite || !m.category))
        .map((m: WebMedia) => [m, itemLine(m, allow)] as const)
        .filter(([m, l]: readonly [WebMedia, string | null]) => (l ? true : (skipped.push(m.id), false)));
      const cats = o.categories.map((c: string, i: number) => `${i}=${c}`).join('; ');
      const batch = Math.min(120, Math.max(5, o.batch));
      for (let s = 0; s < todo.length; s += batch) {
        if (cancelled.has(a.job)) break;
        progress(a.job, 'categorize', s, todo.length);
        const chunk = todo.slice(s, s + batch);
        const r = await ai.chat(p, {
          system: 'You sort media into given categories. Answer with compact JSON only.',
          user: `Categories: ${cats}${o.allowOther ? '; -1=none fits' : ''}. For each line (index|type|description) pick the best category number. Return {"a":[category number per line, in order]}.\n${chunk.map(([, l]: any, k: number) => `${k}|${l}`).join('\n')}`,
          json: true,
          maxTokens: 20 + chunk.length * 4,
          purpose: 'categorize',
        });
        ai.addUsage(usage, r);
        const v = ai.extractJson(r.text);
        const arr = v.a ?? v ?? [];
        chunk.forEach(([m]: any, k: number) => {
          const idx = Number(arr[k] ?? -1);
          const cat = idx >= 0 && idx < o.categories.length ? o.categories[idx] : o.allowOther ? o.otherLabel : null;
          if (cat && !m.categoryManual) (m.category = cat), (assigned[m.id] = cat);
        });
      }
      cancelled.delete(a.job);
      saveDb();
      return { assigned, skipped, usage };
    }
    case 'ai_transcribe': {
      if (!a.wavB64) throw new Error('No audio');
      const p = ai.providerById(settings.ai?.sttProvider ?? '');
      const segs = await ai.transcribe(p, b64ToBytes(a.wavB64), a.lang);
      db.media[a.id].transcript = JSON.stringify(segs);
      saveDb();
      return segs;
    }
    case 'ai_names': {
      const segs = JSON.parse(db.media[a.id]?.transcript ?? '[]');
      const hits = namesHeuristic(segs);
      if (a.useLlm && segs.length) {
        const p = ai.route('reason')[0];
        const r = await ai.chat(p, {
          system: 'You extract the names people use to introduce themselves or address someone present. Answer with compact JSON only.',
          user: `Transcript with [seconds]. Return {"n":[{"n":name,"t":seconds}]} only for names of people who are present/speaking; ignore celebrities mentioned in passing.\n${segs.map((s: any) => `[${Math.round(s.start)}] ${s.text}`).join('\n').slice(0, 6000)}`,
          json: true,
          maxTokens: 200,
          purpose: 'names-from-speech',
        });
        for (const n of ai.extractJson(r.text).n ?? []) if (n.n && !hits.some((h) => h.name.toLowerCase() === String(n.n).toLowerCase())) hits.push({ name: String(n.n), t: n.t ?? -1 });
      }
      return hits;
    }
    case 'ai_montage_plan': {
      const o = a.options;
      let items: WebMedia[] = o.ids.map((id: number) => db.media[id]).filter((m: WebMedia) => m && (m.kind === 'image' || m.kind === 'video'));
      if (!items.length) throw new Error('No media selected');
      if (o.ultraFast) {
        // Same pre-selection as the desktop: usable exposure/sharpness, one item per caption.
        const seen = new Set<string>();
        const kept = items.filter((m) => {
          const key = (m.caption ?? '').trim().toLowerCase();
          const ok = (m.kind !== 'image' || m.sharpness == null || m.sharpness >= 30) && (m.luma == null || (m.luma >= 20 && m.luma <= 245));
          return ok && (!key || (!seen.has(key) && !!seen.add(key)));
        });
        if (kept.length >= 3) items = kept;
      }
      const usage = ai.newUsage();
      const kws = o.prompt.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w: string) => w.length > 2);
      const p = o.useAi ? ai.route('reason')[0] : null;
      if (p) {
        const r = await ai.chat(p, { system: 'You turn a video wish into search keywords. Answer with compact JSON only.', user: `Wish: "${o.prompt}". Return {"k":[up to 25 lowercase keywords/synonyms in English and ${ai.langName(o.lang)}]}.`, json: true, maxTokens: 160, purpose: 'montage-keywords' });
        ai.addUsage(usage, r);
        try {
          kws.push(...(ai.extractJson(r.text).k ?? []).map((k: string) => String(k).toLowerCase()));
        } catch {
          /* keep prompt words */
        }
      }
      const score = (m: WebMedia) => {
        const hay = [m.caption, m.tags.join(' '), m.ocr, m.category, m.place, stemOf(m.path)].join(' ').toLowerCase();
        return kws.filter((k: string) => k.length > 2 && hay.includes(k)).length;
      };
      const ranked = items.map((m) => [score(m), m] as const).sort((x, y) => y[0] - x[0]);
      const hits = ranked[0]?.[0] > 0;
      const cands = ranked.filter(([s]) => !hits || s > 0).slice(0, Math.min(o.ultraFast ? 40 : 300, Math.max(5, o.maxCandidates))).map(([, m]) => m);
      const durOf = (m: WebMedia) => (m.kind === 'video' ? Math.min(m.duration ?? o.clipMaxSeconds, Math.max(1, o.clipMaxSeconds)) : Math.max(0.5, o.imageSeconds));
      let title = o.prompt;
      let chosen: any[] = [];
      if (p) {
        const lines = cands.map((m) => `${m.id}|${m.kind === 'video' ? `v${Math.round(m.duration ?? 0)}s` : 'i'}|${m.caption ?? ''}|${m.tags.slice(0, 5).join(',')}`).join('\n');
        const r = await ai.chat(p, {
          system: 'You are a video editor planning a montage from a library. Answer with compact JSON only.',
          user: `Wish: "${o.prompt}". Target length ≈${o.targetSeconds}s; images show ${o.imageSeconds}s; video clips ≤${o.clipMaxSeconds}s. Pick and order the best items (id|type+length|caption|tags). For videos give in/out seconds. Return {"title":"short title in ${ai.langName(o.lang)}","i":[[id,in,out],...]}.\n${lines}`,
          json: true,
          maxTokens: 600,
          purpose: 'montage-plan',
        });
        ai.addUsage(usage, r);
        const v = ai.extractJson(r.text);
        if (v.title) title = v.title;
        const byId = new Map(cands.map((m) => [m.id, m]));
        for (const e of v.i ?? []) {
          const m = byId.get(e[0]);
          if (!m) continue;
          const d = m.duration ?? o.clipMaxSeconds;
          const st = m.kind === 'video' ? Math.min(Math.max(0, e[1] ?? 0), Math.max(0, d - 0.5)) : 0;
          const en = m.kind === 'video' ? Math.min(Math.max(st + 0.5, e[2] ?? st + durOf(m)), d, st + o.clipMaxSeconds) : o.imageSeconds;
          chosen.push({ id: m.id, path: m.path, kind: m.kind, start: st, end: en, caption: m.caption ?? '' });
        }
      }
      if (!chosen.length) {
        let total = 0;
        for (const m of cands) {
          if (total >= o.targetSeconds) break;
          total += durOf(m);
          chosen.push({ id: m.id, path: m.path, kind: m.kind, start: 0, end: durOf(m), caption: m.caption ?? '' });
        }
      }
      if (o.chronological) chosen = chosen.sort((x, y) => (db.media[x.id].takenAt ?? db.media[x.id].mtime) - (db.media[y.id].takenAt ?? db.media[y.id].mtime));
      return { title, items: chosen, usage };
    }
    case 'ai_models':
      return ai.listModels(a.provider);
    case 'media_http':
      return ai.mediaHttp(a.req);
    case 'ollama_pull':
      return ai.ollamaPull(a.providerId, a.model, (done, total, status) => progress(a.job, 'pull', done, total, status), () => cancelled.has(a.job));
    case 'model_download':
      return unsupported('downloading extra models');
    case 'video_set_cover': {
      need('modifyFiles');
      const m = db.media[a.id];
      if (!m) throw new Error('unknown media');
      const jpeg = b64ToBytes(a.jpegB64);
      const stem = nameOf(m.path).replace(/\.[^.]+$/, '');
      const jpgName = stem + '.jpg';
      const results: string[] = [];

      if (a.embed) {
        const videoFile = fs.fileFor(m.path);
        if (videoFile) {
          try {
            const videoBytes = new Uint8Array(await videoFile.arrayBuffer());
            const embeddedBytes = embedMp4Cover(videoBytes, jpeg);
            const embeddedBlob = new Blob([embeddedBytes as BlobPart], { type: videoFile.type || 'video/mp4' });
            const suffix = a.suffix || '_cover';
            const vidName = `${stem}${suffix}.${m.ext || 'mp4'}`;
            await fs.download(vidName, embeddedBlob);
            results.push(vidName);
          } catch (e) {
            console.warn('MP4 cover embedding error, falling back to jpg download:', e);
            await fs.download(jpgName, new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
            results.push(jpgName);
          }
        } else {
          await fs.download(jpgName, new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
          results.push(jpgName);
        }
      } else {
        await fs.download(jpgName, new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
        results.push(jpgName);
      }
      return results;
    }
    case 'ai_pick_frame': {
      const p = ai.route('vision')[0];
      const hint = a.hint?.trim() ? ` Preference of the user: ${a.hint.trim()}.` : '';
      const r = await ai.chat(p, {
        system: 'You pick video thumbnails. Answer with compact JSON only.',
        user: `The grid shows ${a.count} numbered frames (1..${a.count}, left to right, top to bottom) of one video. Pick the frame that makes the best cover: sharp, well lit, clear subject, open eyes, no motion blur, no text overlays or transitions.${hint} Return {"i":number,"r":"max 10 words in ${ai.langName(a.lang)}"}.`,
        images: [a.sheet],
        json: true,
        maxTokens: 60,
        purpose: 'video-cover',
        vision: true,
      });
      const usage = ai.newUsage();
      ai.addUsage(usage, r);
      const v = ai.extractJson(r.text);
      return { index: Math.max(1, Math.min(a.count, Number(v.i) || 1)) - 1, reason: String(v.r ?? ''), usage };
    }
    case 'ai_test':
      return ai.chat(ai.providerById(a.providerId), { system: 'Reply with the single word OK.', user: 'ping', maxTokens: 5, purpose: 'connection-test', noCache: true });
    case 'ai_discover':
      if (a.lan) throw new Error('Searching the local network is not possible from a web page – enter the address of your AI server manually.');
      return ai.discover();
    case 'ai_probe':
      return ai.probe(String(a.host ?? ''), Number(a.port), String(a.kind ?? ''), a.token ? String(a.token) : undefined);
    case 'ollama_cors_test':
      return ai.testOllamaCors(a.baseUrl ? String(a.baseUrl) : undefined);
    case 'ondevice_import':
      throw new Error('Adding a MediaPipe model file is only available in the Android app');
    case 'ondevice_reference':
    case 'ondevice_share':
      throw new Error('Choosing a shared model file is available in the desktop and Android apps');
    case 'ondevice_check':
      return { ok: false, code: 'missing', name: String(a.name ?? ''), path: String(a.path ?? ''), uri: String(a.uri ?? ''), size: 0, message: 'Model file not found. Choose the file again.' };
    case 'ondevice_release_ref':
      return null;
    case 'transfer_log':
      return db.log.slice(0, a.limit);
    case 'ai_cache_clear': {
      const n = Object.keys(db.cache).length;
      db.cache = {};
      saveDb();
      return n;
    }
    case 'media_similar_groups': {
      const list = (a.ids as number[]).map((id) => db.media[id]).filter((m) => m?.kind === 'image' && m.sig?.ph);
      const parent = list.map((_, i) => i);
      const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
      const buckets = new Map<string, number[]>();
      list.forEach((m, i) => {
        for (let b = 0; b < 4; b++) {
          const k = `${b}:${String(m.sig.ph).slice(b * 4, b * 4 + 4)}`;
          buckets.set(k, [...(buckets.get(k) ?? []), i]);
        }
      });
      for (const ix of buckets.values())
        for (let x = 0; x < Math.min(ix.length, 400); x++)
          for (let y = x + 1; y < Math.min(ix.length, 400); y++) {
            const [p, q] = [list[ix[x]], list[ix[y]]];
            if (hamming(p.sig.ph, q.sig.ph) <= a.maxDistance && Math.abs((p.sig.luma ?? 0) - (q.sig.luma ?? 0)) < 24) parent[find(ix[x])] = find(ix[y]);
          }
      const groups = new Map<number, number[]>();
      list.forEach((m, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), m.id]));
      return [...groups.values()].filter((g) => g.length > 1);
    }
    case 'media_copy_description': {
      const src = db.media[a.from];
      if (!src) return 0;
      for (const id of a.to) {
        const m = db.media[id];
        if (!m) continue;
        Object.assign(m, { caption: src.caption, tags: [...src.tags], ocr: src.ocr, place: m.place || src.place });
      }
      saveDb();
      return a.to.length;
    }
    case 'media_set_category':
      for (const id of a.ids) {
        const m = db.media[id];
        if (!m) continue;
        const c = String(a.category ?? '').trim();
        // Set by hand wins over automatic categorizing; clearing hands it back.
        (m.category = c || undefined), (m.categoryManual = !!c);
      }
      saveDb();
      return null;
    case 'key_set':
      ai.setKey(a.provider, a.key.trim());
      return null;
    case 'key_status':
      return !!ai.keyFor(a.provider);
    case 'key_delete':
      ai.setKey(a.provider, '');
      return null;
    case 'geo_reverse': {
      need('network');
      need('internetLookup');
      need('sendGps');
      let updated = 0;
      let failed = 0;
      for (const id of a.ids) {
        const m = db.media[id];
        if (!m || m.gpsLat == null || m.place) continue;
        const key = `geo:${m.gpsLat.toFixed(3)},${m.gpsLon!.toFixed(3)}:${a.lang}`;
        let place = db.cache[key];
        if (!place) {
          await new Promise((r) => setTimeout(r, 1100));
          try {
            const v = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${m.gpsLat.toFixed(3)}&lon=${m.gpsLon!.toFixed(3)}&accept-language=${a.lang}`)).json();
            const ad = v.address ?? {};
            const city = ad.city ?? ad.town ?? ad.village ?? ad.municipality ?? ad.county;
            place = [city ? ad.suburb : undefined, city, ad.country].filter(Boolean).join(', ');
            if (place) db.cache[key] = place;
          } catch {
            /* lookup failed */
          }
        }
        if (place) (m.place = place), updated++;
        else failed++;
      }
      saveDb();
      return { updated, failed };
    }
    case 'wiki_lookup': {
      need('network');
      need('internetLookup');
      const lang = /^[a-z]{2,3}$/.test(a.lang) ? a.lang : 'en';
      const s = await (await fetch(`https://${lang}.wikipedia.org/w/api.php?action=opensearch&format=json&limit=1&origin=*&search=${encodeURIComponent(a.query)}`)).json();
      const title = s?.[1]?.[0];
      if (!title) return null;
      const v = await (await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`)).json();
      return { title: v.title ?? title, description: v.description ?? '', extract: String(v.extract ?? '').slice(0, 500), url: v.content_urls?.desktop?.page ?? '' };
    }
    case 'revoke_path': {
      return null;
    }
    default:
      throw new Error(`Unknown command ${cmd}`);
  }
}
