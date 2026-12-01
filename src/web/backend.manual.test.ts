// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatch, sizeVsKeeperPct } from './backend';
import { db, type WebFace, type WebMedia } from './store';

// No IndexedDB / localStorage in Node: the in-memory database is enough.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.mock('./files', async (orig) => ({ ...(await orig<typeof import('./files')>()), restoreRoots: () => Promise.resolve() }));
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), loadDb: () => Promise.resolve(), saveDb: () => {} }));

// The browser version mirrors the Rust core: what the user set by hand wins over automatic detection.
const media = (id: number, extra: Partial<WebMedia> = {}): WebMedia => ({ id, path: `/p/${id}.jpg`, kind: 'image', ext: 'jpg', size: 1, mtime: 1, tags: [], ...extra }) as WebMedia;
const desc = (v: number) => Array.from({ length: 128 }, (_, i) => (i === 0 ? v : 0));
const face = (id: number, mediaId: number, v: number, x: number, personId: number | null = null): WebFace => ({ id, mediaId, t: 0, x, y: 0.1, w: 0.2, h: 0.2, score: 0.9, descriptor: desc(v), personId }) as WebFace;
const opts = (keepNamed: boolean) => ({ options: { threshold: 0.5, minFaces: 1, minScore: 0, keepNamed } });

beforeEach(() => {
  db.media = {};
  db.faces = [];
  db.persons = [];
  db.nextId = 100;
});

describe('categories set by hand (web)', () => {
  it('are marked manual, clearing hands them back', async () => {
    db.media[1] = media(1, { category: 'Natur' });
    await dispatch('media_set_category', { ids: [1], category: ' Familie ' });
    expect([db.media[1].category, db.media[1].categoryManual]).toEqual(['Familie', true]);
    await dispatch('media_set_category', { ids: [1], category: null });
    expect([db.media[1].category, db.media[1].categoryManual]).toEqual([undefined, false]);
  });
});

describe('faces assigned by hand (web)', () => {
  it('survive re-clustering (with and without "keep named") and re-analysis', async () => {
    db.media[1] = media(1);
    db.faces = [face(1, 1, 0, 0.1), face(2, 1, 0.02, 0.5), face(3, 1, 1, 0.8)];
    await dispatch('persons_cluster', opts(false));
    const auto = db.faces.find((f) => f.id === 1)!.personId;
    expect(db.faces.find((f) => f.id === 2)!.personId).toBe(auto); // clustered together
    const mia = (await dispatch('face_assign', { faceIds: [2], personId: null, newName: ' Mia ' })) as number;
    expect(db.persons.find((p) => p.id === mia)?.name).toBe('Mia');
    for (const keep of [false, true]) {
      await dispatch('persons_cluster', opts(keep));
      expect(db.faces.find((f) => f.id === 2)!.personId).toBe(mia);
      expect(db.faces.find((f) => f.id === 3)!.personId).not.toBe(mia); // a different face is not pulled in
    }
    // Re-analysis: new face rows, the one at the same spot inherits the manual person.
    await dispatch('faces_store', { mediaId: 1, faces: [0.1, 0.51, 0.8].map((x, i) => ({ t: 0, x, y: 0.1, w: 0.2, h: 0.2, score: 0.9, descriptor: desc([0, 0.02, 1][i]) })) });
    const again = db.faces.find((f) => f.x === 0.51)!;
    expect([again.personId, again.manual]).toEqual([mia, true]);
  });

  it('a face taken out of a person by hand stays unassigned; an unknown person is refused', async () => {
    db.media[1] = media(1);
    db.faces = [face(1, 1, 0, 0.1), face(2, 1, 0.01, 0.5)];
    await dispatch('persons_cluster', opts(false));
    await dispatch('face_assign', { faceIds: [2], personId: null });
    await dispatch('persons_cluster', opts(false));
    expect(db.faces.find((f) => f.id === 2)!.personId).toBeNull();
    await expect(dispatch('face_assign', { faceIds: [2], personId: 9999 })).rejects.toThrow();
  });
});

describe('duplicates: size relative to the keeper (web)', () => {
  it('a seventh of the keeper is about −86 %, not −600 %', () => {
    expect(sizeVsKeeperPct(700, 100)).toBeCloseTo(-85.71, 2);
    expect(sizeVsKeeperPct(1000, 2000)).toBe(100);
    expect(sizeVsKeeperPct(0, 10)).toBe(0);
  });
});

describe('rename preset "date before the name" (web)', () => {
  it('does not put the date in front twice (emulator report A8)', async () => {
    const at = Date.UTC(2021, 2, 5, 12, 34, 56) / 1000;
    db.media[1] = media(1, { path: '/p/2021-03-05_123456_0001.jpg', takenAt: at });
    db.media[2] = media(2, { path: '/p/IMG_1.jpg', takenAt: at });
    const plan = (await dispatch('rename_preview', { options: { ids: [1, 2], pattern: '{date}_{name}', start: 1, pad: 4, unknown: '?', order: 'name' } })) as { dst: string }[];
    expect(plan.map((p) => p.dst).sort()).toEqual(['/p/2021-03-05_123456_0001.jpg', '/p/2021-03-05_IMG_1.jpg']);
  });
});
