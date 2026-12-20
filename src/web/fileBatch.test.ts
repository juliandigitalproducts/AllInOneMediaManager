// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { beforeEach, expect, it, vi } from 'vitest';
import { dispatch } from './backend';
import { addDirectoryHandle, addVirtualFiles, fileFor } from './files';
import { db, type WebMedia } from './store';

vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
vi.mock('./files', async (orig) => ({ ...(await orig<typeof import('./files')>()), restoreRoots: async () => {} }));
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), loadDb: async () => {}, saveDb: () => {}, kvSet: async () => {} }));

let a: string, b: string, c: string;
beforeEach(async () => {
  const root = addVirtualFiles([new File(['first'], 'a.jpg'), new File(['second'], 'b.jpg')], 'Test');
  [a, b, c] = ['a', 'b', 'c'].map(name => root + '/' + name + '.jpg');
  db.media = { 1: { id: 1, path: a } as WebMedia, 2: { id: 2, path: b } as WebMedia };
  db.journal = [];
  await dispatch('settings_set', { settings: { permissions: { modifyFiles: true, deleteFiles: true } } });
});

const rename = (src: string, dst: string) => ({ op: 'rename', src, dst });
const apply = (actions: { op: string; src: string; dst?: string }[]) =>
  dispatch('files_apply', { actions }) as Promise<{ batch: string; ok: number; failed: [string, string][] }>;
const undo = (batch: string) => dispatch('journal_undo', { batch });
async function verify(first: string, second: string) {
  expect([db.media[1].path, db.media[2].path]).toEqual([first, second]);
  for (const [path, content] of [[first, 'first'], [second, 'second']]) {
    const bytes = await fileFor(path)!.arrayBuffer();
    expect(await crypto.subtle.digest('SHA-256', bytes)).toEqual(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content)));
  }
}

it('checks copy access before starting a mixed batch', async () => {
  await dispatch('settings_set', { settings: { permissions: { deleteFiles: true } } });
  await expect(apply([{ op: 'trash', src: a }, { op: 'copy', src: b, dst: c }])).rejects.toThrow('modifyFiles');
  await verify(a, b);
});

it.each(['chain', 'swap'])('preserves both media IDs and bytes through a %s and undo', async kind => {
  const target = kind === 'chain' ? c : a;
  const { batch } = await apply([rename(a, b), rename(b, target)]);
  await verify(b, target);
  expect(await undo(batch)).toMatchObject({ ok: 2, failed: [] });
  await verify(a, b);
  expect(await undo(batch)).toMatchObject({ ok: 0 });
});

it('restores a staged file if another source is missing', async () => {
  const result = await apply([rename(a, c), rename(c, b)]);
  expect(result.failed).toHaveLength(1);
  expect(db.journal).toHaveLength(0);
  await verify(a, b);
});

it('does not offer undo for a removal without a trash location', async () => {
  const { batch } = await apply([{ op: 'trash', src: a }]);
  expect(await dispatch('journal_batches', {})).toMatchObject([{ undoable: false }]);
  expect(await undo(batch)).toMatchObject({ ok: 0 });
});

it('indexes the real restored filename if the old one is now occupied', async () => {
  const { batch } = await apply([rename(a, c)]);
  await apply([rename(b, a)]);
  await undo(batch);
  await verify(a.replace('a.jpg', 'a (2).jpg'), a);
});

it('does not create empty copies of unavailable media', async () => {
  const result = await apply([{ op: 'copy', src: c, dst: b }]);
  expect(result.failed).toHaveLength(1);
  expect(db.journal).toHaveLength(0);
});

it('does not claim to undo a download outside the managed folder', async () => {
  const { batch } = await apply([{ op: 'copy', src: a, dst: c }]);
  expect(await dispatch('journal_batches', {})).toMatchObject([{ undoable: false }]);
  expect(await undo(batch)).toMatchObject({ ok: 0 });
});

it('preserves changes to a copy in the managed trash when undoing', async () => {
  const files = await import('./files');
  const root = await addDirectoryHandle({ name: 'Managed' } as FileSystemDirectoryHandle);
  const managed = root + '/changed.jpg';
  db.journal.push({ id: 1, batch: 'test', ts: 1, op: 'copy', src: a, dst: managed, undone: false });
  const move = vi.spyOn(files, 'moveFile').mockResolvedValue(files.trashPath(managed));
  try {
    expect(await undo('test')).toMatchObject({ ok: 1 });
    expect(move).toHaveBeenCalledWith(managed, files.trashPath(managed));
  } finally {
    move.mockRestore();
  }
});
